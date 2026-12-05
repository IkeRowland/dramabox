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

  if exists (
    select 1
    from public.prompt_packs
    where prompt_packs.organization_id = caller_org
      and prompt_packs.name = requested_name
  ) then
    raise exception 'duplicate_prompt_pack';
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
  current_name text;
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

  select prompt_packs.organization_id, prompt_packs.name
    into pack_org, current_name
  from public.prompt_packs
  where prompt_packs.id = update_prompt_pack.pack_id;

  if pack_org is null or pack_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if requested_name is distinct from current_name and exists (
    select 1
    from public.prompt_packs
    where prompt_packs.organization_id = caller_org
      and prompt_packs.name = requested_name
      and prompt_packs.id is distinct from update_prompt_pack.pack_id
  ) then
    raise exception 'duplicate_prompt_pack';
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
