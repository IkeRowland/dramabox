create or replace function public.add_visual_style_reference(
  style_id uuid,
  kind text,
  role text,
  take_note text,
  leave_note text,
  rights_confirmed boolean,
  source_url text,
  storage_path text
)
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
  requested_kind text := btrim(coalesce(add_visual_style_reference.kind, ''));
  requested_role text := btrim(coalesce(add_visual_style_reference.role, ''));
  requested_take text := btrim(coalesce(add_visual_style_reference.take_note, ''));
  requested_leave text := btrim(coalesce(add_visual_style_reference.leave_note, ''));
  requested_url text := nullif(btrim(coalesce(add_visual_style_reference.source_url, '')), '');
  requested_path text := nullif(btrim(coalesce(add_visual_style_reference.storage_path, '')), '');
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
  created_id uuid;
  owner_count integer;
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

  if requested_kind not in ('image', 'clip', 'url')
     or requested_role not in ('style', 'light', 'camera') then
    raise exception 'invalid_reference';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = add_visual_style_reference.style_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  if requested_kind = 'url' then
    if requested_url is null or requested_url !~ '^https?://' then
      raise exception 'invalid_reference';
    end if;
    if requested_path is not null then
      raise exception 'invalid_reference';
    end if;
  else
    if requested_path is null
       or requested_path !~ ('^' || caller_org::text || '/' || target_id::text || '/owner/[A-Za-z0-9-]+$')
       or requested_url is not null then
      raise exception 'invalid_reference';
    end if;
  end if;

  if requested_kind in ('image', 'clip') then
    select count(*)
      into owner_count
    from public.visual_style_references
    where visual_style_references.style_id = target_id
      and visual_style_references.origin = 'owner'
      and visual_style_references.kind = requested_kind;

    if requested_kind = 'image' and owner_count >= 20 then
      raise exception 'too_many_reference_images';
    end if;

    if requested_kind = 'clip' and owner_count >= 3 then
      raise exception 'too_many_reference_clips';
    end if;
  end if;

  insert into public.visual_style_references (
    style_id,
    organization_id,
    origin,
    kind,
    role,
    take_note,
    leave_note,
    rights_confirmed,
    source_url,
    storage_path,
    extract
  )
  values (
    target_id,
    caller_org,
    'owner',
    requested_kind,
    requested_role,
    requested_take,
    requested_leave,
    coalesce(add_visual_style_reference.rights_confirmed, false),
    requested_url,
    requested_path,
    null
  )
  returning id into created_id;

  return created_id;
end;
$$;
