create function public.update_project(
  project_id uuid,
  name text,
  visual_style_id uuid
)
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
  current_style_id uuid;
  project_trashed timestamptz;
  requested_name text := btrim(update_project.name);
  requested_style_id uuid := update_project.visual_style_id;
  resolved_style_id uuid;
  style_fragment text;
  style_retired timestamptz;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  if char_length(requested_name) > 120 then
    raise exception 'name_too_long';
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

  select projects.organization_id, projects.visual_style_id, projects.trashed_at
    into project_org, current_style_id, project_trashed
  from public.projects
  where projects.id = update_project.project_id
  for update;

  if project_org is null or project_org is distinct from caller_org then
    raise exception 'project_not_found';
  end if;

  if project_trashed is not null then
    raise exception 'project_in_trash';
  end if;

  if requested_style_id is null then
    raise exception 'style_not_ready';
  end if;

  select visual_styles.id, visual_styles.prompt_fragment, visual_styles.retired_at
    into resolved_style_id, style_fragment, style_retired
  from public.visual_styles
  where visual_styles.organization_id = caller_org
    and visual_styles.id = requested_style_id;

  if resolved_style_id is null then
    raise exception 'forbidden';
  end if;

  if resolved_style_id is distinct from current_style_id
    and (
      style_retired is not null
      or style_fragment is null
      or btrim(style_fragment) = ''
    ) then
    raise exception 'style_not_ready';
  end if;

  update public.projects
  set
    name = requested_name,
    visual_style_id = resolved_style_id
  where projects.id = update_project.project_id
    and projects.organization_id = caller_org
    and projects.trashed_at is null;

  if not found then
    raise exception 'project_not_found';
  end if;

  return jsonb_build_object(
    'name', requested_name,
    'visualStyleId', resolved_style_id
  );
end;
$$;

revoke all on function public.update_project(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.update_project(uuid, text, uuid) to authenticated;
