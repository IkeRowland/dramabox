-- One xAI key per organization. The browser can read the suffix and the time.
-- secret_ciphertext is not granted to authenticated. Writes check the owner.

create table public.organization_grok_keys (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  secret_ciphertext text not null check (char_length(secret_ciphertext) between 1 and 8000),
  secret_suffix text not null check (char_length(secret_suffix) = 4 and secret_suffix !~ '[[:space:]]'),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id)
);

create index organization_grok_keys_updated_by_idx
  on public.organization_grok_keys (updated_by);

alter table public.organization_grok_keys enable row level security;

revoke all on table public.organization_grok_keys from public, anon, authenticated;

grant select (
  organization_id,
  secret_suffix,
  updated_at
) on table public.organization_grok_keys to authenticated;

grant select, insert, update, delete on table public.organization_grok_keys to service_role;

create policy organization_grok_keys_select_member
on public.organization_grok_keys
for select
to authenticated
using (
  organization_id in (select private.caller_organization_ids())
  or (select public.is_platform_admin())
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
    'organization_grok_key.remove'
  ));

create or replace function public.replace_organization_grok_key(
  secret_ciphertext text,
  secret_suffix text
) returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  stored_secret text := replace_organization_grok_key.secret_ciphertext;
  stored_suffix text := replace_organization_grok_key.secret_suffix;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'not_owner';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' or caller_org is null then
    raise exception 'not_owner';
  end if;

  if stored_secret is null
    or char_length(stored_secret) < 1
    or char_length(stored_secret) > 8000 then
    raise exception 'invalid_secret';
  end if;

  if stored_suffix is null
    or char_length(stored_suffix) <> 4
    or stored_suffix ~ '[[:space:]]' then
    raise exception 'invalid_suffix';
  end if;

  insert into public.organization_grok_keys (
    organization_id,
    secret_ciphertext,
    secret_suffix,
    updated_at,
    updated_by
  ) values (
    caller_org,
    stored_secret,
    stored_suffix,
    now(),
    caller_id
  )
  on conflict (organization_id) do update
  set secret_ciphertext = excluded.secret_ciphertext,
      secret_suffix = excluded.secret_suffix,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization_grok_key.replace',
    'organization',
    caller_org::text,
    'Replaced the organization Grok key'
  );
end;
$$;

create or replace function public.remove_organization_grok_key()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  removed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'not_owner';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' or caller_org is null then
    raise exception 'not_owner';
  end if;

  delete from public.organization_grok_keys
  where organization_grok_keys.organization_id = caller_org;

  get diagnostics removed = row_count;

  if removed <> 1 then
    raise exception 'missing_key';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization_grok_key.remove',
    'organization',
    caller_org::text,
    'Removed the organization Grok key'
  );
end;
$$;

revoke all on function public.replace_organization_grok_key(text, text) from public, anon, authenticated, service_role;
revoke all on function public.remove_organization_grok_key() from public, anon, authenticated, service_role;

grant execute on function public.replace_organization_grok_key(text, text) to authenticated;
grant execute on function public.remove_organization_grok_key() to authenticated;
