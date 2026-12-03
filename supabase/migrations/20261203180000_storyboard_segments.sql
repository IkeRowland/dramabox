alter table public.jobs drop constraint jobs_stage_check;

alter table public.jobs
  add constraint jobs_stage_check
  check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge', 'prompt', 'storyboard'
  ));

create table public.shots (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.episodes(id),
  organization_id uuid not null references public.organizations(id),
  number integer not null,
  description text not null default '',
  atmosphere text not null default '',
  shot_type text not null default '',
  camera_angle text not null default '',
  camera_movement text not null default '',
  sound_cue text,
  duration_ms integer not null check (duration_ms >= 8000 and duration_ms <= 15000),
  camera_side text check (camera_side is null or camera_side in ('a', 'b')),
  status text not null default 'draft' check (status in (
    'draft', 'blocked', 'ready', 'still_approved', 'motion_accepted', 'picture_ready'
  )),
  block_reason text,
  direction_override boolean not null default false,
  prompt_override text,
  scene_asset_id uuid references public.assets(id),
  unique (episode_id, number)
);

create index shots_organization_id_idx on public.shots (organization_id);

create index shots_scene_asset_id_idx on public.shots (scene_asset_id);

create table public.shot_performers (
  shot_id uuid not null references public.shots(id) on delete cascade,
  asset_id uuid not null references public.assets(id),
  organization_id uuid not null references public.organizations(id),
  screen_direction text check (screen_direction is null or screen_direction in ('left', 'right', 'camera')),
  look_target text,
  primary key (shot_id, asset_id)
);

create index shot_performers_asset_id_idx on public.shot_performers (asset_id);

create index shot_performers_organization_id_idx on public.shot_performers (organization_id);

create table public.shot_props (
  shot_id uuid not null references public.shots(id) on delete cascade,
  asset_id uuid not null references public.assets(id),
  organization_id uuid not null references public.organizations(id),
  primary key (shot_id, asset_id)
);

create index shot_props_asset_id_idx on public.shot_props (asset_id);

create index shot_props_organization_id_idx on public.shot_props (organization_id);

