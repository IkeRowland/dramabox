-- Daily operations console.
-- Outstanding credits stay the ledger sum. This migration does not add a balance column.
-- Webhook receipts store a source, an event type, and a verification boolean.
-- They do not store a request body, a signing secret, or a provider key.
-- Pausing live generation refuses a new live insert. It does not update a job
-- that is already queued or running. Sandbox inserts are unchanged.

create table public.platform_settings (
  singleton boolean primary key default true check (singleton),
  live_generation_paused boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (singleton, live_generation_paused)
values (true, false);

alter table public.platform_settings enable row level security;
revoke all on table public.platform_settings from public, anon, authenticated;

create table public.webhook_receipts (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('muapi', 'paystack')),
  event_type text not null check (event_type ~ '^[A-Za-z0-9._:-]{1,80}$'),
  verified boolean not null,
  received_at timestamptz not null default now()
);

create index webhook_receipts_received_at_idx
  on public.webhook_receipts (received_at desc);

alter table public.webhook_receipts enable row level security;
revoke all on table public.webhook_receipts from public, anon, authenticated;
grant select on table public.webhook_receipts to authenticated;

create policy webhook_receipts_select_platform_admin
on public.webhook_receipts
for select
to authenticated
using (public.is_platform_admin());

create index jobs_created_at_idx on public.jobs (created_at desc);

create index jobs_attention_created_at_idx
  on public.jobs (created_at desc)
  where status in ('failed', 'recoverable');

create index ledger_entries_created_at_idx
  on public.ledger_entries (created_at desc);

create index audit_events_created_at_idx
  on public.audit_events (created_at desc);

create index audit_events_action_idx
  on public.audit_events (action);

alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check
  check (action in (
    'platform_admin.grant',
    'platform_admin.revoke',
    'provider_credential.replace',
    'provider_credential.remove',
    'model_catalog.save',
    'model_catalog.retire',
    'task_route.save',
    'user.suspend',
    'user.restore',
    'organization.suspend',
    'organization.restore',
    'membership.role',
    'credit_pack.save',
    'credit_pack.retire',
    'credit.adjust',
    'live_generation.pause',
    'live_generation.resume',
    'organization.export'
  ));

alter table public.audit_events drop constraint audit_events_target_type_check;
alter table public.audit_events add constraint audit_events_target_type_check
  check (target_type in (
    'user',
    'provider',
    'model',
    'task_route',
    'organization',
    'membership',
    'credit_pack',
    'platform'
  ));

create or replace function private.refuse_live_enqueue_when_paused()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.balance_kind = 'live' and exists (
    select 1
    from public.platform_settings
    where platform_settings.live_generation_paused
  ) then
    raise exception 'live_generation_paused';
  end if;

  return new;
end;
$$;

create trigger jobs_refuse_live_enqueue_when_paused
before insert on public.jobs
for each row
execute function private.refuse_live_enqueue_when_paused();

create or replace function public.live_generation_paused()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select platform_settings.live_generation_paused
      from public.platform_settings
      where platform_settings.singleton
    ),
    false
  );
$$;

create or replace function public.set_live_generation_paused(paused boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested boolean := set_live_generation_paused.paused;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested is null then
    raise exception 'missing_target';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dramabox.platform_settings', 0));

  update public.platform_settings
  set live_generation_paused = requested,
      updated_at = now()
  where platform_settings.singleton;

  if not found then
    insert into public.platform_settings (singleton, live_generation_paused)
    values (true, requested);
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    case when requested then 'live_generation.pause' else 'live_generation.resume' end,
    'platform',
    'live_generation_paused',
    case
      when requested then 'Paused live generation'
      else 'Resumed live generation'
    end
  );
end;
$$;

