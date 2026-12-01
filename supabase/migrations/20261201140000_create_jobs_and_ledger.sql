create table jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  episode_id uuid references episodes(id),
  shot_id uuid,
  stage text not null check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge'
  )),
  status text not null check (status in (
    'queued', 'running', 'succeeded', 'failed', 'blocked', 'recoverable'
  )),
  muapi_request_id text,
  muapi_endpoint text,
  amount_usd numeric(12, 6),
  credit_charge numeric(12, 4) not null default 0,
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  output_path text,
  failure_code text,
  failure_reason text,
  provider_billed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index jobs_one_open_request
  on jobs (muapi_request_id)
  where muapi_request_id is not null;

create index jobs_organization_id_status_idx
  on jobs (organization_id, status);

create index jobs_episode_id_created_at_idx
  on jobs (episode_id, created_at desc);

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('grant', 'purchase', 'debit', 'void')),
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  credits numeric(12, 4) not null check (credits > 0),
  job_id uuid references jobs(id),
  paystack_reference text,
  posted boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index ledger_paystack_once
  on ledger_entries (paystack_reference)
  where paystack_reference is not null;

alter table jobs enable row level security;
alter table ledger_entries enable row level security;

revoke all on table jobs from public, anon, authenticated;
revoke all on table ledger_entries from public, anon, authenticated;
grant select on table jobs to authenticated;
grant select on table ledger_entries to authenticated;

create policy jobs_select_authenticated
on jobs
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy ledger_entries_select_authenticated
on ledger_entries
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create or replace function public.create_organization(name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_name text := btrim(create_organization.name);
  created_id uuid;
  membership_count integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_id::text, 0));

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count > 0 then
    raise exception 'already_in_organization';
  end if;

  insert into public.organizations (name)
  values (requested_name)
  returning id into created_id;

  insert into public.memberships (organization_id, user_id, role)
  values (created_id, caller_id, 'owner');

  insert into public.ledger_entries (
    organization_id,
    kind,
    balance_kind,
    credits,
    job_id,
    paystack_reference,
    posted
  )
  values (created_id, 'grant', 'sandbox', 1000, null, null, true);

  return created_id;
end;
$$;

revoke all on function public.create_organization(text) from public, anon, authenticated, service_role;
grant execute on function public.create_organization(text) to authenticated;

insert into ledger_entries (
  organization_id,
  kind,
  balance_kind,
  credits,
  job_id,
  paystack_reference,
  posted
)
select organizations.id, 'grant', 'sandbox', 1000, null, null, true
from organizations
where not exists (
  select 1 from ledger_entries
  where ledger_entries.organization_id = organizations.id
    and ledger_entries.kind = 'grant'
    and ledger_entries.balance_kind = 'sandbox'
);

create or replace function public.insert_job(
  episode_id uuid,
  stage text,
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
  where episodes.id = insert_job.episode_id;

  if episode_org is null or episode_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if insert_job.stage not in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge'
  ) then
    raise exception 'invalid_stage';
  end if;

  if insert_job.status not in (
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
    muapi_request_id,
    muapi_endpoint,
    amount_usd,
    credit_charge,
    balance_kind,
    output_path,
    provider_billed
  )
  values (
    caller_org,
    insert_job.episode_id,
    null,
    insert_job.stage,
    insert_job.status,
    null,
    null,
    insert_job.amount_usd,
    coalesce(insert_job.credit_charge, 0),
    'sandbox',
    insert_job.output_path,
    false
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.insert_job(uuid, text, text, numeric, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.insert_job(uuid, text, text, numeric, numeric, text) to authenticated;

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
  available_credits numeric(12, 4);
  running_jobs integer;
  created_entry_id uuid;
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

  perform 1
  from public.ledger_entries
  where ledger_entries.organization_id = ledger_hold.organization_id
  for update;

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0) into available_credits
  from public.ledger_entries
  where ledger_entries.organization_id = ledger_hold.organization_id
    and ledger_entries.balance_kind = ledger_hold.balance_kind;

  if available_credits < ledger_hold.credits then
    raise exception 'balance_insufficient';
  end if;

  select count(*) into running_jobs
  from public.jobs
  where jobs.organization_id = ledger_hold.organization_id
    and jobs.status in ('queued', 'running')
    and jobs.id is distinct from ledger_hold.job_id;

  if running_jobs >= cap then
    raise exception 'concurrency_cap';
  end if;

  insert into public.ledger_entries (
    organization_id,
    kind,
    balance_kind,
    credits,
    job_id,
    paystack_reference,
    posted
  )
  values (
    ledger_hold.organization_id,
    'debit',
    ledger_hold.balance_kind,
    ledger_hold.credits,
    ledger_hold.job_id,
    null,
    false
  )
  returning id into created_entry_id;

  return created_entry_id;
end;
$$;

revoke all on function public.ledger_hold(uuid, uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.ledger_hold(uuid, uuid, numeric, text) to authenticated;
