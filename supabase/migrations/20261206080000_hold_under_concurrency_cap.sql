-- ledger_hold does not insert a debit. It raises concurrency_cap only when
-- queued and running jobs, of every stage, are already at the organization's cap.
-- enqueue_rewrite uses that same count so a new rewrite cannot queue past the cap.

create or replace function public.ledger_hold(
  organization_id uuid,
  job_id uuid,
  credits numeric,
  balance_kind text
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
  job_org uuid;
  cap integer;
  open_jobs integer;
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

  if caller_org is null or caller_org is distinct from ledger_hold.organization_id then
    raise exception 'forbidden';
  end if;

  if ledger_hold.balance_kind is distinct from 'sandbox'
     and ledger_hold.balance_kind is distinct from 'live' then
    raise exception 'invalid_balance_kind';
  end if;

  if ledger_hold.credits is null or ledger_hold.credits <= 0 then
    raise exception 'validation';
  end if;

  select jobs.organization_id into job_org
  from public.jobs
  where jobs.id = ledger_hold.job_id;

  if job_org is null or job_org is distinct from ledger_hold.organization_id then
    raise exception 'job_not_found';
  end if;

  select organizations.concurrency_cap into cap
  from public.organizations
  where organizations.id = ledger_hold.organization_id
  for update;

  select count(*) into open_jobs
  from public.jobs
  where jobs.organization_id = ledger_hold.organization_id
    and jobs.status in ('queued', 'running')
    and jobs.id is distinct from ledger_hold.job_id;

  if cap is not null and open_jobs >= cap then
    raise exception 'concurrency_cap';
  end if;

  return null;
end;
$$;

revoke all on function public.ledger_hold(uuid, uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.ledger_hold(uuid, uuid, numeric, text) to authenticated;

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
  cap integer;
  open_jobs integer;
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

  select organizations.concurrency_cap into cap
  from public.organizations
  where organizations.id = caller_org
  for update;

  select count(*) into open_jobs
  from public.jobs
  where jobs.organization_id = caller_org
    and jobs.status in ('queued', 'running');

  if cap is not null and open_jobs >= cap then
    raise exception 'concurrency_cap';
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
