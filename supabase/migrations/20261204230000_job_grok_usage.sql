-- Jobs store the Grok model and the usage object xAI returns.
-- Rewrite, beats, extraction, and preset starts no longer read the catalog or debit credits.

alter table public.jobs
  add column if not exists model_id text,
  add column if not exists usage jsonb,
  add column if not exists output_text text;

create or replace function public.enqueue_rewrite(episode_id uuid)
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
  stored_raw text;
  stored_seconds integer;
  accepted_at timestamptz;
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

  select
    episodes.id,
    episodes.organization_id,
    episodes.script_locked_at,
    episodes.raw_text,
    episodes.target_seconds,
    episodes.beats_accepted_at
    into target_id, target_org, locked_at, stored_raw, stored_seconds, accepted_at
  from public.episodes
  where episodes.id = enqueue_rewrite.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if btrim(stored_raw) = '' then
    raise exception 'raw_empty';
  end if;

  if stored_seconds is null
     or stored_seconds <= 0
     or accepted_at is null
     or not exists (
       select 1
       from public.episode_beats
       where episode_beats.episode_id = target_id
     ) then
    raise exception 'beats_not_accepted';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'rewrite'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'rewrite_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'rewrite'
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
    model_id
  )
  values (
    caller_org,
    target_id,
    null,
    'rewrite',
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
    'grok-4.7'
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_rewrite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_rewrite(uuid) to authenticated;

create or replace function public.enqueue_beats(episode_id uuid)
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
  stored_raw text;
  stored_seconds integer;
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

  select
    episodes.id,
    episodes.organization_id,
    episodes.script_locked_at,
    episodes.raw_text,
    episodes.target_seconds
    into target_id, target_org, locked_at, stored_raw, stored_seconds
  from public.episodes
  where episodes.id = enqueue_beats.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if btrim(stored_raw) = '' then
    raise exception 'raw_empty';
  end if;

  if stored_seconds is null or stored_seconds <= 0 then
    raise exception 'length_unset';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'beats'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'beats_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'beats'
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
    model_id
  )
  values (
    caller_org,
    target_id,
    null,
    'beats',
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
    'grok-4.7'
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_beats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_beats(uuid) to authenticated;

create or replace function public.enqueue_extract(episode_id uuid, kind text)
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
  current_revision uuid;
  revision_script text;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.script, episodes.script_revision_id
    into target_id, target_org, locked_at, stored_script, current_revision
  from public.episodes
  where episodes.id = enqueue_extract.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if current_revision is not null then
    select script_revisions.body
      into revision_script
    from public.script_revisions
    where script_revisions.id = current_revision
      and script_revisions.episode_id = target_id;
    if revision_script is not null then
      stored_script := revision_script;
    end if;
  end if;

  stored_script := public.script_without_omitted(stored_script);

  if btrim(stored_script) = '' then
    raise exception 'script_empty';
  end if;

  if enqueue_extract.kind is null
     or enqueue_extract.kind not in ('character', 'scene', 'prop') then
    raise exception 'invalid_kind';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'extract'
      and jobs.extract_kind = enqueue_extract.kind
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'extract_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'extract'
      and jobs.extract_kind = enqueue_extract.kind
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
    model_id
  )
  values (
    caller_org,
    target_id,
    null,
    'extract',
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
    enqueue_extract.kind,
    'grok-4.7'
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_extract(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_extract(uuid, text) to authenticated;

create or replace function public.enqueue_style_develop(style_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  caller_role text;
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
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

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = enqueue_style_develop.style_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.visual_style_id = target_id
      and jobs.stage = 'style'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'style_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.visual_style_id = target_id
      and jobs.stage = 'style'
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
    visual_style_id,
    style_part,
    model_id
  )
  values (
    caller_org,
    null,
    null,
    'style',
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
    null,
    target_id,
    'text',
    'grok-4.7'
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_style_develop(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_style_develop(uuid) to authenticated;
