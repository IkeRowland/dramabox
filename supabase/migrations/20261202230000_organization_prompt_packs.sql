create table prompt_packs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  body text not null
);

create unique index prompt_packs_organization_name
  on prompt_packs (organization_id, name);

alter table prompt_packs enable row level security;

revoke all on table prompt_packs from public, anon, authenticated;
grant select on table prompt_packs to authenticated;

create policy prompt_packs_select_authenticated
on prompt_packs
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

alter table public.projects
  add constraint projects_prompt_pack_id_fkey
  foreign key (prompt_pack_id)
  references public.prompt_packs(id)
  on delete set null;

create or replace function public.create_prompt_pack(name text, body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(create_prompt_pack.name);
  requested_body text := btrim(create_prompt_pack.body);
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_prompt_pack';
  end if;

  if requested_body is null or requested_body = '' then
    raise exception 'blank_prompt_pack_body';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  begin
    insert into public.prompt_packs (organization_id, name, body)
    values (caller_org, requested_name, requested_body)
    returning prompt_packs.id into created_id;
  exception
    when unique_violation then
      raise exception 'duplicate_prompt_pack';
  end;

  return created_id;
end;
$$;

revoke all on function public.create_prompt_pack(text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_prompt_pack(text, text) to authenticated;

create or replace function public.update_prompt_pack(pack_id uuid, name text, body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(update_prompt_pack.name);
  requested_body text := btrim(update_prompt_pack.body);
  pack_org uuid;
  stored_id uuid;
  stored_name text;
  stored_body text;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_prompt_pack';
  end if;

  if requested_body is null or requested_body = '' then
    raise exception 'blank_prompt_pack_body';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select prompt_packs.organization_id
    into pack_org
  from public.prompt_packs
  where prompt_packs.id = update_prompt_pack.pack_id;

  if pack_org is null or pack_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  begin
    update public.prompt_packs
    set name = requested_name,
        body = requested_body
    where prompt_packs.id = update_prompt_pack.pack_id
      and prompt_packs.organization_id = caller_org
    returning prompt_packs.id, prompt_packs.name, prompt_packs.body
    into stored_id, stored_name, stored_body;
  exception
    when unique_violation then
      raise exception 'duplicate_prompt_pack';
  end;

  if stored_id is null then
    raise exception 'forbidden';
  end if;

  return jsonb_build_object(
    'id', stored_id,
    'name', stored_name,
    'body', stored_body
  );
end;
$$;

revoke all on function public.update_prompt_pack(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_prompt_pack(uuid, text, text) to authenticated;

create or replace function public.delete_prompt_pack(pack_id uuid)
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
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  delete from public.prompt_packs
  where prompt_packs.id = delete_prompt_pack.pack_id
    and prompt_packs.organization_id = caller_org;

  get diagnostics deleted_count = row_count;

  if deleted_count <> 1 then
    raise exception 'forbidden';
  end if;
end;
$$;

revoke all on function public.delete_prompt_pack(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_prompt_pack(uuid) to authenticated;

create or replace function public.set_project_prompt_pack(project_id uuid, prompt_pack_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  membership_count integer;
  project_org uuid;
  pack_org uuid;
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

  select projects.organization_id
    into project_org
  from public.projects
  where projects.id = set_project_prompt_pack.project_id
  for update;

  if project_org is null or project_org is distinct from caller_org then
    raise exception 'project_not_found';
  end if;

  if set_project_prompt_pack.prompt_pack_id is not null then
    select prompt_packs.organization_id
      into pack_org
    from public.prompt_packs
    where prompt_packs.id = set_project_prompt_pack.prompt_pack_id;

    if pack_org is null or pack_org is distinct from caller_org then
      raise exception 'prompt_pack_not_found';
    end if;
  end if;

  update public.projects
  set prompt_pack_id = set_project_prompt_pack.prompt_pack_id
  where projects.id = set_project_prompt_pack.project_id
    and projects.organization_id = caller_org;

  if not found then
    raise exception 'project_not_found';
  end if;

  return jsonb_build_object('promptPackId', set_project_prompt_pack.prompt_pack_id);
end;
$$;

revoke all on function public.set_project_prompt_pack(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_project_prompt_pack(uuid, uuid) to authenticated;
