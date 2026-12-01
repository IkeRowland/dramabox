create table model_catalog (
  id text primary key,
  modality text not null check (modality in ('chat', 'image', 'video', 'voice', 'lipsync')),
  tier text not null check (tier in ('draft', 'final')),
  endpoint text not null,
  latest_amount_usd numeric(12, 6),
  credit_price numeric(12, 4),
  live_enabled boolean not null default false,
  input_template jsonb not null
);

alter table model_catalog enable row level security;

revoke all on table model_catalog from public, anon, authenticated;
grant select on table model_catalog to authenticated;

create policy model_catalog_select_authenticated
on model_catalog
for select
to authenticated
using ((select auth.uid()) is not null);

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
  chat_count integer;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.raw_text
    into target_id, target_org, locked_at, stored_raw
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

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'rewrite'
      and jobs.status = 'succeeded'
  ) then
    raise exception 'rewrite_finished';
  end if;

  select count(*) into chat_count
  from public.model_catalog
  where model_catalog.modality = 'chat'
    and model_catalog.tier = 'draft';

  if chat_count <> 1 then
    raise exception 'below_cost';
  end if;

  select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
    into catalog_endpoint, catalog_amount, catalog_price
  from public.model_catalog
  where model_catalog.modality = 'chat'
    and model_catalog.tier = 'draft';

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
    failure_reason
  )
  values (
    caller_org,
    target_id,
    null,
    'rewrite',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_rewrite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_rewrite(uuid) to authenticated;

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
    raise exception 'debit_not_found';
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

create or replace function public.apply_rewrite_result(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  output_path text,
  void_debit boolean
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
  target_charge numeric(12, 4);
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

  select jobs.id, jobs.organization_id, jobs.stage, jobs.status, jobs.credit_charge
    into target_job_id, target_org, target_stage, target_status, target_charge
  from public.jobs
  where jobs.id = apply_rewrite_result.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'rewrite'
     or target_status not in ('queued', 'running', 'recoverable') then
    raise exception 'job_not_found';
  end if;

  if apply_rewrite_result.status = 'succeeded' then
    if apply_rewrite_result.provider_billed is distinct from true
       or apply_rewrite_result.amount_usd is null
       or target_charge <= apply_rewrite_result.amount_usd then
      raise exception 'below_cost';
    end if;
  end if;

  update public.jobs
  set
    status = apply_rewrite_result.status,
    amount_usd = apply_rewrite_result.amount_usd,
    provider_billed = apply_rewrite_result.provider_billed,
    failure_code = apply_rewrite_result.failure_code,
    failure_reason = apply_rewrite_result.failure_reason,
    output_path = apply_rewrite_result.output_path,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_rewrite_result.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;

revoke all on function public.apply_rewrite_result(uuid, text, numeric, boolean, text, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.apply_rewrite_result(uuid, text, numeric, boolean, text, text, text, boolean) to authenticated;
