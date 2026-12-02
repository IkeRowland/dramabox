-- Platform-level suspension. This is not a membership role.
-- A suspended user keeps a valid sign-in and loses studio reads.
-- A suspended organization refuses new jobs and checkout. Queued and running jobs stay.

alter table public.organizations
  add column suspended_at timestamptz;

create table public.user_flags (
  user_id uuid primary key references auth.users (id),
  suspended_at timestamptz
);

alter table public.user_flags enable row level security;

revoke all on table public.user_flags from public, anon, authenticated;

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
    'membership.role'
  ));

alter table public.audit_events drop constraint audit_events_target_type_check;
alter table public.audit_events add constraint audit_events_target_type_check
  check (target_type in ('user', 'provider', 'model', 'task_route', 'organization', 'membership'));

create or replace function private.caller_organization_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select memberships.organization_id
  from public.memberships
  where memberships.user_id = auth.uid()
    and not exists (
      select 1
      from public.user_flags
      where user_flags.user_id = auth.uid()
        and user_flags.suspended_at is not null
    );
$$;

create or replace function public.caller_is_suspended()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_flags
    where user_flags.user_id = auth.uid()
      and user_flags.suspended_at is not null
  );
$$;

create or replace function private.refuse_new_job_when_access_closed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and exists (
    select 1
    from public.user_flags
    where user_flags.user_id = auth.uid()
      and user_flags.suspended_at is not null
  ) then
    raise exception 'account_suspended';
  end if;

  if exists (
    select 1
    from public.organizations
    where organizations.id = new.organization_id
      and organizations.suspended_at is not null
  ) then
    raise exception 'organization_suspended';
  end if;

  return new;
end;
$$;

create trigger jobs_refuse_suspended_access
before insert on public.jobs
for each row
execute function private.refuse_new_job_when_access_closed();

create or replace function private.refuse_purchase_when_organization_suspended()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'purchase' and exists (
    select 1
    from public.organizations
    where organizations.id = new.organization_id
      and organizations.suspended_at is not null
  ) then
    raise exception 'organization_suspended';
  end if;

  return new;
end;
$$;

create trigger ledger_entries_refuse_suspended_checkout
before insert on public.ledger_entries
for each row
execute function private.refuse_purchase_when_organization_suspended();

-- Gate for checkout. This story does not write a purchase or a grant.
create or replace function public.start_checkout()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if exists (
    select 1
    from public.user_flags
    where user_flags.user_id = caller_id
      and user_flags.suspended_at is not null
  ) then
    raise exception 'account_suspended';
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

  if exists (
    select 1
    from public.organizations
    where organizations.id = caller_org
      and organizations.suspended_at is not null
  ) then
    raise exception 'organization_suspended';
  end if;
end;
$$;

create or replace function public.search_accounts(query text, page integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  needle text := lower(btrim(coalesce(search_accounts.query, '')));
  page_number integer := least(greatest(coalesce(search_accounts.page, 1), 1), 10000);
  page_size integer := 20;
  user_total bigint;
  organization_total bigint;
  user_rows jsonb;
  organization_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if char_length(needle) > 200 then
    raise exception 'query_too_long';
  end if;

  select count(*) into user_total
  from auth.users as users
  where needle = '' or strpos(lower(coalesce(users.email, '')), needle) > 0;

  select coalesce(jsonb_agg(found.payload), '[]'::jsonb) into user_rows
  from (
    select jsonb_build_object(
      'userId', users.id,
      'email', coalesce(users.email::text, ''),
      'suspended', exists (
        select 1
        from public.user_flags
        where user_flags.user_id = users.id
          and user_flags.suspended_at is not null
      )
    ) as payload
    from auth.users as users
    where needle = '' or strpos(lower(coalesce(users.email, '')), needle) > 0
    order by users.email, users.id
    limit page_size
    offset (page_number - 1) * page_size
  ) as found;

  select count(*) into organization_total
  from public.organizations
  where needle = '' or strpos(lower(organizations.name), needle) > 0;

  select coalesce(jsonb_agg(found.payload), '[]'::jsonb) into organization_rows
  from (
    select jsonb_build_object(
      'organizationId', organizations.id,
      'name', organizations.name,
      'suspended', organizations.suspended_at is not null
    ) as payload
    from public.organizations
    where needle = '' or strpos(lower(organizations.name), needle) > 0
    order by organizations.name, organizations.id
    limit page_size
    offset (page_number - 1) * page_size
  ) as found;

  return jsonb_build_object(
    'query', needle,
    'page', page_number,
    'pageSize', page_size,
    'users', jsonb_build_object('total', user_total, 'rows', user_rows),
    'organizations', jsonb_build_object('total', organization_total, 'rows', organization_rows)
  );
end;
$$;

create or replace function public.read_user_account(target_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := read_user_account.target_user_id;
  account_email text;
  suspended_at timestamptz;
  organization_rows jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  select users.email::text into account_email
  from auth.users as users
  where users.id = requested_id;

  if account_email is null and not exists (
    select 1 from auth.users as users where users.id = requested_id
  ) then
    raise exception 'no_account';
  end if;

  select user_flags.suspended_at into suspended_at
  from public.user_flags
  where user_flags.user_id = requested_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'organizationId', memberships.organization_id,
    'name', organizations.name,
    'role', memberships.role
  ) order by organizations.name), '[]'::jsonb) into organization_rows
  from public.memberships
  join public.organizations on organizations.id = memberships.organization_id
  where memberships.user_id = requested_id;

  return jsonb_build_object(
    'userId', requested_id,
    'email', coalesce(account_email, ''),
    'suspendedAt', suspended_at,
    'organizations', organization_rows
  );