create table public.spoken_lines (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references public.shots(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  speaker_asset_id uuid not null references public.assets(id),
  text text not null,
  pace text not null default 'natural',
  emotion text not null default 'neutral',
  face_box jsonb,
  stem_path text,
  lipsync_accepted boolean not null default false
);

create index spoken_lines_shot_id_idx on public.spoken_lines (shot_id);

create index spoken_lines_organization_id_idx on public.spoken_lines (organization_id);

create index spoken_lines_speaker_asset_id_idx on public.spoken_lines (speaker_asset_id);

alter table public.shots enable row level security;

alter table public.shot_performers enable row level security;

alter table public.shot_props enable row level security;

alter table public.spoken_lines enable row level security;

revoke all on table public.shots from public, anon, authenticated;

revoke all on table public.shot_performers from public, anon, authenticated;

revoke all on table public.shot_props from public, anon, authenticated;

revoke all on table public.spoken_lines from public, anon, authenticated;

grant select on table public.shots to authenticated;

grant select on table public.shot_performers to authenticated;

grant select on table public.shot_props to authenticated;

grant select on table public.spoken_lines to authenticated;

create policy shots_select_authenticated
on public.shots
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy shot_performers_select_authenticated
on public.shot_performers
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy shot_props_select_authenticated
on public.shot_props
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy spoken_lines_select_authenticated
on public.spoken_lines
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create function public.enqueue_storyboard(episode_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
  stored_script text;
  chat_count integer;
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  created_job_id uuid;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.script
    into target_id, target_org, locked_at, stored_script
  from public.episodes
  where episodes.id = enqueue_storyboard.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if btrim(stored_script) = '' then
    raise exception 'script_empty';
  end if;

  if not exists (
    select 1
    from public.assets
    join public.episode_assets
      on episode_assets.asset_id = assets.id
     and episode_assets.episode_id = target_id
    join public.episodes on episodes.id = target_id
    join public.seasons on seasons.id = episodes.season_id
    where assets.deleted_at is null
      and assets.organization_id = caller_org
      and assets.project_id = seasons.project_id
      and assets.kind = 'character'
      and episode_assets.organization_id = caller_org
  ) or not exists (
    select 1
    from public.assets
    join public.episode_assets
      on episode_assets.asset_id = assets.id
     and episode_assets.episode_id = target_id
    join public.episodes on episodes.id = target_id
    join public.seasons on seasons.id = episodes.season_id
    where assets.deleted_at is null
      and assets.organization_id = caller_org
      and assets.project_id = seasons.project_id
      and assets.kind = 'scene'
      and episode_assets.organization_id = caller_org
  ) then
    raise exception 'storyboard_not_ready';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'storyboard'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'storyboard_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'storyboard'
      and jobs.status = 'recoverable'
  ) then
    raise exception 'recoverable';
  end if;

  select task_routes.model_id into routed_id
  from public.task_routes
  where task_routes.stage = 'rewrite'
    and task_routes.tier = 'draft';

  if routed_id is not null then
    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.id = routed_id
      and model_catalog.modality = 'chat'
      and model_catalog.retired_at is null;
  else
    select count(*) into chat_count
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if chat_count <> 1 then
      raise exception 'below_cost';
    end if;

    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;
  end if;

  if catalog_endpoint is null
     or catalog_price is null
     or catalog_price <= 0
     or (catalog_amount is not null and catalog_price <= catalog_amount) then
    raise exception 'below_cost';
  end if;

  insert into public.jobs (
    organization_id,
    episode_id,
    shot_id,
    stage,
    status,
    amount_usd,
    credit_charge,
    balance_kind,
    muapi_endpoint,
    muapi_request_id,
    output_path,
    provider_billed,
    extract_kind,
    asset_id
  )
  values (
    caller_org,
    target_id,
    null,
    'storyboard',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_storyboard(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_storyboard(uuid) to authenticated;

create function public.insert_storyboard_job(
  episode_id uuid,
  status text,
  amount_usd numeric,
  credit_charge numeric,
  output_path text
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
  episode_org uuid;
  created_job_id uuid;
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

  select episodes.organization_id into episode_org
  from public.episodes
  where episodes.id = insert_storyboard_job.episode_id;

  if episode_org is null or episode_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if insert_storyboard_job.status not in (
    'queued', 'running', 'succeeded', 'failed', 'blocked', 'recoverable'
  ) then
    raise exception 'invalid_status';
  end if;

  insert into public.jobs (
    organization_id,
    episode_id,
    shot_id,
    stage,
    status,
    amount_usd,
    credit_charge,
    balance_kind,
    output_path,
    provider_billed,
    extract_kind,
    asset_id
  )
  values (
    caller_org,
    insert_storyboard_job.episode_id,
    null,
    'storyboard',
    insert_storyboard_job.status,
    insert_storyboard_job.amount_usd,
    coalesce(insert_storyboard_job.credit_charge, 0),
    'sandbox',
    insert_storyboard_job.output_path,
    false,
    null,
    null
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.insert_storyboard_job(uuid, text, numeric, numeric, text) from public, anon, authenticated, service_role;

grant execute on function public.insert_storyboard_job(uuid, text, numeric, numeric, text) to authenticated;

create function public.apply_storyboard_result(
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
         or jsonb_typeof(segment->'sceneAssetId') is distinct from 'string'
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
        'lines', seg_lines
      ));
    end loop;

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
        scene_asset_id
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
        (prepared_item->>'sceneAssetId')::uuid
      )
      returning id into new_shot_id;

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

create function public.save_shot_fields(
  shot_id uuid,
  field text,
  description text,
  atmosphere text,
  duration_ms integer,
  video_prompt text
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
  target_shot_id uuid;
  target_org uuid;
  target_episode_id uuid;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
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

  select shots.id, shots.organization_id, shots.episode_id
    into target_shot_id, target_org, target_episode_id
  from public.shots
  where shots.id = save_shot_fields.shot_id
  for update;

  if target_shot_id is null or target_org is distinct from caller_org then
    raise exception 'shot_not_found';
  end if;

  select episodes.id, episodes.organization_id, episodes.script_locked_at
    into episode_row_id, episode_org, locked_at
  from public.episodes
  where episodes.id = target_episode_id
  for update;

  if episode_row_id is null or episode_org is distinct from caller_org then
    raise exception 'shot_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if save_shot_fields.field = 'description' then
    update public.shots
    set
      description = coalesce(save_shot_fields.description, ''),
      prompt_override = null
    where shots.id = target_shot_id;
  elsif save_shot_fields.field = 'atmosphere' then
    update public.shots
    set atmosphere = coalesce(save_shot_fields.atmosphere, '')
    where shots.id = target_shot_id;
  elsif save_shot_fields.field = 'duration' then
    if save_shot_fields.duration_ms is null
       or save_shot_fields.duration_ms < 8000
       or save_shot_fields.duration_ms > 15000
       or save_shot_fields.duration_ms % 1000 <> 0 then
      raise exception 'invalid_duration';
    end if;
    update public.shots
    set
      duration_ms = save_shot_fields.duration_ms,
      prompt_override = null
    where shots.id = target_shot_id;
  elsif save_shot_fields.field = 'video_prompt' then
    update public.shots
    set prompt_override = nullif(btrim(coalesce(save_shot_fields.video_prompt, '')), '')
    where shots.id = target_shot_id;
  else
    raise exception 'invalid_field';
  end if;

  return target_shot_id;
end;
$$;

revoke all on function public.save_shot_fields(uuid, text, text, text, integer, text) from public, anon, authenticated, service_role;

grant execute on function public.save_shot_fields(uuid, text, text, text, integer, text) to authenticated;