create or replace function public.read_operations_home(
  period_start timestamptz,
  period_end timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  new_users integer;
  new_organizations integer;
  queued_count integer;
  running_count integer;
  succeeded_count integer;
  failed_count integer;
  blocked_count integer;
  recoverable_count integer;
  sandbox_outstanding text;
  live_outstanding text;
  provider_cost text;
  credit_charges text;
  is_paused boolean;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if read_operations_home.period_start is null
     or read_operations_home.period_end is null
     or read_operations_home.period_end <= read_operations_home.period_start then
    raise exception 'invalid_period';
  end if;

  select count(*)::integer into new_users
  from auth.users
  where users.created_at >= read_operations_home.period_start
    and users.created_at < read_operations_home.period_end;

  select count(*)::integer into new_organizations
  from public.organizations
  where organizations.created_at >= read_operations_home.period_start
    and organizations.created_at < read_operations_home.period_end;

  select
    coalesce(sum(case when jobs.status = 'queued' then 1 else 0 end), 0)::integer,
    coalesce(sum(case when jobs.status = 'running' then 1 else 0 end), 0)::integer,
    coalesce(sum(case when jobs.status = 'succeeded' then 1 else 0 end), 0)::integer,
    coalesce(sum(case when jobs.status = 'failed' then 1 else 0 end), 0)::integer,
    coalesce(sum(case when jobs.status = 'blocked' then 1 else 0 end), 0)::integer,
    coalesce(sum(case when jobs.status = 'recoverable' then 1 else 0 end), 0)::integer
  into queued_count, running_count, succeeded_count, failed_count, blocked_count, recoverable_count
  from public.jobs
  where jobs.created_at >= read_operations_home.period_start
    and jobs.created_at < read_operations_home.period_end;

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0)::text into sandbox_outstanding
  from public.ledger_entries
  where ledger_entries.balance_kind = 'sandbox';

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0)::text into live_outstanding
  from public.ledger_entries
  where ledger_entries.balance_kind = 'live';

  select coalesce(sum(jobs.amount_usd), 0)::text into provider_cost
  from public.jobs
  where jobs.created_at >= read_operations_home.period_start
    and jobs.created_at < read_operations_home.period_end;

  select coalesce(sum(ledger_entries.credits), 0)::text into credit_charges
  from public.ledger_entries
  where ledger_entries.kind = 'debit'
    and ledger_entries.posted
    and ledger_entries.created_at >= read_operations_home.period_start
    and ledger_entries.created_at < read_operations_home.period_end;

  select public.live_generation_paused() into is_paused;

  return jsonb_build_object(
    'periodStart', read_operations_home.period_start,
    'periodEnd', read_operations_home.period_end,
    'newUsers', new_users,
    'newOrganizations', new_organizations,
    'jobsByStatus', jsonb_build_object(
      'queued', queued_count,
      'running', running_count,
      'succeeded', succeeded_count,
      'failed', failed_count,
      'blocked', blocked_count,
      'recoverable', recoverable_count
    ),
    'sandboxCreditsOutstanding', sandbox_outstanding,
    'liveCreditsOutstanding', live_outstanding,
    'providerCost', provider_cost,
    'creditCharges', credit_charges,
    'liveGenerationPaused', is_paused
  );
end;
$$;

create or replace function public.list_attention_jobs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  job_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  select coalesce(
    jsonb_agg(recent.item order by recent.sort_at desc),
    '[]'::jsonb
  ) into job_rows
  from (
    select
      jobs.created_at as sort_at,
      jsonb_build_object(
        'id', jobs.id,
        'organizationId', jobs.organization_id,
        'organizationName', organizations.name,
        'stage', jobs.stage,
        'status', jobs.status,
        'failureReason', jobs.failure_reason,
        'providerCost', jobs.amount_usd,
        'createdAt', jobs.created_at
      ) as item
    from public.jobs
    join public.organizations on organizations.id = jobs.organization_id
    where jobs.status in ('failed', 'recoverable')
    order by jobs.created_at desc
    limit 100
  ) as recent;

  return job_rows;
end;
$$;

