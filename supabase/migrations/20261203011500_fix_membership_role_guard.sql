drop function if exists public.set_membership_role(uuid, uuid, text);

create or replace function public.set_membership_role(
  target_user_id uuid,
  target_organization_id uuid,
  next_role text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_user uuid := set_membership_role.target_user_id;
  requested_org uuid := set_membership_role.target_organization_id;
  requested_role text := set_membership_role.next_role;
  membership_count integer;
  current_org uuid;
  held_role text;
  other_owners integer;
  changed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_user is null or requested_org is null then
    raise exception 'missing_target';
  end if;

  if requested_role is distinct from 'owner' and requested_role is distinct from 'member' then
    raise exception 'invalid_role';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requested_org::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(requested_user::text, 0));

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = requested_user;

  if membership_count = 0 then
    raise exception 'not_a_member';
  end if;

  if membership_count > 1 then
    raise exception 'already_in_organization';
  end if;

  select held.organization_id, held.role
    into current_org, held_role
  from public.memberships as held
  where held.user_id = requested_user
  for update;

  if current_org is distinct from requested_org then
    raise exception 'already_in_organization';
  end if;

  if held_role = requested_role then
    raise exception 'role_unchanged';
  end if;

  select count(*) into other_owners
  from public.memberships as org_members
  where org_members.organization_id = requested_org
    and org_members.role = 'owner'
    and org_members.user_id <> requested_user;

  if requested_role = 'member' and held_role = 'owner' and other_owners < 1 then
    raise exception 'organization_needs_owner';
  end if;

  update public.memberships as target_membership
  set role = requested_role
  where target_membership.organization_id = requested_org
    and target_membership.user_id = requested_user;

  get diagnostics changed = row_count;

  if changed <> 1 then
    raise exception 'not_a_member';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'membership.role',
    'membership',
    requested_user::text,
    case
      when requested_role = 'owner' then 'Changed membership to owner'
      else 'Changed membership to member'
    end
  );
end;
$$;

revoke all on function public.set_membership_role(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_membership_role(uuid, uuid, text) to authenticated;

