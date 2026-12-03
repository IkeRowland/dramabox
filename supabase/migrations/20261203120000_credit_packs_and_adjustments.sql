-- Credit packs and operator adjustments.
-- A pack is the price Epic 8 sells. Retiring sets active false and does not delete the row.
-- An adjustment inserts one grant or one void. It does not insert a purchase.
-- The function does not accept a Paystack event. paystack_reference stays null.
-- There is no balance column. The balance remains the ledger sum.

create table public.credit_packs (
  id text primary key,
  paystack_amount_subunit integer not null check (paystack_amount_subunit > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  credits numeric(12, 4) not null check (credits > 0),
  active boolean not null default true,
  retired_at timestamptz,
  constraint credit_packs_active_retired_check check (
    (active = true and retired_at is null)
    or (active = false and retired_at is not null)
  )
);

alter table public.credit_packs enable row level security;

revoke all on table public.credit_packs from public, anon, authenticated;
grant select on table public.credit_packs to authenticated;

create policy credit_packs_select_active
on public.credit_packs
for select
to authenticated
using (active = true and retired_at is null);

alter table public.ledger_entries
  add column operator_reference text,
  add column reason text,
  add column actor_user_id uuid references auth.users (id);

alter table public.ledger_entries
  add constraint ledger_entries_operator_adjustment_check
  check (
    operator_reference is null
    or (
      char_length(btrim(operator_reference)) between 1 and 160
      and operator_reference = btrim(operator_reference)
      and reason is not null
      and char_length(btrim(reason)) between 1 and 500
      and actor_user_id is not null
    )
  );

create unique index ledger_operator_reference_once
  on public.ledger_entries (operator_reference)
  where operator_reference is not null;

create index ledger_entries_actor_user_id_idx
  on public.ledger_entries (actor_user_id)
  where actor_user_id is not null;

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
    'credit.adjust'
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
    'credit_pack'
  ));

create or replace function public.list_active_credit_packs()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', credit_packs.id,
    'paystackAmountSubunit', credit_packs.paystack_amount_subunit,
    'currency', credit_packs.currency,
    'credits', credit_packs.credits::text,
    'active', credit_packs.active
  ) order by credit_packs.currency, credit_packs.id), '[]'::jsonb)
  from public.credit_packs
  where credit_packs.active = true
    and credit_packs.retired_at is null;
$$;

create or replace function public.list_credit_packs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  packs jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', credit_packs.id,
    'paystackAmountSubunit', credit_packs.paystack_amount_subunit,
    'currency', credit_packs.currency,
    'credits', credit_packs.credits::text,
    'active', credit_packs.active,
    'retiredAt', credit_packs.retired_at
  ) order by credit_packs.currency, credit_packs.id), '[]'::jsonb) into packs
  from public.credit_packs;

  return packs;
end;
$$;

create or replace function public.save_credit_pack(
  pack_id text,
  paystack_amount_subunit integer,
  currency text,
  credits numeric,
  active boolean
) returns text
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  caller_id uuid := auth.uid();
  requested_id text := nullif(btrim(coalesce(save_credit_pack.pack_id, '')), '');
  requested_amount integer := save_credit_pack.paystack_amount_subunit;
  requested_currency text := upper(btrim(coalesce(save_credit_pack.currency, '')));
  requested_credits numeric(12, 4);
  requested_active boolean := save_credit_pack.active;
  existing_retired timestamptz;
  stored_retired timestamptz;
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

  if save_credit_pack.credits is null
     or save_credit_pack.credits <= 0
     or save_credit_pack.credits > 99999999 then
    raise exception 'invalid_credits';
  end if;

  requested_credits := round(save_credit_pack.credits, 4);
  if requested_credits <= 0 then
    raise exception 'invalid_credits';
  end if;

  if requested_active is null then
    raise exception 'invalid_active';
  end if;

  if requested_id is null then
    requested_id := gen_random_uuid()::text;
    stored_retired := case when requested_active then null else now() end;

    insert into public.credit_packs (
      id,
      paystack_amount_subunit,
      currency,
      credits,
      active,
      retired_at
    )
    values (
      requested_id,
      requested_amount,
      requested_currency,
      requested_credits,
      requested_active,
      stored_retired
    );
  else
    select credit_packs.retired_at into existing_retired
    from public.credit_packs
    where credit_packs.id = requested_id;

    if not found then
      raise exception 'pack_not_found';
    end if;

    if requested_active then
      stored_retired := null;
    else
      stored_retired := coalesce(existing_retired, now());
    end if;

    update public.credit_packs
    set
      paystack_amount_subunit = requested_amount,
      currency = requested_currency,
      credits = requested_credits,
      active = requested_active,
      retired_at = stored_retired
    where credit_packs.id = requested_id;
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    case when requested_active then 'credit_pack.save' else 'credit_pack.retire' end,
    'credit_pack',
    requested_id,
    left(format(
      'Saved pack %s at %s %s subunits for %s credits. Active is %s.',
      requested_id,
      requested_amount,
      requested_currency,
      requested_credits,
      requested_active
    ), 500)
  );

  return requested_id;
end;
$$;

create or replace function public.retire_credit_pack(pack_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  caller_id uuid := auth.uid();
  requested_id text := nullif(btrim(coalesce(retire_credit_pack.pack_id, '')), '');
  updated integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'pack_not_found';
  end if;

  update public.credit_packs
  set
    active = false,
    retired_at = coalesce(credit_packs.retired_at, now())
  where credit_packs.id = requested_id;

  get diagnostics updated = row_count;
  if updated <> 1 then
    raise exception 'pack_not_found';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'credit_pack.retire',
    'credit_pack',
    requested_id,
    left(format('Retired pack %s. Ledger rows already posted are unchanged.', requested_id), 500)
  );
