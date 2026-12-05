-- A still prompt is a Grok text job. It does not read the catalog or debit credits.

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
  created_job_id uuid;
  open_fields text;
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

  select string_agg(asset_blanks.field, ', ' order by case asset_blanks.field
    when 'age impression' then 1
    when 'hair' then 2
    when 'build' then 3
    when 'materials' then 4
    else 5
  end)
    into open_fields
  from public.asset_blanks
  where asset_blanks.asset_id = found_asset
    and asset_blanks.status = 'open';

  if open_fields is not null and btrim(open_fields) <> '' then
    raise exception 'Decide the open facts first. %', open_fields;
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
    asset_id,
    model_id
  )
  values (
    caller_org,
    target_id,
    null,
    'prompt',
    'queued',
    null,
    0,
    'sandbox',
    null,
    null,
    null,
    false,
    null,
    null,
    null,
    found_asset,
    'grok-4.7'
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_still_prompt(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_still_prompt(uuid, uuid) to authenticated;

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
  asset_site_id uuid;
  asset_side text;
  site_materials text;
  site_condition text;
  place_light text;
  place_ground text;
  place_movement text;
  place_distinguish text;
  style_fragment text;
  stored_passage text;
  stored_prompt text;
begin
  if caller_id is null then
    select jobs.organization_id into caller_org
    from public.jobs
    where jobs.id = apply_still_prompt_result.job_id;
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

    select assets.id, assets.kind, assets.place_id, assets.site_id, assets.side
      into resolved_asset, asset_kind, asset_place_id, asset_site_id, asset_side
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
        if asset_site_id is not null and asset_side in ('interior', 'exterior') then
          select sites.materials, sites.condition
            into site_materials, site_condition
          from public.sites
          where sites.id = asset_site_id
            and sites.place_id = asset_place_id;
          if site_materials is not null and btrim(site_materials) <> ''
             and site_condition is not null and btrim(site_condition) <> '' then
            stored_prompt := btrim(style_fragment) || E'\n\n'
              || 'Light: ' || btrim(place_light) || E'\n'
              || 'Ground: ' || btrim(place_ground) || E'\n'
              || 'Movement: ' || btrim(place_movement) || E'\n'
              || 'Distinguish: ' || btrim(place_distinguish) || E'\n\n'
              || 'Materials: ' || btrim(site_materials) || E'\n'
              || 'Condition: ' || btrim(site_condition) || E'\n'
              || 'Side: ' || asset_side || E'\n\n'
              || stored_passage;
          end if;
        end if;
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

revoke all on function public.apply_still_prompt_result(uuid, text, numeric, boolean, text, text, boolean, text) from public, anon, authenticated, service_role;

grant execute on function public.apply_still_prompt_result(uuid, text, numeric, boolean, text, text, boolean, text) to authenticated, service_role;
