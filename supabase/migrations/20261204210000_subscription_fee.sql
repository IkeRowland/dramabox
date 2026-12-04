-- One monthly price. The annual charge is that amount times ten and is not stored.
-- A Paystack event id is applied once. Credit pack tables and ledger rows stay.
-- Enqueue no longer checks a credit balance and no longer inserts a debit.

create table public.billing_settings (
  singleton boolean primary key default true check (singleton),
  monthly_amount_minor integer not null check (monthly_amount_minor > 0 and monthly_amount_minor <= 999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz not null default now()
);

alter table public.billing_settings enable row level security;

revoke all on table public.billing_settings from public, anon, authenticated;
grant select on table public.billing_settings to authenticated;

create policy billing_settings_select_member
on public.billing_settings
for select
to authenticated
using (
  public.is_platform_admin()
  or exists (
    select 1
    from public.memberships
    where memberships.user_id = auth.uid()
  )
);

create table public.organization_subscriptions (
  organization_id uuid primary key references public.organizations (id),
  interval text not null check (interval in ('monthly', 'annual')),
  status text not null check (status in ('incomplete', 'active', 'past_due', 'cancelled')),
  current_period_end timestamptz,
  paystack_customer_code text,
  paystack_subscription_code text,
  updated_at timestamptz not null default now()
);

alter table public.organization_subscriptions enable row level security;

revoke all on table public.organization_subscriptions from public, anon, authenticated;
grant select (
  organization_id,
  interval,
  status,
  current_period_end
) on table public.organization_subscriptions to authenticated;

create policy organization_subscriptions_select_member
on public.organization_subscriptions
for select
to authenticated
using (
  organization_id in (select private.caller_organization_ids())
  or public.is_platform_admin()
);

create index organization_subscriptions_status_interval_idx
  on public.organization_subscriptions (status, interval);

create table public.billing_events (
  paystack_event_id text primary key check (char_length(paystack_event_id) between 1 and 200),
  organization_id uuid not null references public.organizations (id),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  applied_at timestamptz not null default now()
);

alter table public.billing_events enable row level security;

revoke all on table public.billing_events from public, anon, authenticated;

create index billing_events_organization_id_idx
  on public.billing_events (organization_id);

create index billing_events_applied_at_idx
  on public.billing_events (applied_at);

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
    'organization.export',
    'billing_settings.save'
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
    'platform',
    'billing_settings'
  ));

create or replace function public.save_billing_settings(
  monthly_amount_minor integer,
  currency text
) returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  caller_id uuid := auth.uid();
  requested_amount integer := save_billing_settings.monthly_amount_minor;
  requested_currency text := upper(btrim(coalesce(save_billing_settings.currency, '')));
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_amount is null or requested_amount <= 0 or requested_amount > 999999999 then
    raise exception 'invalid_amount';
  end if;

  if requested_currency !~ '^[A-Z]{3}$' then
    raise exception 'invalid_currency';
  end if;

  insert into public.billing_settings (singleton, monthly_amount_minor, currency)
  values (true, requested_amount, requested_currency)
  on conflict (singleton) do update
  set
    monthly_amount_minor = excluded.monthly_amount_minor,
    currency = excluded.currency,
    updated_at = now();

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'billing_settings.save',
    'billing_settings',
    'monthly',
    left(format('Saved the monthly price at %s %s minor units.', requested_amount, requested_currency), 500)
  );
end;
$$;

