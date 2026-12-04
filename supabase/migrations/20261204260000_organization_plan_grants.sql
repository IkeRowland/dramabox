create table public.organization_plan_grants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  plan_interval text not null check (plan_interval in ('monthly', 'annual')),
  term text not null,
  quantity integer,
  ends_at timestamptz,
  withdrawn_at timestamptz,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  granted_by uuid not null,
  created_at timestamptz not null default now(),
  constraint organization_plan_grants_term_check check (
    (term = 'unlimited' and quantity is null and ends_at is null)
    or (term = 'months' and quantity between 1 and 120 and ends_at is not null)
    or (term = 'years' and quantity between 1 and 50 and ends_at is not null)
  )
);

create index organization_plan_grants_open_idx
  on public.organization_plan_grants (organization_id)
  where withdrawn_at is null;

alter table public.organization_plan_grants enable row level security;

revoke all on table public.organization_plan_grants from public, anon, authenticated;

grant select (
  id,
  organization_id,
  plan_interval,
  term,
  quantity,
  ends_at,
  withdrawn_at,
  reason,
  created_at
) on table public.organization_plan_grants to authenticated;

create policy organization_plan_grants_select_member
on public.organization_plan_grants
for select
to authenticated
using (
  organization_id in (select private.caller_organization_ids())
  or public.is_platform_admin()
);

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
    'billing_settings.save',
    'organization_grok_key.replace',
    'organization_grok_key.remove',
    'plan_grant.grant',
    'plan_grant.withdraw'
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
    'billing_settings',
    'plan_grant'
  ));

create function public.grant_organization_plan(
  target_organization_id uuid,
  plan_interval text,
  term text,
  quantity integer,
  reason text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_interval text := btrim(coalesce(plan_interval, ''));
  requested_term text := btrim(coalesce(term, ''));
  requested_reason text := btrim(coalesce(reason, ''));
  grant_id uuid;
  grant_end timestamptz;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if not exists (
    select 1 from public.organizations where organizations.id = target_organization_id
  ) then
    raise exception 'no_organization';
  end if;

  if requested_interval not in ('monthly', 'annual') then
    raise exception 'invalid_interval';
  end if;

  if requested_term not in ('months', 'years', 'unlimited') then
    raise exception 'invalid_term';
  end if;

  if char_length(requested_reason) < 1 or char_length(requested_reason) > 500 then
    raise exception 'blank_reason';
  end if;

  if requested_term = 'unlimited' then
    grant_end := null;
    quantity := null;
  elsif requested_term = 'months' then
    if quantity is null or quantity < 1 or quantity > 120 then
      raise exception 'invalid_quantity';
    end if;
    grant_end := now() + make_interval(months => quantity);
  else
    if quantity is null or quantity < 1 or quantity > 50 then
      raise exception 'invalid_quantity';
    end if;
    grant_end := now() + make_interval(years => quantity);
  end if;

  insert into public.organization_plan_grants (
    organization_id,
    plan_interval,
    term,
    quantity,
    ends_at,
    reason,
    granted_by
  )
  values (
    target_organization_id,
    requested_interval,
    requested_term,
    quantity,
    grant_end,
    requested_reason,
    caller_id
  )
  returning id into grant_id;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'plan_grant.grant',
    'plan_grant',
    grant_id::text,
    left(format(
      'Granted a %s plan for %s.',
      requested_interval,
      case
        when requested_term = 'unlimited' then 'unlimited'
        when requested_term = 'years' then quantity::text || ' years'
        else quantity::text || ' months'
      end
    ), 500)
  );

  return grant_id;
end;
$$;

create function public.withdraw_organization_plan(grant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  updated_count integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  update public.organization_plan_grants
  set withdrawn_at = now()
  where organization_plan_grants.id = grant_id
    and organization_plan_grants.withdrawn_at is null;

  get diagnostics updated_count = row_count;
  if updated_count = 1 then
    insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
    values (
      caller_id,
      'plan_grant.withdraw',
      'plan_grant',
      grant_id::text,
      'Withdrew the plan grant.'
    );
    return;
  end if;

  if exists (
    select 1 from public.organization_plan_grants where organization_plan_grants.id = grant_id
  ) then
    raise exception 'already_withdrawn';
  end if;

  raise exception 'grant_not_found';
end;
$$;

create function public.list_organization_plan_grants(target_organization_id uuid)
returns jsonb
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

  if not exists (
    select 1 from public.organizations where organizations.id = target_organization_id
  ) then
    raise exception 'no_organization';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', organization_plan_grants.id,
        'planInterval', organization_plan_grants.plan_interval,
        'term', organization_plan_grants.term,
        'quantity', organization_plan_grants.quantity,
        'endsAt', organization_plan_grants.ends_at,
        'withdrawnAt', organization_plan_grants.withdrawn_at,
        'reason', organization_plan_grants.reason,
        'createdAt', organization_plan_grants.created_at,
        'open', (
          organization_plan_grants.withdrawn_at is null
          and (
            organization_plan_grants.ends_at is null
            or organization_plan_grants.ends_at > now()
          )
        )
      )
      order by organization_plan_grants.created_at desc
    )
    from public.organization_plan_grants
    where organization_plan_grants.organization_id = target_organization_id
  ), '[]'::jsonb);
end;
$$;

create function public.read_open_plan_grant(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin()
     and target_organization_id not in (select private.caller_organization_ids()) then
    raise exception 'forbidden';
  end if;

  return (
    select jsonb_build_object(
      'id', organization_plan_grants.id,
      'planInterval', organization_plan_grants.plan_interval,
      'term', organization_plan_grants.term,
      'quantity', organization_plan_grants.quantity,
      'endsAt', organization_plan_grants.ends_at,
      'reason', organization_plan_grants.reason
    )
    from public.organization_plan_grants
    where organization_plan_grants.organization_id = target_organization_id
      and organization_plan_grants.withdrawn_at is null
      and (
        organization_plan_grants.ends_at is null
        or organization_plan_grants.ends_at > now()
      )
    order by (organization_plan_grants.ends_at is null) desc, organization_plan_grants.ends_at desc
    limit 1
  );
end;
$$;

revoke all on function public.grant_organization_plan(uuid, text, text, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.withdraw_organization_plan(uuid) from public, anon, authenticated, service_role;
revoke all on function public.list_organization_plan_grants(uuid) from public, anon, authenticated, service_role;
revoke all on function public.read_open_plan_grant(uuid) from public, anon, authenticated, service_role;

grant execute on function public.grant_organization_plan(uuid, text, text, integer, text) to authenticated;
grant execute on function public.withdraw_organization_plan(uuid) to authenticated;
grant execute on function public.list_organization_plan_grants(uuid) to authenticated;
grant execute on function public.read_open_plan_grant(uuid) to authenticated;
