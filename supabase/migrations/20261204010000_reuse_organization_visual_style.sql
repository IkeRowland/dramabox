drop function public.create_project(text, text, text, text, text, text);

create or replace function public.create_project(
  name text,
  aspect_ratio text,
  visual_style_id uuid,
  genre text default null,
  logline text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_name text := btrim(create_project.name);
  requested_ratio text := create_project.aspect_ratio;
  requested_style_id uuid := create_project.visual_style_id;
  requested_genre text := nullif(btrim(coalesce(create_project.genre, '')), '');
  requested_logline text := nullif(btrim(coalesce(create_project.logline, '')), '');
  membership_count integer;
  caller_org uuid;
  resolved_style_id uuid;
  created_project_id uuid;
  created_season_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  if requested_ratio is distinct from '16:9' and requested_ratio is distinct from '9:16' then
    raise exception 'invalid_aspect_ratio';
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

  if requested_style_id is null then
    raise exception 'forbidden';
  end if;

  select visual_styles.id
    into resolved_style_id
  from public.visual_styles
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null
    and visual_styles.id = requested_style_id;

  if resolved_style_id is null then
    raise exception 'forbidden';
  end if;

  insert into public.projects (
    organization_id,
    name,
    genre,
    logline,
    cover_path,
    aspect_ratio,
    visual_style_id,
    prompt_pack_id
  )
  values (
    caller_org,
    requested_name,
    requested_genre,
    requested_logline,
    null,
    requested_ratio,
    resolved_style_id,
    null
  )
  returning id into created_project_id;

  insert into public.seasons (project_id, organization_id, position, boundary)
  values (created_project_id, caller_org, 1, '')
  returning id into created_season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (created_season_id, caller_org, 1, 'Episode 1');

  return created_project_id;
end;
$$;

revoke all on function public.create_project(text, text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(text, text, uuid, text, text) to authenticated;