revoke all on function public.save_billing_settings(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.save_billing_settings(integer, text) to authenticated;

create or replace function public.commit_subscription_charge(
  event_id text,
  target_organization_id uuid,
  next_interval text,
  next_period_end timestamptz,
  charged_amount_minor integer,
  charged_currency text,
  charged_at timestamptz,
  customer_code text,
  subscription_code text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_count integer;
  stored_customer text := nullif(btrim(coalesce(customer_code, '')), '');
  stored_subscription text := nullif(btrim(coalesce(subscription_code, '')), '');
  stored_currency text := upper(btrim(coalesce(charged_currency, '')));
begin
  if event_id is null or char_length(btrim(event_id)) < 1 or char_length(event_id) > 200 then
    raise exception 'invalid_event';
  end if;

  if target_organization_id is null or next_period_end is null or charged_at is null then
    raise exception 'invalid_event';
  end if;

  if next_interval is distinct from 'monthly' and next_interval is distinct from 'annual' then
    raise exception 'invalid_interval';
  end if;

  if charged_amount_minor is null or charged_amount_minor <= 0 or charged_amount_minor > 999999999 then
    raise exception 'invalid_amount';
  end if;

  if stored_currency !~ '^[A-Z]{3}$' then
    raise exception 'invalid_currency';
  end if;

  if not exists (
    select 1
    from public.organizations
    where organizations.id = target_organization_id
  ) then
    raise exception 'no_organization';
  end if;

  insert into public.billing_events (
    paystack_event_id,
    organization_id,
    amount_minor,
    currency,
    applied_at
  )
  values (
    event_id,
    target_organization_id,
    charged_amount_minor,
    stored_currency,
    charged_at
  )
  on conflict (paystack_event_id) do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    return false;
  end if;

  insert into public.organization_subscriptions (
    organization_id,
    interval,
    status,
    current_period_end,
    paystack_customer_code,
    paystack_subscription_code
  )
  values (
    target_organization_id,
    next_interval,
    'active',
    next_period_end,
    stored_customer,
    stored_subscription
  )
  on conflict (organization_id) do update
  set
    interval = excluded.interval,
    status = 'active',
    current_period_end = excluded.current_period_end,
    paystack_customer_code = coalesce(excluded.paystack_customer_code, organization_subscriptions.paystack_customer_code),
    paystack_subscription_code = coalesce(excluded.paystack_subscription_code, organization_subscriptions.paystack_subscription_code),
    updated_at = now();

  return true;
end;
$$;

revoke all on function public.commit_subscription_charge(text, uuid, text, timestamptz, integer, text, timestamptz, text, text) from public, anon, authenticated, service_role;
grant execute on function public.commit_subscription_charge(text, uuid, text, timestamptz, integer, text, timestamptz, text, text) to service_role;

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
  running_jobs integer;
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

  select count(*) into running_jobs
  from public.jobs
  where jobs.organization_id = ledger_hold.organization_id
    and jobs.status in ('queued', 'running')
    and jobs.id is distinct from ledger_hold.job_id;

  if running_jobs >= cap then
    raise exception 'concurrency_cap';
  end if;

  return null;
end;
$$;

revoke all on function public.ledger_hold(uuid, uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.ledger_hold(uuid, uuid, numeric, text) to authenticated;

create or replace function public.ledger_void(job_id uuid)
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
  debit_org uuid;
  debit_kind text;
  debit_credits numeric(12, 4);
  existing_void_id uuid;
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

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  select jobs.organization_id into job_org
  from public.jobs
  where jobs.id = ledger_void.job_id
  for update;

  if job_org is null or job_org is distinct from caller_org then
    raise exception 'job_not_found';
  end if;

  perform 1
  from public.ledger_entries
  where ledger_entries.job_id = ledger_void.job_id
  for update;

  select ledger_entries.organization_id, ledger_entries.balance_kind, ledger_entries.credits
    into debit_org, debit_kind, debit_credits
  from public.ledger_entries
  where ledger_entries.job_id = ledger_void.job_id
    and ledger_entries.kind = 'debit'
  order by ledger_entries.created_at
  limit 1;

  if debit_org is null or debit_kind is null or debit_credits is null then
    return null;
  end if;

  select ledger_entries.id into existing_void_id
  from public.ledger_entries
  where ledger_entries.job_id = ledger_void.job_id
    and ledger_entries.kind = 'void'
  order by ledger_entries.created_at
  limit 1;

  if existing_void_id is not null then
    return existing_void_id;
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
    debit_org,
    'void',
    debit_kind,
    debit_credits,
    ledger_void.job_id,
    null,
    true
  )
  returning id into created_entry_id;

  return created_entry_id;
end;
$$;

revoke all on function public.ledger_void(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ledger_void(uuid) to authenticated;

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
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  image_endpoint text;
  image_amount numeric(12, 6);
  image_price numeric(12, 4);
  draft_count integer;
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
    select count(*) into draft_count
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if draft_count <> 1 then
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

  routed_id := null;
  select task_routes.model_id into routed_id
  from public.task_routes
  where task_routes.stage = 'still'
    and task_routes.tier = 'draft';

  if routed_id is not null then
    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into image_endpoint, image_amount, image_price
    from public.model_catalog
    where model_catalog.id = routed_id
      and model_catalog.modality = 'image'
      and model_catalog.retired_at is null;
  else
    select count(*) into draft_count
    from public.model_catalog
    where model_catalog.modality = 'image'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if draft_count <> 1 then
      raise exception 'below_cost';
    end if;

    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into image_endpoint, image_amount, image_price
    from public.model_catalog
    where model_catalog.modality = 'image'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;
  end if;

  if image_endpoint is null
     or image_price is null
     or image_price <= 0
     or (image_amount is not null and image_price <= image_amount) then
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
    asset_id,
    visual_style_id,
    style_part
  )
  values (
    caller_org,
    null,
    null,
    'style',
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
    null,
    target_id,
    'text'
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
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
  provider_cost text;
  is_paused boolean;
  active_monthly integer;
  active_annual integer;
  fees_collected text;
  fees_currency text;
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

  select coalesce(sum(jobs.amount_usd), 0)::text into provider_cost
  from public.jobs
  where jobs.created_at >= read_operations_home.period_start
    and jobs.created_at < read_operations_home.period_end;

  select count(*)::integer into active_monthly
  from public.organization_subscriptions
  where organization_subscriptions.status = 'active'
    and organization_subscriptions.interval = 'monthly';

  select count(*)::integer into active_annual
  from public.organization_subscriptions
  where organization_subscriptions.status = 'active'
    and organization_subscriptions.interval = 'annual';

  select coalesce(sum(billing_events.amount_minor), 0)::text into fees_collected
  from public.billing_events
  where billing_events.applied_at >= read_operations_home.period_start
    and billing_events.applied_at < read_operations_home.period_end;

  select billing_settings.currency into fees_currency
  from public.billing_settings
  where billing_settings.singleton = true;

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
    'providerCost', provider_cost,
    'activeMonthlySubscriptions', active_monthly,
    'activeAnnualSubscriptions', active_annual,
    'feesCollectedMinor', fees_collected,
    'feesCurrency', fees_currency,
    'liveGenerationPaused', is_paused
  );
end;
$$;

revoke all on function public.read_operations_home(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.read_operations_home(timestamptz, timestamptz) to authenticated;
