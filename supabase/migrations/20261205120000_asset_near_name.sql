-- Bind a case-folded near-name to the active project row. Do not reuse a trashed row.

create or replace function private.folded_asset_name(raw text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(
    regexp_replace(
      btrim(regexp_replace(btrim(coalesce(raw, '')), ' \([^()]*\)$', '')),
      '[[:space:]]+',
      ' ',
      'g'
    )
  );
$$;

create or replace function public.apply_extract_result(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  void_debit boolean,
  writes jsonb,
  added_facts jsonb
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
  target_extract_kind text;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  target_project_id uuid;
  write_index integer;
  write_item jsonb;
  write_action text;
  write_kind text;
  stored_name text;
  parsed_asset_id uuid;
  resolved_id uuid;
  role_text text;
  appearance_text text;
  styling_text text;
  location_text text;
  time_text text;
  description_text text;
  lighting_text text;
  type_text text;
  rank_text text;
  replacement_facts jsonb;
  fact_index integer;
  fact_item jsonb;
  fact_kind text;
  fact_subject text;
  fact_statement text;
  place_name text;
  place_light text;
  place_ground text;
  place_movement text;
  place_distinguish text;
  resolved_place uuid;
  site_name text;
  site_kind text;
  site_materials text;
  site_condition text;
  resolved_site uuid;
  has_side boolean;
  raw_side text;
  speech_note_text text;
  speech_sample_text text;
begin
  if caller_id is null then
    select jobs.organization_id into caller_org
    from public.jobs
    where jobs.id = apply_extract_result.job_id;
    if caller_org is null then
      raise exception 'not_authenticated';
    end if;
  else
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
  end if;

  select
    jobs.id,
    jobs.organization_id,
    jobs.stage,
    jobs.status,
    jobs.credit_charge,
    jobs.episode_id,
    jobs.extract_kind
  into
    target_job_id,
    target_org,
    target_stage,
    target_status,
    target_charge,
    target_episode_id,
    target_extract_kind
  from public.jobs
  where jobs.id = apply_extract_result.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'extract'
     or target_extract_kind is null
     or target_status not in ('queued', 'running', 'recoverable')
     or target_episode_id is null then
    raise exception 'job_not_found';
  end if;

  if apply_extract_result.status = 'succeeded' then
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

    if jsonb_typeof(apply_extract_result.writes) is distinct from 'array'
       or jsonb_typeof(apply_extract_result.added_facts) is distinct from 'array' then
      raise exception 'invalid_kind';
    end if;

    for write_index in 0 .. jsonb_array_length(apply_extract_result.writes) - 1 loop
      write_item := apply_extract_result.writes -> write_index;
      resolved_id := null;
      parsed_asset_id := null;
      replacement_facts := null;
      resolved_place := null;
      place_name := '';
      site_name := '';
      resolved_site := null;
      has_side := false;
      raw_side := '';
      speech_note_text := '';
      speech_sample_text := '';

      if jsonb_typeof(write_item) is distinct from 'object'
         or jsonb_typeof(write_item->'facts') is distinct from 'object' then
        raise exception 'invalid_kind';
      end if;

      write_action := btrim(coalesce(write_item->>'action', ''));
      write_kind := btrim(coalesce(write_item->>'kind', ''));
      if write_action not in ('insert', 'update') or write_kind is distinct from target_extract_kind then
        raise exception 'invalid_kind';
      end if;

      if nullif(write_item->>'assetId', '') is null then
        parsed_asset_id := null;
      else
        parsed_asset_id := (write_item->>'assetId')::uuid;
      end if;

      if write_action = 'insert' and parsed_asset_id is not null then
        raise exception 'invalid_kind';
      end if;
      if write_action = 'update' and parsed_asset_id is null then
        raise exception 'invalid_kind';
      end if;

      stored_name := btrim(coalesce(write_item->>'name', ''));
      if write_kind in ('character', 'prop') and stored_name ~ ' \([^()]*\)$' then
        stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
      end if;
      if stored_name = '' then
        raise exception 'invalid_kind';
      end if;

      if write_kind = 'character' then
        role_text := btrim(write_item->'facts'->>'role');
        appearance_text := btrim(write_item->'facts'->>'appearance');
        styling_text := btrim(write_item->'facts'->>'styling');
        if role_text is null or role_text not in ('protagonist', 'supporting', 'extra')
           or appearance_text is null or appearance_text = ''
           or styling_text is null or styling_text = '' then
          raise exception 'invalid_kind';
        end if;
        speech_note_text := regexp_replace(btrim(coalesce(write_item->'facts'->>'speech_note', '')), '[[:space:]]+', ' ', 'g');
        speech_sample_text := regexp_replace(btrim(coalesce(write_item->'facts'->>'speech_sample', '')), '[[:space:]]+', ' ', 'g');
        replacement_facts := jsonb_build_object(
          'role', role_text,
          'appearance', appearance_text,
          'styling', styling_text
        );
      elsif write_kind = 'scene' then
        location_text := btrim(write_item->'facts'->>'location');
        time_text := btrim(write_item->'facts'->>'time');
        description_text := btrim(write_item->'facts'->>'description');
        lighting_text := btrim(write_item->'facts'->>'lighting');
        if location_text is null or location_text = ''
           or time_text is null or time_text = ''
           or description_text is null or description_text = ''
           or lighting_text is null or lighting_text = '' then
          raise exception 'invalid_kind';
        end if;
        replacement_facts := jsonb_build_object(
          'location', location_text,
          'time', time_text,
          'description', description_text,
          'lighting', lighting_text
        );
      else
        type_text := btrim(write_item->'facts'->>'type');
        description_text := btrim(write_item->'facts'->>'description');
        rank_text := btrim(write_item->'facts'->>'rank');
        if type_text is null or type_text = ''
           or description_text is null or description_text = ''
           or rank_text is null or rank_text !~ '^[1-9][0-9]*$' then
          raise exception 'invalid_kind';
        end if;
        replacement_facts := jsonb_build_object(
          'type', type_text,
          'description', description_text,
          'rank', rank_text
        );
      end if;

      if write_kind = 'scene' then
        place_name := btrim(coalesce(write_item->'facts'->>'place', ''));
        place_light := btrim(coalesce(write_item->'facts'->>'light', ''));
        place_ground := btrim(coalesce(write_item->'facts'->>'ground', ''));
        place_movement := btrim(coalesce(write_item->'facts'->>'movement', ''));
        place_distinguish := btrim(coalesce(write_item->'facts'->>'distinguish', ''));
        if place_name = '' then
          raise exception 'invalid_kind';
        end if;
        if lower(place_name) <> 'unplaced' then
          if place_light = '' or place_ground = '' or place_movement = '' or place_distinguish = '' then
            raise exception 'invalid_kind';
          end if;
          insert into public.places (
            project_id,
            organization_id,
            name,
            light,
            ground,
            movement,
            distinguish
          )
          values (
            target_project_id,
            caller_org,
            place_name,
            place_light,
            place_ground,
            place_movement,
            place_distinguish
          )
          on conflict (project_id, (lower(name))) do nothing;
          select places.id into resolved_place
          from public.places
          where places.project_id = target_project_id
            and places.organization_id = caller_org
            and lower(places.name) = lower(place_name);
          if resolved_place is null then
            raise exception 'invalid_kind';
          end if;
        end if;
        site_name := btrim(coalesce(write_item->'facts'->>'site', ''));
        site_kind := lower(btrim(coalesce(write_item->'facts'->>'kind', '')));
        site_materials := btrim(coalesce(write_item->'facts'->>'materials', ''));
        site_condition := btrim(coalesce(write_item->'facts'->>'condition', ''));
        has_side := jsonb_exists(write_item->'facts', 'side');
        raw_side := lower(btrim(coalesce(write_item->'facts'->>'side', '')));
        if has_side and raw_side <> '' and raw_side not in ('interior', 'exterior') then
          raise exception 'invalid_kind';
        end if;
        if resolved_place is not null and site_name <> '' then
          if site_kind not in ('home', 'public')
             or site_condition = '' then
            raise exception 'invalid_kind';
          end if;
          insert into public.sites (
            place_id,
            project_id,
            organization_id,
            name,
            kind,
            materials,
            condition
          )
          values (
            resolved_place,
            target_project_id,
            caller_org,
            site_name,
            site_kind,
            site_materials,
            site_condition
          )
          on conflict (place_id, (lower(name))) do nothing;
          select sites.id into resolved_site
          from public.sites
          where sites.place_id = resolved_place
            and sites.project_id = target_project_id
            and sites.organization_id = caller_org
            and lower(sites.name) = lower(site_name);
          if resolved_site is null then
            raise exception 'invalid_kind';
          end if;
        end if;
      end if;

      if write_action = 'insert' then
        if write_kind = 'scene' then
          select assets.id into resolved_id
          from public.assets
          where assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
            and assets.trashed_at is null
            and lower(regexp_replace(btrim(coalesce(assets.facts->>'location', '')), '[[:space:]]+', ' ', 'g'))
                = lower(regexp_replace(btrim(location_text), '[[:space:]]+', ' ', 'g'))
            and lower(regexp_replace(btrim(coalesce(assets.facts->>'time', '')), '[[:space:]]+', ' ', 'g'))
                = lower(regexp_replace(btrim(time_text), '[[:space:]]+', ' ', 'g'))
          limit 1;
        else
          select assets.id into resolved_id
          from public.assets
          where assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
            and assets.trashed_at is null
            and private.folded_asset_name(assets.name) = private.folded_asset_name(stored_name)
          limit 1;
        end if;
        if resolved_id is not null then
          parsed_asset_id := resolved_id;
          resolved_id := null;
          write_action := 'update';
        end if;
      end if;

      if write_action = 'update' then
        if write_kind = 'scene' then
          update public.assets
          set facts = jsonb_set(
            jsonb_set(assets.facts, '{description}', to_jsonb(description_text), true),
            '{lighting}',
            to_jsonb(lighting_text),
            true
          ),
          place_id = case
            when lower(place_name) = 'unplaced' then assets.place_id
            else resolved_place
          end,
          site_id = case
            when lower(place_name) = 'unplaced' or site_name = '' then assets.site_id
            else resolved_site
          end,
          side = case
            when has_side and raw_side in ('interior', 'exterior') then raw_side
            when has_side then null
            else assets.side
          end
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
            and assets.trashed_at is null
          returning assets.id into resolved_id;
        else
          update public.assets
          set name = stored_name,
              facts = replacement_facts,
              speech_note = case
                when write_kind = 'character' and btrim(assets.speech_note) = '' then speech_note_text
                else assets.speech_note
              end,
              speech_sample = case
                when write_kind = 'character' and btrim(assets.speech_sample) = '' then speech_sample_text
                else assets.speech_sample
              end
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
            and assets.trashed_at is null
          returning assets.id into resolved_id;
        end if;
        if resolved_id is null then
          raise exception 'invalid_kind';
        end if;
      else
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
            side,
            speech_note,
            speech_sample
          )
          values (
            target_project_id,
            caller_org,
            write_kind,
            stored_name,
            replacement_facts,
            '',
            false,
            null,
            null,
            null,
            case
              when write_kind = 'scene' and lower(place_name) <> 'unplaced' then resolved_place
              else null
            end,
            case
              when write_kind = 'scene' and lower(place_name) <> 'unplaced' and site_name <> '' then resolved_site
              else null
            end,
            case
              when write_kind = 'scene' and has_side and raw_side in ('interior', 'exterior') then raw_side
              else null
            end,
            case when write_kind = 'character' then speech_note_text else '' end,
            case when write_kind = 'character' then speech_sample_text else '' end
          )
          returning id into resolved_id;
        exception
          when unique_violation then
            if write_kind = 'scene' then
              update public.assets
              set facts = jsonb_set(
                jsonb_set(assets.facts, '{description}', to_jsonb(description_text), true),
                '{lighting}',
                to_jsonb(lighting_text),
                true
              ),
              place_id = case
                when lower(place_name) = 'unplaced' then assets.place_id
                else resolved_place
              end,
              site_id = case
                when lower(place_name) = 'unplaced' or site_name = '' then assets.site_id
                else resolved_site
              end,
              side = case
                when has_side and raw_side in ('interior', 'exterior') then raw_side
                when has_side then null
                else assets.side
              end
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
                and assets.trashed_at is null
              returning assets.id into resolved_id;
            else
              update public.assets
              set name = stored_name,
                  facts = replacement_facts,
              speech_note = case
                when write_kind = 'character' and btrim(assets.speech_note) = '' then speech_note_text
                else assets.speech_note
              end,
              speech_sample = case
                when write_kind = 'character' and btrim(assets.speech_sample) = '' then speech_sample_text
                else assets.speech_sample
              end
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
                and assets.trashed_at is null
              returning assets.id into resolved_id;
            end if;
            if resolved_id is null then
              raise exception 'invalid_kind';
            end if;
        end;
      end if;

      insert into public.episode_assets (episode_id, asset_id, organization_id)
      values (target_episode_id, resolved_id, caller_org)
      on conflict (episode_id, asset_id) do nothing;
    end loop;

    for fact_index in 0 .. jsonb_array_length(apply_extract_result.added_facts) - 1 loop
      fact_item := apply_extract_result.added_facts -> fact_index;
      if jsonb_typeof(fact_item) is distinct from 'object' then
        raise exception 'invalid_kind';
      end if;
      fact_kind := btrim(coalesce(fact_item->>'kind', ''));
      fact_subject := btrim(coalesce(fact_item->>'subject', ''));
      fact_statement := btrim(coalesce(fact_item->>'statement', ''));
      if fact_kind not in ('wardrobe', 'prop') or fact_subject = '' or fact_statement = '' then
        raise exception 'invalid_kind';
      end if;
      if not exists (
        select 1
        from public.facts
        where facts.episode_id = target_episode_id
          and facts.organization_id = caller_org
          and facts.kind = fact_kind
          and facts.subject = fact_subject
          and facts.still_true
      ) then
        insert into public.facts (
          episode_id,
          organization_id,
          kind,
          subject,
          statement,
          still_true,
          source_episode_id
        )
        values (
          target_episode_id,
          caller_org,
          fact_kind,
          fact_subject,
          fact_statement,
          true,
          target_episode_id
        );
      end if;
    end loop;
  end if;

  update public.jobs
  set
    status = apply_extract_result.status,
    amount_usd = apply_extract_result.amount_usd,
    provider_billed = apply_extract_result.provider_billed,
    failure_code = apply_extract_result.failure_code,
    failure_reason = apply_extract_result.failure_reason,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_extract_result.void_debit and apply_extract_result.status is distinct from 'succeeded' then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;

revoke all on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) to authenticated, service_role;

