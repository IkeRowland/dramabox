create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.caller_organization_ids()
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

revoke all on function private.caller_organization_ids() from public, anon, authenticated, service_role;
grant execute on function private.caller_organization_ids() to authenticated;

drop policy organizations_select_authenticated on public.organizations;
drop policy memberships_select_authenticated on public.memberships;

create policy organizations_select_authenticated
on public.organizations
for select
to authenticated
using (id in (select private.caller_organization_ids()));

create policy memberships_select_authenticated
on public.memberships
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

drop function public.caller_organization_ids();

create index memberships_user_id_idx on public.memberships (user_id);