end;
$$;

create or replace function public.post_credit_adjustment(
  organization_id uuid,
  kind text,
  balance_kind text,
  credits numeric,
  reason text,
  operator_reference text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  caller_id uuid := auth.uid();
  requested_org uuid := post_credit_adjustment.organization_id;
  requested_kind text := btrim(coalesce(post_credit_adjustment.kind, ''));
  requested_balance text := btrim(coalesce(post_credit_adjustment.balance_kind, ''));
  requested_credits numeric(12, 4);
  requested_reason text := btrim(coalesce(post_credit_adjustment.reason, ''));
  requested_ref text := btrim(coalesce(post_credit_adjustment.operator_reference, ''));
  existing_id uuid;
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_kind not in ('grant', 'void') then
    raise exception 'invalid_kind';
  end if;

  if requested_balance not in ('sandbox', 'live') then
    raise exception 'invalid_balance_kind';
  end if;

  if post_credit_adjustment.credits is null
     or post_credit_adjustment.credits <= 0
     or post_credit_adjustment.credits > 99999999 then
    raise exception 'invalid_credits';
  end if;

  requested_credits := round(post_credit_adjustment.credits, 4);
  if requested_credits <= 0 then
    raise exception 'invalid_credits';
  end if;

  if requested_reason = '' or char_length(requested_reason) > 500 then
    raise exception 'blank_reason';
  end if;

  if requested_ref = '' or char_length(requested_ref) > 160 then
    raise exception 'blank_operator_reference';
  end if;

  if requested_org is null or not exists (
    select 1 from public.organizations where organizations.id = requested_org
  ) then
    raise exception 'no_organization';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requested_ref, 0));

  select ledger_entries.id into existing_id
  from public.ledger_entries
  where ledger_entries.operator_reference = requested_ref;

  if existing_id is not null then
    return existing_id;
  end if;

  begin
    insert into public.ledger_entries (
      organization_id,
      kind,
      balance_kind,
      credits,
      job_id,
      paystack_reference,
      posted,
      operator_reference,
      reason,
      actor_user_id
    )
    values (
      requested_org,
      requested_kind,
      requested_balance,
      requested_credits,
      null,
      null,
      true,
      requested_ref,
      requested_reason,
      caller_id
    )
    returning ledger_entries.id into created_id;

    insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
    values (
      caller_id,
      'credit.adjust',
      'organization',
      requested_org::text,
      left(format(
        'Posted %s of %s %s credits. %s',
        requested_kind,
        requested_credits,
        requested_balance,
        requested_reason
      ), 500)
    );

    return created_id;
  exception
    when unique_violation then
      select ledger_entries.id into existing_id
      from public.ledger_entries
      where ledger_entries.operator_reference = requested_ref;

      if existing_id is null then
        raise;
      end if;

      return existing_id;
  end;
end;
$$;

create or replace function public.read_organization_billing(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := read_organization_billing.target_organization_id;
  ledger_rows jsonb;
  job_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null or not exists (
    select 1 from public.organizations where organizations.id = requested_id
  ) then
    raise exception 'no_organization';
  end if;

  select coalesce(jsonb_agg(entry order by created_at desc), '[]'::jsonb) into ledger_rows
  from (
    select
      ledger_entries.created_at,
      jsonb_build_object(
        'id', ledger_entries.id,
        'kind', ledger_entries.kind,
        'balanceKind', ledger_entries.balance_kind,
        'credits', ledger_entries.credits::text,
        'reason', ledger_entries.reason,
        'actorEmail', coalesce(actors.email::text, ''),
        'paystackReference', ledger_entries.paystack_reference,
        'createdAt', ledger_entries.created_at
      ) as entry
    from public.ledger_entries
    left join auth.users as actors on actors.id = ledger_entries.actor_user_id
    where ledger_entries.organization_id = requested_id
    order by ledger_entries.created_at desc
    limit 100
  ) ledger_page;

  select coalesce(jsonb_agg(entry order by created_at desc), '[]'::jsonb) into job_rows
  from (
    select
      jobs.created_at,
      jsonb_build_object(
        'id', jobs.id,
        'stage', jobs.stage,
        'status', jobs.status,
        'balanceKind', jobs.balance_kind,
        'amountUsd', case when jobs.amount_usd is null then null else jobs.amount_usd::text end,
        'creditCharge', jobs.credit_charge::text,
        'createdAt', jobs.created_at
      ) as entry
    from public.jobs
    where jobs.organization_id = requested_id
    order by jobs.created_at desc
    limit 100
  ) job_page;

  return jsonb_build_object(
    'ledger', ledger_rows,
    'jobs', job_rows
  );
end;
$$;

revoke all on function public.list_active_credit_packs() from public, anon, authenticated, service_role;
grant execute on function public.list_active_credit_packs() to authenticated;

revoke all on function public.list_credit_packs() from public, anon, authenticated, service_role;
grant execute on function public.list_credit_packs() to authenticated;

revoke all on function public.save_credit_pack(text, integer, text, numeric, boolean) from public, anon, authenticated, service_role;
grant execute on function public.save_credit_pack(text, integer, text, numeric, boolean) to authenticated;

revoke all on function public.retire_credit_pack(text) from public, anon, authenticated, service_role;
grant execute on function public.retire_credit_pack(text) to authenticated;

revoke all on function public.post_credit_adjustment(uuid, text, text, numeric, text, text) from public, anon, authenticated, service_role;
grant execute on function public.post_credit_adjustment(uuid, text, text, numeric, text, text) to authenticated;

revoke all on function public.read_organization_billing(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_organization_billing(uuid) to authenticated;