create or replace function public.save_library_asset(
  project_id uuid,
  episode_id uuid,
  asset_id uuid,
  kind text,
  name text,
  facts jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_project_id uuid;
  locked_at timestamptz;
  episode_trashed timestamptz;
  project_trashed timestamptz;
  write_kind text;
  stored_name text;
  stored_facts jsonb;
  target_kind text;
  target_trashed timestamptz;
  target_deleted timestamptz;
  clash_trashed timestamptz;
  clash_name text;
  saved_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  write_kind := save_library_asset.kind;
  if write_kind not in ('character', 'scene', 'prop') then
    raise exception 'invalid_asset';
  end if;

  if save_library_asset.facts is null or jsonb_typeof(save_library_asset.facts) is distinct from 'object' then
    raise exception 'invalid_asset';
  end if;

  select seasons.project_id, episodes.script_locked_at, episodes.trashed_at, projects.trashed_at
    into target_project_id, locked_at, episode_trashed, project_trashed
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  where episodes.id = save_library_asset.episode_id
    and episodes.organization_id = caller_org
    and seasons.organization_id = caller_org
    and projects.organization_id = caller_org
    and projects.id = save_library_asset.project_id;

  if not found or episode_trashed is not null or project_trashed is not null then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if write_kind = 'character' then
    if btrim(coalesce(save_library_asset.name, '')) = ''
       or char_length(btrim(save_library_asset.name)) > 200
       or save_library_asset.facts->>'role' not in ('protagonist', 'supporting', 'extra')
       or btrim(coalesce(save_library_asset.facts->>'appearance', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'appearance')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'styling', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'styling')) > 2000 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.name);
    if stored_name ~ ' \([^()]*\)$' then
      stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
    end if;
    stored_facts := jsonb_build_object(
      'role', save_library_asset.facts->>'role',
      'appearance', btrim(save_library_asset.facts->>'appearance'),
      'styling', btrim(save_library_asset.facts->>'styling')
    );
  elsif write_kind = 'scene' then
    if btrim(coalesce(save_library_asset.facts->>'location', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'location')) > 160
       or btrim(coalesce(save_library_asset.facts->>'time', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'time')) > 160
       or btrim(coalesce(save_library_asset.facts->>'description', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'description')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'lighting', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'lighting')) > 2000 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.facts->>'location') || ' · ' || btrim(save_library_asset.facts->>'time');
    stored_facts := jsonb_build_object(
      'location', btrim(save_library_asset.facts->>'location'),
      'time', btrim(save_library_asset.facts->>'time'),
      'description', btrim(save_library_asset.facts->>'description'),
      'lighting', btrim(save_library_asset.facts->>'lighting')
    );
  else
    if btrim(coalesce(save_library_asset.name, '')) = ''
       or char_length(btrim(save_library_asset.name)) > 200
       or btrim(coalesce(save_library_asset.facts->>'type', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'type')) > 160
       or btrim(coalesce(save_library_asset.facts->>'description', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'description')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'rank', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'rank')) > 40 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.name);
    if stored_name ~ ' \([^()]*\)$' then
      stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
    end if;
    stored_facts := jsonb_build_object(
      'type', btrim(save_library_asset.facts->>'type'),
      'description', btrim(save_library_asset.facts->>'description'),
      'rank', btrim(save_library_asset.facts->>'rank')
    );
  end if;

  if stored_name = '' or char_length(stored_name) > 400 then
    raise exception 'invalid_asset';
  end if;

  if save_library_asset.asset_id is not null then
    select assets.kind, assets.trashed_at, assets.deleted_at
      into target_kind, target_trashed, target_deleted
    from public.assets
    where assets.id = save_library_asset.asset_id
      and assets.project_id = target_project_id
      and assets.organization_id = caller_org;

    if not found or target_deleted is not null then
      raise exception 'episode_not_found';
    end if;
    if target_trashed is not null then
      raise exception 'name_trashed';
    end if;
    if target_kind is distinct from write_kind then
      raise exception 'invalid_asset';
    end if;
  end if;

  select assets.trashed_at, assets.name
    into clash_trashed, clash_name
  from public.assets
  where assets.project_id = target_project_id
    and assets.organization_id = caller_org
    and assets.kind = write_kind
    and assets.deleted_at is null
    and (save_library_asset.asset_id is null or assets.id <> save_library_asset.asset_id)
    and (
      assets.name = stored_name
      or (
        write_kind = 'scene'
        and split_part(stored_name, ' · ', 2) <> ''
        and lower(regexp_replace(btrim(split_part(assets.name, ' · ', 1)), '[[:space:]]+', ' ', 'g'))
            = lower(regexp_replace(btrim(split_part(stored_name, ' · ', 1)), '[[:space:]]+', ' ', 'g'))
        and lower(regexp_replace(btrim(split_part(assets.name, ' · ', 2)), '[[:space:]]+', ' ', 'g'))
            = lower(regexp_replace(btrim(split_part(stored_name, ' · ', 2)), '[[:space:]]+', ' ', 'g'))
      )
      or (
        write_kind in ('character', 'prop')
        and private.folded_asset_name(stored_name) <> ''
        and private.folded_asset_name(assets.name) = private.folded_asset_name(stored_name)
      )
    )
  order by assets.trashed_at nulls first
  limit 1;

  if found then
    if clash_trashed is not null then
      raise exception 'name_trashed';
    end if;
    if clash_name = stored_name then
      raise exception 'name_taken';
    end if;
    raise exception 'name_near';
  end if;

  begin
    if save_library_asset.asset_id is null then
      insert into public.assets (
        project_id,
        organization_id,
        kind,
        name,
        facts,
        prompt,
        prompt_stale,
        deleted_at,
        trashed_at
      )
      values (
        target_project_id,
        caller_org,
        write_kind,
        stored_name,
        stored_facts,
        '',
        false,
        null,
        null
      )
      returning id into saved_id;
    else
      update public.assets
      set name = stored_name,
          facts = assets.facts || stored_facts
      where assets.id = save_library_asset.asset_id
        and assets.project_id = target_project_id
        and assets.organization_id = caller_org
        and assets.deleted_at is null
        and assets.trashed_at is null
      returning assets.id into saved_id;

      if saved_id is null then
        raise exception 'episode_not_found';
      end if;
    end if;
  exception
    when unique_violation then
      select assets.trashed_at
        into clash_trashed
      from public.assets
      where assets.project_id = target_project_id
        and assets.organization_id = caller_org
        and assets.kind = write_kind
        and assets.name = stored_name
        and assets.deleted_at is null
        and (save_library_asset.asset_id is null or assets.id <> save_library_asset.asset_id)
      order by assets.trashed_at nulls first
      limit 1;

      if found and clash_trashed is not null then
        raise exception 'name_trashed';
      end if;
      raise exception 'name_taken';
  end;

  insert into public.episode_assets (episode_id, asset_id, organization_id)
  values (save_library_asset.episode_id, saved_id, caller_org)
  on conflict do nothing;

  return saved_id;
