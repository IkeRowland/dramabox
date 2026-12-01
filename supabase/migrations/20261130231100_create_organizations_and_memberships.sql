create extension if not exists pgcrypto;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  concurrency_cap integer not null default 2 check (concurrency_cap > 0),
  created_at timestamptz not null default now()
);

create table memberships (
  organization_id uuid not null references organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('owner', 'member')),
  primary key (organization_id, user_id)
);

alter table organizations enable row level security;
alter table memberships enable row level security;

revoke all on table organizations from public, anon, authenticated;
revoke all on table memberships from public, anon, authenticated;
grant select on table organizations to authenticated;
grant select on table memberships to authenticated;

-- One security definer read of memberships, so the select policies do not re-enter themselves.
create or replace function public.caller_organization_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select memberships.organization_id
  from public.memberships
  where memberships.user_id = auth.uid();
$$;

create policy organizations_select_authenticated
on organizations
for select
to authenticated
using (id in (select public.caller_organization_ids()));

create policy memberships_select_authenticated
on memberships
for select
to authenticated
using (organization_id in (select public.caller_organization_ids()));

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

  return created_id;
end;
$$;

create or replace function public.invite_member(member_email text)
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
  target_id uuid;
  target_memberships integer;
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

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select users.id into target_id
  from auth.users as users
  where lower(users.email) = lower(btrim(member_email));

  if target_id is null then
    raise exception 'no_account';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(target_id::text, 0));

  select count(*) into target_memberships
  from public.memberships
  where memberships.user_id = target_id;

  if target_memberships > 0 then
    raise exception 'already_in_organization';
  end if;

  insert into public.memberships (organization_id, user_id, role)
  values (caller_org, target_id, 'member');
end;
$$;

create or replace function public.remove_member(member_user_id uuid)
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
  deleted_count integer;
begin
  if caller_id is null or member_user_id is null then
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

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(member_user_id::text, 0));

  if exists (
    select 1
    from public.memberships
    where memberships.organization_id = caller_org
      and memberships.user_id = member_user_id
      and memberships.role = 'owner'
  ) then
    raise exception 'target_is_owner';
  end if;

  delete from public.memberships
  where memberships.organization_id = caller_org
    and memberships.user_id = member_user_id
    and memberships.role = 'member';

  get diagnostics deleted_count = row_count;

  if deleted_count <> 1 then
    raise exception 'member_not_found';
  end if;
end;
$$;

create or replace function public.list_members()
returns table (
  user_id uuid,
  role text,
  email text
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  membership_count integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'not_authenticated';
  end if;

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  return query
  select memberships.user_id, memberships.role, users.email::text
  from public.memberships
  join auth.users as users on users.id = memberships.user_id
  where memberships.organization_id = caller_org;
end;
$$;

revoke all on function public.caller_organization_ids() from public, anon, authenticated, service_role;
revoke all on function public.create_organization(text) from public, anon, authenticated, service_role;
revoke all on function public.invite_member(text) from public, anon, authenticated, service_role;
revoke all on function public.remove_member(uuid) from public, anon, authenticated, service_role;
revoke all on function public.list_members() from public, anon, authenticated, service_role;

grant execute on function public.caller_organization_ids() to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.invite_member(text) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.list_members() to authenticated;