create or replace function public.read_attention_job(target_job_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := read_attention_job.target_job_id;
  job_row jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  select jsonb_build_object(
    'id', jobs.id,
    'organizationId', jobs.organization_id,
    'organizationName', organizations.name,
    'stage', jobs.stage,
    'status', jobs.status,
    'failureCode', jobs.failure_code,
    'failureReason', jobs.failure_reason,
    'providerCost', jobs.amount_usd,
    'creditCharge', jobs.credit_charge,
    'balanceKind', jobs.balance_kind,
    'createdAt', jobs.created_at,
    'updatedAt', jobs.updated_at
  ) into job_row
  from public.jobs
  join public.organizations on organizations.id = jobs.organization_id
  where jobs.id = requested_id
    and jobs.status in ('failed', 'recoverable');

  if job_row is null then
    raise exception 'job_not_found';
  end if;

  return job_row;
end;
$$;

create or replace function public.list_webhook_receipts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  receipt_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  select coalesce(
    jsonb_agg(recent.item order by recent.sort_at desc),
    '[]'::jsonb
  ) into receipt_rows
  from (
    select
      webhook_receipts.received_at as sort_at,
      jsonb_build_object(
        'id', webhook_receipts.id,
        'source', webhook_receipts.source,
        'eventType', webhook_receipts.event_type,
        'verified', webhook_receipts.verified,
        'receivedAt', webhook_receipts.received_at
      ) as item
    from public.webhook_receipts
    order by webhook_receipts.received_at desc
    limit 50
  ) as recent;

  return receipt_rows;
end;
$$;

create or replace function public.search_audit_events(
  actor text,
  action text,
  on_date date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  actor_filter text := nullif(btrim(coalesce(search_audit_events.actor, '')), '');
  action_filter text := nullif(btrim(coalesce(search_audit_events.action, '')), '');
  event_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if actor_filter is not null then
    actor_filter := replace(replace(actor_filter, '%', ''), '_', '');
    if actor_filter = '' then
      actor_filter := null;
    end if;
  end if;

  select coalesce(
    jsonb_agg(recent.item order by recent.sort_at desc),
    '[]'::jsonb
  ) into event_rows
  from (
    select
      audit_events.created_at as sort_at,
      jsonb_build_object(
        'id', audit_events.id,
        'actorUserId', audit_events.actor_user_id,
        'actorEmail', coalesce(users.email::text, ''),
        'action', audit_events.action,
        'targetType', audit_events.target_type,
        'targetId', audit_events.target_id,
        'summary', audit_events.summary,
        'createdAt', audit_events.created_at
      ) as item
    from public.audit_events
    join auth.users as users on users.id = audit_events.actor_user_id
    where (
      actor_filter is null
      or position(lower(actor_filter) in lower(coalesce(users.email::text, ''))) > 0
      or audit_events.actor_user_id::text = actor_filter
    )
      and (action_filter is null or audit_events.action = action_filter)
      and (
        search_audit_events.on_date is null
        or (audit_events.created_at at time zone 'utc')::date = search_audit_events.on_date
      )
    order by audit_events.created_at desc
    limit 100
  ) as recent;

  return event_rows;
end;
$$;

create or replace function public.list_export_organizations()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  organization_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  select coalesce(
    jsonb_agg(named.item order by named.sort_name),
    '[]'::jsonb
  ) into organization_rows
  from (
    select
      organizations.name as sort_name,
      jsonb_build_object(
        'organizationId', organizations.id,
        'name', organizations.name
      ) as item
    from public.organizations
    order by organizations.name
  ) as named;

  return organization_rows;
end;
$$;

create or replace function public.export_organization_records(target_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := export_organization_records.target_organization_id;
  job_rows jsonb;
  ledger_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  if not exists (
    select 1 from public.organizations where organizations.id = requested_id
  ) then
    raise exception 'no_organization';
  end if;

  select coalesce(
    jsonb_agg(recent.item order by recent.sort_at desc),
    '[]'::jsonb
  ) into job_rows
  from (
    select
      jobs.created_at as sort_at,
      jsonb_build_object(
        'id', jobs.id,
        'organizationId', jobs.organization_id,
        'createdAt', jobs.created_at,
        'updatedAt', jobs.updated_at,
        'amountUsd', jobs.amount_usd,
        'credits', jobs.credit_charge,
        'balanceKind', jobs.balance_kind,
        'status', jobs.status,
        'stage', jobs.stage,
        'reason', jobs.failure_reason
      ) as item
    from public.jobs
    where jobs.organization_id = requested_id
    order by jobs.created_at desc
  ) as recent;

  select coalesce(
    jsonb_agg(recent.item order by recent.sort_at desc),
    '[]'::jsonb
  ) into ledger_rows
  from (
    select
      ledger_entries.created_at as sort_at,
      jsonb_build_object(
        'id', ledger_entries.id,
        'organizationId', ledger_entries.organization_id,
        'jobId', ledger_entries.job_id,
        'createdAt', ledger_entries.created_at,
        'credits', ledger_entries.credits,
        'balanceKind', ledger_entries.balance_kind,
        'kind', ledger_entries.kind,
        'posted', ledger_entries.posted,
        'reason', ledger_entries.reason
      ) as item
    from public.ledger_entries
    where ledger_entries.organization_id = requested_id
    order by ledger_entries.created_at desc
  ) as recent;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization.export',
    'organization',
    requested_id::text,
    'Exported organization ledger and jobs'
  );

  return jsonb_build_object(
    'organizationId', requested_id,
    'jobs', job_rows,
    'ledger', ledger_rows
  );
end;
$$;

revoke all on function private.refuse_live_enqueue_when_paused() from public, anon, authenticated, service_role;
revoke all on function public.live_generation_paused() from public, anon, authenticated, service_role;
revoke all on function public.set_live_generation_paused(boolean) from public, anon, authenticated, service_role;
revoke all on function public.read_operations_home(timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.list_attention_jobs() from public, anon, authenticated, service_role;
revoke all on function public.read_attention_job(uuid) from public, anon, authenticated, service_role;
revoke all on function public.list_webhook_receipts() from public, anon, authenticated, service_role;
revoke all on function public.search_audit_events(text, text, date) from public, anon, authenticated, service_role;
revoke all on function public.list_export_organizations() from public, anon, authenticated, service_role;
revoke all on function public.export_organization_records(uuid) from public, anon, authenticated, service_role;

grant execute on function private.refuse_live_enqueue_when_paused() to authenticated, service_role;
grant execute on function public.live_generation_paused() to authenticated;
grant execute on function public.set_live_generation_paused(boolean) to authenticated;
grant execute on function public.read_operations_home(timestamptz, timestamptz) to authenticated;
grant execute on function public.list_attention_jobs() to authenticated;
grant execute on function public.read_attention_job(uuid) to authenticated;
grant execute on function public.list_webhook_receipts() to authenticated;
grant execute on function public.search_audit_events(text, text, date) to authenticated;
grant execute on function public.list_export_organizations() to authenticated;
grant execute on function public.export_organization_records(uuid) to authenticated;