end;
$$;

revoke all on function public.save_library_asset(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_library_asset(uuid, uuid, uuid, text, text, jsonb) to authenticated;

create or replace function public.keep_episode_asset(
  project_id uuid,
  episode_id uuid,
  asset_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_project_id uuid;
  locked_at timestamptz;
  episode_trashed timestamptz;
  project_trashed timestamptz;
  asset_trashed timestamptz;
  asset_deleted timestamptz;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select seasons.project_id, episodes.script_locked_at, episodes.trashed_at, projects.trashed_at
    into target_project_id, locked_at, episode_trashed, project_trashed
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  where episodes.id = keep_episode_asset.episode_id
    and episodes.organization_id = caller_org
    and seasons.organization_id = caller_org
    and projects.organization_id = caller_org
    and projects.id = keep_episode_asset.project_id;

  if not found or episode_trashed is not null or project_trashed is not null then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  select assets.trashed_at, assets.deleted_at
    into asset_trashed, asset_deleted
  from public.assets
  where assets.id = keep_episode_asset.asset_id
    and assets.project_id = target_project_id
    and assets.organization_id = caller_org
    and assets.kind in ('character', 'scene', 'prop');

  if not found or asset_deleted is not null then
    raise exception 'episode_not_found';
  end if;

  if asset_trashed is not null then
    raise exception 'name_trashed';
  end if;

  insert into public.episode_assets (episode_id, asset_id, organization_id)
  values (keep_episode_asset.episode_id, keep_episode_asset.asset_id, caller_org)
  on conflict on constraint episode_assets_pkey do nothing;
end;
$$;

revoke all on function public.keep_episode_asset(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.keep_episode_asset(uuid, uuid, uuid) to authenticated;

create or replace function public.unbind_episode_asset(
  project_id uuid,
  episode_id uuid,
  asset_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_project_id uuid;
  episode_trashed timestamptz;
  project_trashed timestamptz;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select seasons.project_id, episodes.trashed_at, projects.trashed_at
    into target_project_id, episode_trashed, project_trashed
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  where episodes.id = unbind_episode_asset.episode_id
    and episodes.organization_id = caller_org
    and seasons.organization_id = caller_org
    and projects.organization_id = caller_org
    and projects.id = unbind_episode_asset.project_id;

  if not found or episode_trashed is not null or project_trashed is not null then
    raise exception 'episode_not_found';
  end if;

  if not exists (
    select 1
    from public.assets
    where assets.id = unbind_episode_asset.asset_id
      and assets.project_id = target_project_id
      and assets.organization_id = caller_org
  ) then
    raise exception 'episode_not_found';
  end if;

  delete from public.episode_assets
  where episode_assets.episode_id = unbind_episode_asset.episode_id
    and episode_assets.asset_id = unbind_episode_asset.asset_id
    and episode_assets.organization_id = caller_org;
end;
$$;

revoke all on function public.unbind_episode_asset(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.unbind_episode_asset(uuid, uuid, uuid) to authenticated;
