-- Catalog writer and task routes. Members keep select on model_catalog.
-- Writes are security definer functions that require a platform admin.

alter table public.model_catalog
  add column provider_id text,
  add column display_name text,
  add column retired_at timestamptz;

alter table public.model_catalog
  add constraint model_catalog_provider_id_fkey
  foreign key (provider_id) references public.providers (id);

alter table public.model_catalog
  add constraint model_catalog_display_name_length
  check (display_name is null or char_length(btrim(display_name)) between 1 and 80);

create index model_catalog_provider_id_idx on public.model_catalog (provider_id);

create table public.task_routes (
  stage text not null check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion', 'video', 'voice', 'lipsync'
  )),
  tier text not null check (tier in ('draft', 'final')),
  model_id text not null,
  primary key (stage, tier),
  constraint task_routes_model_id_fkey
    foreign key (model_id) references public.model_catalog (id)
);

create index task_routes_model_id_idx on public.task_routes (model_id);

alter table public.task_routes enable row level security;

revoke all on table public.task_routes from public, anon, authenticated;
grant select on table public.task_routes to authenticated;

create policy task_routes_select_authenticated
on public.task_routes
for select
to authenticated
using ((select auth.uid()) is not null);

alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check
  check (action in (
    'platform_admin.grant',
    'platform_admin.revoke',
    'provider_credential.replace',
    'provider_credential.remove',
    'model_catalog.save',
    'model_catalog.retire',
    'task_route.save'
  ));

alter table public.audit_events drop constraint audit_events_target_type_check;
alter table public.audit_events add constraint audit_events_target_type_check
  check (target_type in ('user', 'provider', 'model', 'task_route'));

