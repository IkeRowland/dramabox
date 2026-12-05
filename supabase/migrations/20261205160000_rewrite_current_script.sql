-- Rewrite enqueues from the current script. It does not read raw text, target length, or accepted beats.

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
    episodes.script_locked_at
    into target_id, target_org, locked_at
  from public.episodes
  where episodes.id = enqueue_rewrite.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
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