end;
$$;

create or replace function public.read_organization_account(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := read_organization_account.target_organization_id;
  organization_name text;
  suspended_at timestamptz;
  concurrency_cap integer;
  project_count integer;
  sandbox_balance text;
  live_balance text;
  owners jsonb;
  members jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  select organizations.name, organizations.suspended_at, organizations.concurrency_cap
    into organization_name, suspended_at, concurrency_cap
  from public.organizations
  where organizations.id = requested_id;

  if organization_name is null then
    raise exception 'no_organization';
  end if;

  select count(*)::integer into project_count
  from public.projects
  where projects.organization_id = requested_id;

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0)::text into sandbox_balance
  from public.ledger_entries
  where ledger_entries.organization_id = requested_id
    and ledger_entries.balance_kind = 'sandbox';

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0)::text into live_balance
  from public.ledger_entries
  where ledger_entries.organization_id = requested_id
    and ledger_entries.balance_kind = 'live';

  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', memberships.user_id,
    'email', coalesce(users.email::text, ''),
    'role', memberships.role
  ) order by users.email), '[]'::jsonb) into members
  from public.memberships
  join auth.users as users on users.id = memberships.user_id
  where memberships.organization_id = requested_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', memberships.user_id,
    'email', coalesce(users.email::text, '')
  ) order by users.email), '[]'::jsonb) into owners
  from public.memberships
  join auth.users as users on users.id = memberships.user_id
  where memberships.organization_id = requested_id
    and memberships.role = 'owner';

  return jsonb_build_object(
    'organizationId', requested_id,
    'name', organization_name,
    'suspendedAt', suspended_at,
    'concurrencyCap', concurrency_cap,
    'projectCount', project_count,
    'sandboxBalance', sandbox_balance,
    'liveBalance', live_balance,
    'owners', owners,
    'members', members
  );
end;
$$;

create or replace function public.suspend_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := suspend_user.target_user_id;
  changed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requested_id::text, 0));

  if not exists (select 1 from auth.users as users where users.id = requested_id) then
    raise exception 'no_account';
  end if;

  insert into public.user_flags (user_id, suspended_at)
  values (requested_id, now())
  on conflict (user_id) do update
    set suspended_at = excluded.suspended_at
    where user_flags.suspended_at is null;

  get diagnostics changed = row_count;

  if changed <> 1 then
    raise exception 'already_suspended';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'user.suspend',
    'user',
    requested_id::text,
    'Suspended user'
  );
end;
$$;

create or replace function public.restore_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := restore_user.target_user_id;
  changed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requested_id::text, 0));

  update public.user_flags
  set suspended_at = null
  where user_flags.user_id = requested_id
    and user_flags.suspended_at is not null;

  get diagnostics changed = row_count;

  if changed <> 1 then
    raise exception 'not_suspended';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'user.restore',
    'user',
    requested_id::text,
    'Restored user'
  );
end;
$$;

create or replace function public.suspend_organization(target_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := suspend_organization.target_organization_id;
  changed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  update public.organizations
  set suspended_at = now()
  where organizations.id = requested_id
    and organizations.suspended_at is null;

  get diagnostics changed = row_count;

  if changed <> 1 then
    if not exists (
      select 1 from public.organizations where organizations.id = requested_id
    ) then
      raise exception 'no_organization';
    end if;
    raise exception 'already_suspended';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization.suspend',
    'organization',
    requested_id::text,
    'Suspended organization'
  );
end;
$$;

create or replace function public.restore_organization(target_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := restore_organization.target_organization_id;
  changed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  update public.organizations
  set suspended_at = null
  where organizations.id = requested_id
    and organizations.suspended_at is not null;

  get diagnostics changed = row_count;

  if changed <> 1 then
    if not exists (
      select 1 from public.organizations where organizations.id = requested_id
    ) then
      raise exception 'no_organization';
    end if;
    raise exception 'not_suspended';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'organization.restore',
    'organization',
    requested_id::text,
    'Restored organization'
  );
end;
$$;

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

revoke all on function public.caller_is_suspended() from public, anon, authenticated, service_role;
revoke all on function public.start_checkout() from public, anon, authenticated, service_role;
revoke all on function public.search_accounts(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_user_account(uuid) from public, anon, authenticated, service_role;
revoke all on function public.read_organization_account(uuid) from public, anon, authenticated, service_role;
revoke all on function public.suspend_user(uuid) from public, anon, authenticated, service_role;
revoke all on function public.restore_user(uuid) from public, anon, authenticated, service_role;
revoke all on function public.suspend_organization(uuid) from public, anon, authenticated, service_role;
revoke all on function public.restore_organization(uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_membership_role(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.refuse_new_job_when_access_closed() from public, anon, authenticated, service_role;
revoke all on function private.refuse_purchase_when_organization_suspended() from public, anon, authenticated, service_role;

grant execute on function public.caller_is_suspended() to authenticated;
grant execute on function public.start_checkout() to authenticated;
grant execute on function public.search_accounts(text, integer) to authenticated;
grant execute on function public.read_user_account(uuid) to authenticated;
grant execute on function public.read_organization_account(uuid) to authenticated;
grant execute on function public.suspend_user(uuid) to authenticated;
grant execute on function public.restore_user(uuid) to authenticated;
grant execute on function public.suspend_organization(uuid) to authenticated;
grant execute on function public.restore_organization(uuid) to authenticated;
grant execute on function public.set_membership_role(uuid, uuid, text) to authenticated;
grant execute on function private.refuse_new_job_when_access_closed() to authenticated, service_role;
grant execute on function private.refuse_purchase_when_organization_suspended() to authenticated, service_role;
