-- Platform grant. This is not an organization role.
-- The operator sets dramabox.platform_admin_allowlist before the first claim.
-- The value is a comma-separated list of emails. This migration does not set it.

create table public.platform_admins (
  user_id uuid primary key references auth.users (id),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id)
);

create index platform_admins_created_by_idx on public.platform_admins (created_by);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users (id),
  action text not null check (action in ('platform_admin.grant', 'platform_admin.revoke')),
  target_type text not null check (target_type = 'user'),
  target_id text not null check (target_id <> ''),
  summary text not null check (summary <> ''),
  created_at timestamptz not null default now()
);

create index audit_events_actor_user_id_idx on public.audit_events (actor_user_id);

alter table public.platform_admins enable row level security;
alter table public.audit_events enable row level security;

revoke all on table public.platform_admins from public, anon, authenticated;
revoke all on table public.audit_events from public, anon, authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins
    where platform_admins.user_id = auth.uid()
  );
$$;

grant select on table public.audit_events to authenticated;

create policy audit_events_select_platform_admin
on public.audit_events
for select
to authenticated
using (public.is_platform_admin());

create or replace function public.claim_platform_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  allowlist text := nullif(btrim(coalesce(current_setting('dramabox.platform_admin_allowlist', true), '')), '');
  allowlisted boolean := false;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if allowlist is null then
    raise exception 'allowlist_unset';
  end if;

  if caller_email = '' then
    raise exception 'not_allowlisted';
  end if;

  select exists (
    select 1
    from unnest(string_to_array(allowlist, ',')) as entry
    where lower(btrim(entry)) = caller_email
      and btrim(entry) <> ''
  ) into allowlisted;

  if not allowlisted then
    raise exception 'not_allowlisted';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dramabox.platform_admins', 0));

  if exists (select 1 from public.platform_admins) then
    raise exception 'platform_admin_exists';
  end if;

  insert into public.platform_admins (user_id, created_by)
  values (caller_id, caller_id);

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'platform_admin.grant',
    'user',
    caller_id::text,
    'Granted platform admin'
  );
end;
$$;

create or replace function public.grant_platform_admin(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := grant_platform_admin.target_user_id;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dramabox.platform_admins', 0));

  if not exists (select 1 from auth.users where users.id = requested_id) then
    raise exception 'no_account';
  end if;

  if exists (
    select 1
    from public.platform_admins
    where platform_admins.user_id = requested_id
  ) then
    raise exception 'already_platform_admin';
  end if;

  insert into public.platform_admins (user_id, created_by)
  values (requested_id, caller_id);

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'platform_admin.grant',
    'user',
    requested_id::text,
    'Granted platform admin'
  );
end;
$$;

create or replace function public.revoke_platform_admin(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_id uuid := revoke_platform_admin.target_user_id;
  admin_count integer;
  removed integer;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_id is null then
    raise exception 'missing_target';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('dramabox.platform_admins', 0));

  if not exists (
    select 1
    from public.platform_admins
    where platform_admins.user_id = requested_id
  ) then
    raise exception 'not_platform_admin';
  end if;

  select count(*) into admin_count
  from public.platform_admins;

  if admin_count <= 1 then
    raise exception 'last_platform_admin';
  end if;

  delete from public.platform_admins
  where platform_admins.user_id = requested_id;

  get diagnostics removed = row_count;

  if removed <> 1 then
    raise exception 'not_platform_admin';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    caller_id,
    'platform_admin.revoke',
    'user',
    requested_id::text,
    'Revoked platform admin'
  );
end;
$$;

revoke all on function public.is_platform_admin() from public, anon, authenticated, service_role;
revoke all on function public.claim_platform_admin() from public, anon, authenticated, service_role;
revoke all on function public.grant_platform_admin(uuid) from public, anon, authenticated, service_role;
revoke all on function public.revoke_platform_admin(uuid) from public, anon, authenticated, service_role;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.claim_platform_admin() to authenticated;
grant execute on function public.grant_platform_admin(uuid) to authenticated;
grant execute on function public.revoke_platform_admin(uuid) to authenticated;