create or replace function public.list_model_providers()
returns table (id text, name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  return query
  select providers.id, providers.name
  from public.providers
  order by providers.name;
end;
$$;

create or replace function public.save_model_catalog(
  model_id text,
  provider_id text,
  display_name text,
  modality text,
  tier text,
  endpoint text,
  latest_amount_usd numeric,
  credit_price numeric,
  live_enabled boolean,
  input_template jsonb
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id text := nullif(btrim(coalesce(save_model_catalog.model_id, '')), '');
  requested_provider text := nullif(btrim(coalesce(save_model_catalog.provider_id, '')), '');
  requested_name text := btrim(coalesce(save_model_catalog.display_name, ''));
  requested_modality text := btrim(coalesce(save_model_catalog.modality, ''));
  requested_tier text := btrim(coalesce(save_model_catalog.tier, ''));
  requested_endpoint text := btrim(coalesce(save_model_catalog.endpoint, ''));
  requested_amount numeric(12, 6);
  requested_price numeric(12, 4);
  requested_live boolean := coalesce(save_model_catalog.live_enabled, false);
  requested_template jsonb := save_model_catalog.input_template;
  updated integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_provider is null or not exists (
    select 1 from public.providers where providers.id = requested_provider
  ) then
    raise exception 'unknown_provider';
  end if;

  if requested_name is null or char_length(requested_name) < 1 or char_length(requested_name) > 80 then
    raise exception 'invalid_display_name';
  end if;

  if requested_modality not in ('chat', 'image', 'video', 'voice', 'lipsync') then
    raise exception 'invalid_modality';
  end if;

  if requested_tier not in ('draft', 'final') then
    raise exception 'invalid_tier';
  end if;

  if requested_endpoint is null
     or char_length(requested_endpoint) < 1
     or char_length(requested_endpoint) > 300
     or requested_endpoint ~ '[[:space:]]' then
    raise exception 'invalid_endpoint';
  end if;

  if save_model_catalog.latest_amount_usd is not null and (
    save_model_catalog.latest_amount_usd < 0
    or save_model_catalog.latest_amount_usd > 999999
  ) then
    raise exception 'invalid_cost';
  end if;

  if save_model_catalog.credit_price is not null and (
    save_model_catalog.credit_price < 0
    or save_model_catalog.credit_price > 99999999
  ) then
    raise exception 'invalid_price';
  end if;

  if save_model_catalog.latest_amount_usd is null then
    requested_amount := null;
  else
    requested_amount := round(save_model_catalog.latest_amount_usd, 6);
  end if;

  if save_model_catalog.credit_price is null then
    requested_price := null;
  else
    requested_price := round(save_model_catalog.credit_price, 4);
  end if;

  if requested_live and (
    requested_price is null
    or (requested_amount is not null and requested_price <= requested_amount)
  ) then
    raise exception 'price_not_above_cost';
  end if;

  if requested_template is null or jsonb_typeof(requested_template) is distinct from 'object' then
    raise exception 'invalid_template';
  end if;

  if octet_length(requested_template::text) > 20000 then
    raise exception 'invalid_template';
  end if;

  if requested_id is not null then
    if not exists (
      select 1 from public.model_catalog where model_catalog.id = requested_id
    ) then
      raise exception 'model_not_found';
    end if;

    if exists (
      select 1
      from public.model_catalog
      where model_catalog.id = requested_id
        and model_catalog.retired_at is not null
    ) then
      raise exception 'model_retired';
    end if;

    if exists (
      select 1
      from public.task_routes
      where task_routes.model_id = requested_id
        and (
          case task_routes.stage
            when 'rewrite' then 'chat'
            when 'extract' then 'image'
            when 'sheet' then 'image'
            when 'still' then 'image'
            when 'motion' then 'video'
            when 'video' then 'video'
            when 'voice' then 'voice'
            when 'lipsync' then 'lipsync'
            else null
          end
        ) is distinct from requested_modality
    ) then
      raise exception 'modality_mismatch';
    end if;

    update public.model_catalog
    set
      provider_id = requested_provider,
      display_name = requested_name,
      modality = requested_modality,
      tier = requested_tier,
      endpoint = requested_endpoint,
      latest_amount_usd = requested_amount,
      credit_price = requested_price,
      live_enabled = requested_live,
      input_template = requested_template
    where model_catalog.id = requested_id
      and model_catalog.retired_at is null;

    get diagnostics updated = row_count;

    if updated <> 1 then
      raise exception 'model_not_found';
    end if;
  else
    requested_id := gen_random_uuid()::text;

    insert into public.model_catalog (
      id,
      provider_id,
      display_name,
      modality,
      tier,
      endpoint,
      latest_amount_usd,
      credit_price,
      live_enabled,
      retired_at,
      input_template
    )
    values (
      requested_id,
      requested_provider,
      requested_name,
      requested_modality,
      requested_tier,
      requested_endpoint,
      requested_amount,
      requested_price,
      requested_live,
      null,
      requested_template
    );
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'model_catalog.save',
    'model',
    requested_id,
    'Saved a catalog row'
  );

  return requested_id;
end;
$$;

create or replace function public.retire_model_catalog(model_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id text := nullif(btrim(coalesce(retire_model_catalog.model_id, '')), '');
  existing_retired timestamptz;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'model_not_found';
  end if;

  select model_catalog.retired_at into existing_retired
  from public.model_catalog
  where model_catalog.id = requested_id
  for update;

  if not found then
    raise exception 'model_not_found';
  end if;

  if existing_retired is not null then
    raise exception 'model_retired';
  end if;

  update public.model_catalog
  set retired_at = now()
  where model_catalog.id = requested_id;

  delete from public.task_routes
  where task_routes.model_id = requested_id;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'model_catalog.retire',
    'model',
    requested_id,
    'Retired a catalog row'
  );
end;
$$;

create or replace function public.save_task_route(
  stage text,
  tier text,
  model_id text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_stage text := btrim(coalesce(save_task_route.stage, ''));
  requested_tier text := btrim(coalesce(save_task_route.tier, ''));
  requested_model text := nullif(btrim(coalesce(save_task_route.model_id, '')), '');
  expected_modality text;
  stored_modality text;
  stored_live boolean;
  stored_retired timestamptz;
  stored_name text;
  removed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  expected_modality := case requested_stage
    when 'rewrite' then 'chat'
    when 'extract' then 'image'
    when 'sheet' then 'image'
    when 'still' then 'image'
    when 'motion' then 'video'
    when 'video' then 'video'
    when 'voice' then 'voice'
    when 'lipsync' then 'lipsync'
    else null
  end;

  if expected_modality is null or requested_tier not in ('draft', 'final') then
    raise exception 'invalid_route';
  end if;

  if requested_model is null then
    delete from public.task_routes
    where task_routes.stage = requested_stage
      and task_routes.tier = requested_tier;

    get diagnostics removed = row_count;

    if removed = 0 then
      return;
    end if;

    insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
    values (
      caller_id,
      'task_route.save',
      'task_route',
      requested_stage || ':' || requested_tier,
      'Cleared a task route'
    );
    return;
  end if;

  select
    model_catalog.modality,
    model_catalog.live_enabled,
    model_catalog.retired_at,
    model_catalog.display_name
  into stored_modality, stored_live, stored_retired, stored_name
  from public.model_catalog
  where model_catalog.id = requested_model;

  if stored_modality is null then
    raise exception 'model_not_found';
  end if;

  if stored_retired is not null then
    raise exception 'model_retired';
  end if;

  if stored_live is distinct from true then
    raise exception 'model_not_live';
  end if;

  if stored_name is null or btrim(stored_name) = '' then
    raise exception 'model_not_routable';
  end if;

  if stored_modality is distinct from expected_modality then
    raise exception 'modality_mismatch';
  end if;

  insert into public.task_routes (stage, tier, model_id)
  values (requested_stage, requested_tier, requested_model)
  on conflict (stage, tier) do update
  set model_id = excluded.model_id;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'task_route.save',
    'task_route',
    requested_stage || ':' || requested_tier,
    'Saved a task route'
  );
end;
$$;

revoke all on function public.list_model_providers() from public, anon, authenticated, service_role;
revoke all on function public.save_model_catalog(text, text, text, text, text, text, numeric, numeric, boolean, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.retire_model_catalog(text) from public, anon, authenticated, service_role;
revoke all on function public.save_task_route(text, text, text) from public, anon, authenticated, service_role;

grant execute on function public.list_model_providers() to authenticated;
grant execute on function public.save_model_catalog(text, text, text, text, text, text, numeric, numeric, boolean, jsonb) to authenticated;
grant execute on function public.retire_model_catalog(text) to authenticated;
grant execute on function public.save_task_route(text, text, text) to authenticated;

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
