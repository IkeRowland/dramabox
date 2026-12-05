-- The prepaid balance is read with a management key. The generation key stays in secret_ciphertext.

alter table public.organization_grok_keys
  add column management_ciphertext text,
  add column management_suffix text;

alter table public.organization_grok_keys
  add constraint organization_grok_keys_management_pair check (
    (
      management_ciphertext is null
      and management_suffix is null
    )
    or (
      management_ciphertext is not null
      and char_length(management_ciphertext) between 1 and 8000
      and management_suffix is not null
      and char_length(management_suffix) = 4
      and management_suffix !~ '[[:space:]]'
    )
  );

grant select (management_suffix) on table public.organization_grok_keys to authenticated;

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
    'plan_grant.withdraw',
    'organization_grok_management_key.replace'
  ));

create or replace function public.replace_organization_grok_management_key(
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
  stored_secret text := replace_organization_grok_management_key.secret_ciphertext;
  stored_suffix text := replace_organization_grok_management_key.secret_suffix;
  updated integer;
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

  update public.organization_grok_keys
  set management_ciphertext = stored_secret,
      management_suffix = stored_suffix,
      updated_at = now(),
      updated_by = caller_id
  where organization_grok_keys.organization_id = caller_org;

  get diagnostics updated = row_count;

  if updated <> 1 then
    raise exception 'missing_key';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization_grok_management_key.replace',
    'organization',
    caller_org::text,
    'Saved the organization Grok management key'
  );
end;
$$;

revoke all on function public.replace_organization_grok_management_key(text, text) from public, anon, authenticated, service_role;
grant execute on function public.replace_organization_grok_management_key(text, text) to authenticated;
