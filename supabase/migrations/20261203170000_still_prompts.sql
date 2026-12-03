alter table public.jobs drop constraint jobs_stage_check;

alter table public.jobs
  add constraint jobs_stage_check
  check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge', 'prompt'
  ));

alter table public.jobs
  add column asset_id uuid null references public.assets(id);

create index jobs_asset_id_idx on public.jobs (asset_id);

create function public.insert_job(
  episode_id uuid,
  stage text,
  status text,
  amount_usd numeric,
  credit_charge numeric,
  output_path text,
  extract_kind text,
  asset_id uuid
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
  found_asset uuid;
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
  where episodes.id = insert_job.episode_id;

  if episode_org is null or episode_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if insert_job.stage is distinct from 'prompt' then
    raise exception 'invalid_stage';
  end if;

  if insert_job.status not in (
    'queued', 'running', 'succeeded', 'failed', 'blocked', 'recoverable'
  ) then
    raise exception 'invalid_status';
  end if;

  if insert_job.extract_kind is not null then
    raise exception 'invalid_asset';
  end if;

  select assets.id into found_asset
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = insert_job.episode_id
  join public.episodes on episodes.id = insert_job.episode_id
  join public.seasons on seasons.id = episodes.season_id
  where assets.id = insert_job.asset_id
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = seasons.project_id
    and assets.kind in ('character', 'scene', 'prop')
    and episode_assets.organization_id = caller_org;

  if found_asset is null then
    raise exception 'invalid_asset';
  end if;

  insert into public.jobs (
    organization_id,
    episode_id,
    shot_id,
    stage,
    status,
    muapi_request_id,
    muapi_endpoint,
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
    insert_job.episode_id,
    null,
    'prompt',
    insert_job.status,
    null,
    null,
    insert_job.amount_usd,
    coalesce(insert_job.credit_charge, 0),
    'sandbox',
    insert_job.output_path,
    false,
    null,
    found_asset
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.insert_job(uuid, text, text, numeric, numeric, text, text, uuid) from public, anon, authenticated, service_role;

grant execute on function public.insert_job(uuid, text, text, numeric, numeric, text, text, uuid) to authenticated;

create function public.enqueue_still_prompt(episode_id uuid, asset_id uuid)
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

  select assets.id into found_asset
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

revoke all on function public.enqueue_still_prompt(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_still_prompt(uuid, uuid) to authenticated;

create function public.apply_still_prompt_result(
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
  style_fragment text;
  stored_passage text;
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

    select assets.id into resolved_asset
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

    update public.assets
    set
      prompt = btrim(style_fragment) || E'\n' || stored_passage,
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

grant execute on function public.apply_still_prompt_result(uuid, text, numeric, boolean, text, text, boolean, text) to authenticated;
