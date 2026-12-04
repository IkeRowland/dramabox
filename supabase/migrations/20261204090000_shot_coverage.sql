alter table public.shots
  add column coverage text not null default 'dialogue';

alter table public.shots
  add constraint shots_coverage_check
  check (coverage in ('dialogue', 'broll', 'bridge', 'transition'));

alter table public.shots
  add column from_shot_id uuid null references public.shots (id);

alter table public.shots
  add column to_shot_id uuid null references public.shots (id);

create index shots_from_shot_id_idx on public.shots (from_shot_id);

create index shots_to_shot_id_idx on public.shots (to_shot_id);

update public.shots
set coverage = 'broll'
where not exists (
  select 1
  from public.spoken_lines
  where spoken_lines.shot_id = shots.id
);

create function public.shots_join_same_episode()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  other_episode uuid;
begin
  if new.from_shot_id is not null then
    if new.from_shot_id = new.id then
      raise exception 'invalid_segment';
    end if;
    select shots.episode_id into other_episode
    from public.shots
    where shots.id = new.from_shot_id;
    if other_episode is distinct from new.episode_id then
      raise exception 'invalid_segment';
    end if;
  end if;
  if new.to_shot_id is not null then
    if new.to_shot_id = new.id then
      raise exception 'invalid_segment';
    end if;
    select shots.episode_id into other_episode
    from public.shots
    where shots.id = new.to_shot_id;
    if other_episode is distinct from new.episode_id then
      raise exception 'invalid_segment';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.shots_join_same_episode() from public, anon, authenticated;

create trigger shots_join_same_episode
before insert or update of from_shot_id, to_shot_id, episode_id on public.shots
for each row
execute function public.shots_join_same_episode();

create function public.shots_cover_spoken_lines()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_shot uuid := coalesce(new.shot_id, old.shot_id);
  line_count integer;
begin
  if target_shot is null then
    return null;
  end if;
  if not exists (
    select 1
    from public.shots
    where shots.id = target_shot
  ) then
    return null;
  end if;
  select count(*) into line_count
  from public.spoken_lines
  where spoken_lines.shot_id = target_shot;
  update public.shots
  set coverage = case when line_count > 0 then 'dialogue' else 'broll' end
  where shots.id = target_shot
    and shots.coverage in ('dialogue', 'broll');
  return null;
end;
$$;

revoke all on function public.shots_cover_spoken_lines() from public, anon, authenticated;

create trigger spoken_lines_cover_shot
after insert or update or delete on public.spoken_lines
for each row
execute function public.shots_cover_spoken_lines();

