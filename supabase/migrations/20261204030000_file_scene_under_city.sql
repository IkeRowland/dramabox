create table public.places (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  light text not null,
  ground text not null,
  movement text not null,
  distinguish text not null,
  constraint places_lines_not_blank check (
    btrim(name) <> ''
    and lower(btrim(name)) <> 'unplaced'
    and btrim(light) <> ''
    and btrim(ground) <> ''
    and btrim(movement) <> ''
    and btrim(distinguish) <> ''
  )
);

create unique index places_project_lower_name_idx
  on public.places (project_id, lower(name));

create index places_organization_id_idx on public.places (organization_id);

alter table public.places enable row level security;

revoke all on table public.places from public, anon, authenticated;

grant select on table public.places to authenticated;

create policy places_select_authenticated
on public.places
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

alter table public.assets
  add column place_id uuid null references public.places (id);

alter table public.assets
  add constraint assets_place_id_scene check (place_id is null or kind = 'scene');

create index assets_place_id_idx on public.assets (place_id);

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
    if apply_extract_result.provider_billed is distinct from true
       or apply_extract_result.amount_usd is null
       or target_charge <= apply_extract_result.amount_usd then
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
          end
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
          returning assets.id into resolved_id;
        else
          update public.assets
          set name = stored_name,
              facts = replacement_facts
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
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
            place_id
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
            end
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
              end
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
              returning assets.id into resolved_id;
            else
              update public.assets
              set name = stored_name,
                  facts = replacement_facts
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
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

  if apply_extract_result.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;

revoke all on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) to authenticated;