create function public.ensure_city_plate(
  p_project_id uuid,
  p_organization_id uuid,
  p_episode_id uuid,
  p_place_name text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_place uuid;
  resolved_name text;
  plate_location text;
  plate_asset_name text;
  plate_id uuid;
begin
  if btrim(coalesce(ensure_city_plate.p_place_name, '')) = '' then
    return null;
  end if;

  select places.id, places.name
    into resolved_place, resolved_name
  from public.places
  join public.assets
    on assets.place_id = places.id
   and assets.kind = 'scene'
   and assets.deleted_at is null
   and assets.project_id = ensure_city_plate.p_project_id
   and assets.organization_id = ensure_city_plate.p_organization_id
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = ensure_city_plate.p_episode_id
   and episode_assets.organization_id = ensure_city_plate.p_organization_id
  where places.project_id = ensure_city_plate.p_project_id
    and places.organization_id = ensure_city_plate.p_organization_id
    and lower(places.name) = lower(btrim(ensure_city_plate.p_place_name))
  limit 1;

  if resolved_place is null then
    return null;
  end if;

  plate_location := resolved_name || ' plate';
  plate_asset_name := plate_location || ' · day';

  select assets.id into plate_id
  from public.assets
  where assets.project_id = ensure_city_plate.p_project_id
    and assets.organization_id = ensure_city_plate.p_organization_id
    and assets.kind = 'scene'
    and assets.deleted_at is null
    and assets.place_id = resolved_place
    and lower(btrim(assets.facts->>'location')) = lower(plate_location)
    and lower(btrim(assets.facts->>'time')) = 'day'
  order by assets.id
  limit 1;

  if plate_id is null then
    begin
      insert into public.assets (
        project_id,
        organization_id,
        kind,
        name,
        facts,
        prompt,
        prompt_stale,
        sheet_approved_at,
        voice_ref,
        deleted_at,
        place_id,
        site_id,
        side
      )
      values (
        ensure_city_plate.p_project_id,
        ensure_city_plate.p_organization_id,
        'scene',
        plate_asset_name,
        jsonb_build_object(
          'location', plate_location,
          'time', 'day',
          'description', 'An empty street and open sky.',
          'lighting', 'Day'
        ),
        '',
        false,
        null,
        null,
        null,
        resolved_place,
        null,
        'exterior'
      )
      returning id into plate_id;
    exception
      when unique_violation then
        select assets.id into plate_id
        from public.assets
        where assets.project_id = ensure_city_plate.p_project_id
          and assets.organization_id = ensure_city_plate.p_organization_id
          and assets.kind = 'scene'
          and assets.name = plate_asset_name
          and assets.deleted_at is null;
    end;
  end if;

  if plate_id is null then
    return null;
  end if;

  update public.assets
  set side = 'exterior'
  where assets.id = plate_id
    and assets.side is null;

  insert into public.episode_assets (episode_id, asset_id, organization_id)
  values (ensure_city_plate.p_episode_id, plate_id, ensure_city_plate.p_organization_id)
  on conflict (episode_id, asset_id) do nothing;

  return plate_id;
end;
$$;

revoke all on function public.ensure_city_plate(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

create or replace function public.apply_storyboard_result(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  void_debit boolean,
  segments jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_job_id uuid;
  target_org uuid;
  target_stage text;
  target_status text;
  target_charge numeric;
  target_episode_id uuid;
  target_shot_id uuid;
  target_asset_id uuid;
  target_extract_kind text;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  target_project_id uuid;
  segment_index integer;
  segment jsonb;
  line_index integer;
  id_index integer;
  line_item jsonb;
  id_text text;
  seg_scene_id uuid;
  speaker_id uuid;
  character_ids uuid[];
  prop_ids uuid[];
  seg_shot_type text;
  seg_camera_angle text;
  seg_camera_movement text;
  seg_atmosphere text;
  seg_description text;
  seg_duration integer;
  seg_duration_numeric numeric;
  seg_lines jsonb;
  prepared jsonb := '[]'::jsonb;
  prepared_index integer;
  prepared_item jsonb;
  new_shot_id uuid;
  shot_number integer;
  stored_character_id uuid;
  stored_prop_id uuid;
  stored_line jsonb;
  seg_plate text;
  seg_join text;
  seg_place_name text;
  seg_coverage text;
  plate_scene_id uuid;
  shot_ids uuid[] := array[]::uuid[];
  link_index integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  select
    jobs.id,
    jobs.organization_id,
    jobs.stage,
    jobs.status,
    jobs.credit_charge,
    jobs.episode_id,
    jobs.shot_id,
    jobs.asset_id,
    jobs.extract_kind
  into
    target_job_id,
    target_org,
    target_stage,
    target_status,
    target_charge,
    target_episode_id,
    target_shot_id,
    target_asset_id,
    target_extract_kind
  from public.jobs
  where jobs.id = apply_storyboard_result.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'storyboard'
     or target_shot_id is not null
     or target_asset_id is not null
     or target_extract_kind is not null
     or target_episode_id is null
     or target_status not in ('queued', 'running', 'recoverable') then
    raise exception 'job_not_found';
  end if;

  if apply_storyboard_result.status = 'succeeded' then
    if apply_storyboard_result.provider_billed is distinct from true
       or apply_storyboard_result.amount_usd is null
       or target_charge <= apply_storyboard_result.amount_usd then
      raise exception 'below_cost';
    end if;

    select episodes.id, episodes.organization_id, episodes.script_locked_at, seasons.project_id
      into episode_row_id, episode_org, locked_at, target_project_id
    from public.episodes
    join public.seasons on seasons.id = episodes.season_id
    where episodes.id = target_episode_id
    for update of episodes;

    if episode_row_id is null or episode_org is distinct from caller_org or target_project_id is null then
      raise exception 'episode_not_found';
    end if;

    if locked_at is null then
      raise exception 'script_unlocked';
    end if;

    if jsonb_typeof(apply_storyboard_result.segments) is distinct from 'array'
       or jsonb_array_length(apply_storyboard_result.segments) = 0 then
      raise exception 'blank_storyboard';
    end if;

    for segment_index in 0 .. jsonb_array_length(apply_storyboard_result.segments) - 1 loop
      segment := apply_storyboard_result.segments -> segment_index;
      if jsonb_typeof(segment) is distinct from 'object'
         or jsonb_typeof(segment->'characterAssetIds') is distinct from 'array'
         or jsonb_typeof(segment->'propAssetIds') is distinct from 'array'
         or jsonb_typeof(segment->'shotType') is distinct from 'string'
         or jsonb_typeof(segment->'cameraAngle') is distinct from 'string'
         or jsonb_typeof(segment->'cameraMovement') is distinct from 'string'
         or jsonb_typeof(segment->'atmosphere') is distinct from 'string'
         or jsonb_typeof(segment->'description') is distinct from 'string'
         or jsonb_typeof(segment->'durationMs') is distinct from 'number'
         or jsonb_typeof(segment->'lines') is distinct from 'array' then
        raise exception 'invalid_segment';
      end if;

      if jsonb_exists(segment, 'plate') then
        if jsonb_typeof(segment->'plate') is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        seg_plate := lower(btrim(segment->>'plate'));
      else
        seg_plate := 'scene';
      end if;
      if seg_plate not in ('scene', 'city', 'prop') then
        raise exception 'invalid_segment';
      end if;

      if jsonb_exists(segment, 'join') then
        if jsonb_typeof(segment->'join') is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        seg_join := lower(btrim(segment->>'join'));
      else
        seg_join := 'cut';
      end if;
      if seg_join not in ('cut', 'dissolve', 'match', 'unknown') then
        raise exception 'invalid_segment';
      end if;

      seg_place_name := btrim(coalesce(segment->>'placeName', ''));

      if seg_plate = 'city' then
        plate_scene_id := public.ensure_city_plate(
          target_project_id,
          caller_org,
          target_episode_id,
          seg_place_name
        );
        if plate_scene_id is null then
          continue;
        end if;
        seg_scene_id := plate_scene_id;
      else
        if jsonb_typeof(segment->'sceneAssetId') is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        begin
          seg_scene_id := (segment->>'sceneAssetId')::uuid;
        exception
          when invalid_text_representation then
            raise exception 'invalid_segment';
        end;

        if not exists (
          select 1
          from public.assets
          join public.episode_assets
            on episode_assets.asset_id = assets.id
           and episode_assets.episode_id = target_episode_id
           and episode_assets.organization_id = caller_org
          where assets.id = seg_scene_id
            and assets.deleted_at is null
            and assets.organization_id = caller_org
            and assets.project_id = target_project_id
            and assets.kind = 'scene'
        ) then
          raise exception 'invalid_segment';
        end if;
      end if;

      seg_shot_type := segment->>'shotType';
      seg_camera_angle := segment->>'cameraAngle';
      seg_camera_movement := segment->>'cameraMovement';
      seg_atmosphere := segment->>'atmosphere';
      seg_description := segment->>'description';
      if btrim(seg_description) = '' then
        raise exception 'invalid_segment';
      end if;

      seg_duration_numeric := (segment->>'durationMs')::numeric;
      if seg_duration_numeric <> trunc(seg_duration_numeric) then
        raise exception 'invalid_segment';
      end if;
      seg_duration := seg_duration_numeric::integer;
      if seg_duration < 8000 or seg_duration > 15000 or seg_duration % 1000 <> 0 then
        raise exception 'invalid_segment';
      end if;

      character_ids := array[]::uuid[];
      for id_index in 0 .. jsonb_array_length(segment->'characterAssetIds') - 1 loop
        if jsonb_typeof(segment->'characterAssetIds'->id_index) is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        id_text := segment->'characterAssetIds'->>id_index;
        begin
          speaker_id := id_text::uuid;
        exception
          when invalid_text_representation then
            raise exception 'invalid_segment';
        end;
        if speaker_id = any(character_ids) then
          continue;
        end if;
        if not exists (
          select 1
          from public.assets
          join public.episode_assets
            on episode_assets.asset_id = assets.id
           and episode_assets.episode_id = target_episode_id
           and episode_assets.organization_id = caller_org
          where assets.id = speaker_id
            and assets.deleted_at is null
            and assets.organization_id = caller_org
            and assets.project_id = target_project_id
            and assets.kind = 'character'
        ) then
          raise exception 'invalid_segment';
        end if;
        character_ids := array_append(character_ids, speaker_id);
      end loop;

      prop_ids := array[]::uuid[];
      for id_index in 0 .. jsonb_array_length(segment->'propAssetIds') - 1 loop
        if jsonb_typeof(segment->'propAssetIds'->id_index) is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        id_text := segment->'propAssetIds'->>id_index;
        begin
          stored_prop_id := id_text::uuid;
        exception
          when invalid_text_representation then
            raise exception 'invalid_segment';
        end;
        if stored_prop_id = any(prop_ids) then
          continue;
        end if;
        if not exists (
          select 1
          from public.assets
          join public.episode_assets
            on episode_assets.asset_id = assets.id
           and episode_assets.episode_id = target_episode_id
           and episode_assets.organization_id = caller_org
          where assets.id = stored_prop_id
            and assets.deleted_at is null
            and assets.organization_id = caller_org
            and assets.project_id = target_project_id
            and assets.kind = 'prop'
        ) then
          raise exception 'invalid_segment';
        end if;
        prop_ids := array_append(prop_ids, stored_prop_id);
      end loop;

      seg_lines := '[]'::jsonb;
      for line_index in 0 .. jsonb_array_length(segment->'lines') - 1 loop
        line_item := segment->'lines'->line_index;
        if jsonb_typeof(line_item) is distinct from 'object'
           or jsonb_typeof(line_item->'speakerAssetId') is distinct from 'string'
           or jsonb_typeof(line_item->'text') is distinct from 'string' then
          raise exception 'invalid_segment';
        end if;
        begin
          speaker_id := (line_item->>'speakerAssetId')::uuid;
        exception
          when invalid_text_representation then
            raise exception 'invalid_segment';
        end;
        if not speaker_id = any(character_ids) then
          raise exception 'invalid_segment';
        end if;
        seg_lines := seg_lines || jsonb_build_array(jsonb_build_object(
          'speakerAssetId', speaker_id,
          'text', line_item->>'text'
        ));
      end loop;

      if seg_join = 'unknown' then
        seg_lines := '[]'::jsonb;
        seg_coverage := 'broll';
      elsif seg_join in ('dissolve', 'match') then
        seg_coverage := 'transition';
      elsif jsonb_array_length(seg_lines) > 0 then
        seg_coverage := 'dialogue';
      else
        seg_coverage := 'broll';
      end if;

      prepared := prepared || jsonb_build_array(jsonb_build_object(
        'sceneAssetId', seg_scene_id,
        'characterAssetIds', to_jsonb(character_ids),
        'propAssetIds', to_jsonb(prop_ids),
        'shotType', seg_shot_type,
        'cameraAngle', seg_camera_angle,
        'cameraMovement', seg_camera_movement,
        'atmosphere', seg_atmosphere,
        'description', seg_description,
        'durationMs', seg_duration,
        'lines', seg_lines,
        'coverage', seg_coverage,
        'join', seg_join
      ));
    end loop;

    if jsonb_array_length(prepared) = 0 then
      raise exception 'blank_storyboard';
    end if;

    update public.shots
    set
      from_shot_id = null,
      to_shot_id = null
    where shots.episode_id = target_episode_id
      and shots.organization_id = caller_org;

    delete from public.shots
    where shots.episode_id = target_episode_id
      and shots.organization_id = caller_org;

    for prepared_index in 0 .. jsonb_array_length(prepared) - 1 loop
      prepared_item := prepared -> prepared_index;
      shot_number := prepared_index + 1;
      insert into public.shots (
        episode_id,
        organization_id,
        number,
        description,
        atmosphere,
        shot_type,
        camera_angle,
        camera_movement,
        sound_cue,
        duration_ms,
        camera_side,
        status,
        block_reason,
        direction_override,
        prompt_override,
        scene_asset_id,
        coverage,
        from_shot_id,
        to_shot_id
      )
      values (
        target_episode_id,
        caller_org,
        shot_number,
        prepared_item->>'description',
        prepared_item->>'atmosphere',
        prepared_item->>'shotType',
        prepared_item->>'cameraAngle',
        prepared_item->>'cameraMovement',
        null,
        (prepared_item->>'durationMs')::integer,
        null,
        'draft',
        null,
        false,
        null,
        (prepared_item->>'sceneAssetId')::uuid,
        prepared_item->>'coverage',
        null,
        null
      )
      returning id into new_shot_id;

      shot_ids := array_append(shot_ids, new_shot_id);

      for id_index in 0 .. jsonb_array_length(prepared_item->'characterAssetIds') - 1 loop
        stored_character_id := (prepared_item->'characterAssetIds'->>id_index)::uuid;
        insert into public.shot_performers (
          shot_id,
          asset_id,
          organization_id,
          screen_direction,
          look_target
        )
        values (
          new_shot_id,
          stored_character_id,
          caller_org,
          null,
          null
        );
      end loop;

      for id_index in 0 .. jsonb_array_length(prepared_item->'propAssetIds') - 1 loop
        stored_prop_id := (prepared_item->'propAssetIds'->>id_index)::uuid;
        insert into public.shot_props (
          shot_id,
          asset_id,
          organization_id
        )
        values (
          new_shot_id,
          stored_prop_id,
          caller_org
        );
      end loop;

      for line_index in 0 .. jsonb_array_length(prepared_item->'lines') - 1 loop
        stored_line := prepared_item->'lines'->line_index;
        insert into public.spoken_lines (
          shot_id,
          organization_id,
          speaker_asset_id,
          text
        )
        values (
          new_shot_id,
          caller_org,
          (stored_line->>'speakerAssetId')::uuid,
          stored_line->>'text'
        );
      end loop;
    end loop;

    for link_index in 1 .. coalesce(array_length(shot_ids, 1), 0) loop
      prepared_item := prepared -> (link_index - 1);
      if prepared_item->>'join' = 'unknown'
         or (
           prepared_item->>'join' in ('dissolve', 'match')
           and (link_index = 1 or link_index = array_length(shot_ids, 1))
         ) then
        delete from public.spoken_lines
        where spoken_lines.shot_id = shot_ids[link_index];
        update public.shots
        set
          coverage = 'broll',
          from_shot_id = null,
          to_shot_id = null
        where shots.id = shot_ids[link_index];
      elsif prepared_item->>'join' in ('dissolve', 'match') then
        update public.shots
        set
          coverage = 'transition',
          from_shot_id = shot_ids[link_index - 1],
          to_shot_id = shot_ids[link_index + 1]
        where shots.id = shot_ids[link_index];
      end if;
    end loop;
  end if;

  update public.jobs
  set
    status = apply_storyboard_result.status,
    amount_usd = apply_storyboard_result.amount_usd,
    provider_billed = apply_storyboard_result.provider_billed,
    failure_code = apply_storyboard_result.failure_code,
    failure_reason = apply_storyboard_result.failure_reason,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_storyboard_result.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;

revoke all on function public.apply_storyboard_result(uuid, text, numeric, boolean, text, text, boolean, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.apply_storyboard_result(uuid, text, numeric, boolean, text, text, boolean, jsonb) to authenticated;