create function public.assign_scene_place(project_id uuid, episode_id uuid, asset_id uuid, place_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  episode_row_id uuid;
  episode_project_id uuid;
  found_asset uuid;
  found_place uuid;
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

  select episodes.id, seasons.project_id
    into episode_row_id, episode_project_id
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where episodes.id = assign_scene_place.episode_id
    and episodes.organization_id = caller_org;

  if episode_row_id is null or episode_project_id is distinct from assign_scene_place.project_id then
    raise exception 'episode_not_found';
  end if;

  select assets.id into found_asset
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = episode_row_id
  where assets.id = assign_scene_place.asset_id
    and assets.project_id = assign_scene_place.project_id
    and assets.organization_id = caller_org
    and assets.kind = 'scene'
    and assets.deleted_at is null
  for update;

  if found_asset is null then
    raise exception 'asset_not_found';
  end if;

  select places.id into found_place
  from public.places
  where places.id = assign_scene_place.place_id
    and places.project_id = assign_scene_place.project_id
    and places.organization_id = caller_org;

  if found_place is null then
    raise exception 'place_not_found';
  end if;

  update public.assets
  set place_id = found_place
  where assets.id = found_asset;

  return found_asset;
end;
$$;

revoke all on function public.assign_scene_place(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.assign_scene_place(uuid, uuid, uuid, uuid) to authenticated;

create function public.update_place_lines(
  project_id uuid,
  place_id uuid,
  light text,
  ground text,
  movement text,
  distinguish text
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
  requested_light text := btrim(coalesce(update_place_lines.light, ''));
  requested_ground text := btrim(coalesce(update_place_lines.ground, ''));
  requested_movement text := btrim(coalesce(update_place_lines.movement, ''));
  requested_distinguish text := btrim(coalesce(update_place_lines.distinguish, ''));
  found_place uuid;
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

  if requested_light = '' or requested_ground = '' or requested_movement = '' or requested_distinguish = '' then
    raise exception 'blank_place';
  end if;

  update public.places
  set
    light = requested_light,
    ground = requested_ground,
    movement = requested_movement,
    distinguish = requested_distinguish
  where places.id = update_place_lines.place_id
    and places.project_id = update_place_lines.project_id
    and places.organization_id = caller_org
  returning places.id into found_place;

  if found_place is null then
    raise exception 'place_not_found';
  end if;

  return found_place;
end;
$$;

revoke all on function public.update_place_lines(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;

grant execute on function public.update_place_lines(uuid, uuid, text, text, text, text) to authenticated;

create or replace function public.enqueue_still_prompt(episode_id uuid, asset_id uuid)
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
  found_asset uuid;
  asset_kind text;
  style_fragment text;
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
  where episodes.id = enqueue_still_prompt.episode_id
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

  select assets.id, assets.kind into found_asset, asset_kind
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = target_id
  join public.episodes on episodes.id = target_id
  join public.seasons on seasons.id = episodes.season_id
  where assets.id = enqueue_still_prompt.asset_id
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = seasons.project_id
    and assets.kind in ('character', 'scene', 'prop')
    and episode_assets.organization_id = caller_org;

  if found_asset is null then
    raise exception 'asset_not_found';
  end if;

  if asset_kind = 'scene' then
    perform places.id
    from public.assets
    left join public.places on places.id = assets.place_id
    where assets.id = found_asset;
  end if;

  select visual_styles.prompt_fragment into style_fragment
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  join public.visual_styles on visual_styles.id = projects.visual_style_id
  where episodes.id = target_id;

  if style_fragment is null or btrim(style_fragment) = '' then
    raise exception 'blank_visual_style';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.asset_id = found_asset
      and jobs.stage = 'prompt'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'prompt_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.asset_id = found_asset
      and jobs.stage = 'prompt'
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
    failure_code,
    failure_reason,
    extract_kind,
    asset_id
  )
  values (
    caller_org,
    target_id,
    null,
    'prompt',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null,
    null,
    found_asset
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;

create or replace function public.apply_still_prompt_result(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  void_debit boolean,
  passage text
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
  target_asset_id uuid;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  target_project_id uuid;
  resolved_asset uuid;
  asset_kind text;
  asset_place_id uuid;
  place_light text;
  place_ground text;
  place_movement text;
  place_distinguish text;
  style_fragment text;
  stored_passage text;
  stored_prompt text;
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
    jobs.asset_id
  into
    target_job_id,
    target_org,
    target_stage,
    target_status,
    target_charge,
    target_episode_id,
    target_asset_id
  from public.jobs
  where jobs.id = apply_still_prompt_result.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'prompt'
     or target_asset_id is null
     or target_episode_id is null
     or target_status not in ('queued', 'running', 'recoverable') then
    raise exception 'job_not_found';
  end if;

  if apply_still_prompt_result.status = 'succeeded' then
    if apply_still_prompt_result.provider_billed is distinct from true
       or apply_still_prompt_result.amount_usd is null
       or target_charge <= apply_still_prompt_result.amount_usd then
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

    select assets.id, assets.kind, assets.place_id
      into resolved_asset, asset_kind, asset_place_id
    from public.assets
    join public.episode_assets
      on episode_assets.asset_id = assets.id
     and episode_assets.episode_id = target_episode_id
    where assets.id = target_asset_id
      and assets.deleted_at is null
      and assets.organization_id = caller_org
      and assets.project_id = target_project_id
      and assets.kind in ('character', 'scene', 'prop')
      and episode_assets.organization_id = caller_org
    for update of assets;

    if resolved_asset is null then
      raise exception 'asset_not_found';
    end if;

    stored_passage := btrim(apply_still_prompt_result.passage);
    if stored_passage is null or stored_passage = '' then
      raise exception 'blank_prompt';
    end if;

    select visual_styles.prompt_fragment into style_fragment
    from public.projects
    join public.visual_styles on visual_styles.id = projects.visual_style_id
    where projects.id = target_project_id;

    if style_fragment is null or btrim(style_fragment) = '' then
      raise exception 'blank_visual_style';
    end if;

    stored_prompt := btrim(style_fragment) || E'\n' || stored_passage;
    if asset_kind = 'scene' and asset_place_id is not null then
      select places.light, places.ground, places.movement, places.distinguish
        into place_light, place_ground, place_movement, place_distinguish
      from public.places
      where places.id = asset_place_id;

      if place_light is not null and btrim(place_light) <> ''
         and place_ground is not null and btrim(place_ground) <> ''
         and place_movement is not null and btrim(place_movement) <> ''
         and place_distinguish is not null and btrim(place_distinguish) <> '' then
        stored_prompt := btrim(style_fragment) || E'\n\n'
          || 'Light: ' || btrim(place_light) || E'\n'
          || 'Ground: ' || btrim(place_ground) || E'\n'
          || 'Movement: ' || btrim(place_movement) || E'\n'
          || 'Distinguish: ' || btrim(place_distinguish) || E'\n\n'
          || stored_passage;
      end if;
    end if;

    update public.assets
    set
      prompt = stored_prompt,
      prompt_stale = false
    where assets.id = resolved_asset;
  end if;

  update public.jobs
  set
    status = apply_still_prompt_result.status,
    amount_usd = apply_still_prompt_result.amount_usd,
    provider_billed = apply_still_prompt_result.provider_billed,
    failure_code = apply_still_prompt_result.failure_code,
    failure_reason = apply_still_prompt_result.failure_reason,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_still_prompt_result.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;
