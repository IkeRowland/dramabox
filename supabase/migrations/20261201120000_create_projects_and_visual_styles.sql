create table visual_styles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  prompt_fragment text not null
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  genre text,
  logline text,
  cover_path text,
  aspect_ratio text not null check (aspect_ratio in ('16:9', '9:16')),
  visual_style_id uuid not null references visual_styles(id),
  -- Nullable until the story that creates prompt_packs adds the foreign key.
  prompt_pack_id uuid,
  created_at timestamptz not null default now()
);

alter table visual_styles enable row level security;
alter table projects enable row level security;

revoke all on table visual_styles from public, anon, authenticated;
revoke all on table projects from public, anon, authenticated;
grant select on table visual_styles to authenticated;
grant select on table projects to authenticated;

create policy visual_styles_select_authenticated
on visual_styles
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy projects_select_authenticated
on projects
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create or replace function private.reject_aspect_ratio_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.aspect_ratio is distinct from old.aspect_ratio then
    raise exception 'aspect_ratio_locked';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_aspect_ratio_change() from public, anon, authenticated, service_role;
grant execute on function private.reject_aspect_ratio_change() to authenticated;

create trigger projects_reject_aspect_ratio_change
before update of aspect_ratio on public.projects
for each row
execute function private.reject_aspect_ratio_change();

create or replace function public.create_project(
  name text,
  aspect_ratio text,
  visual_style_name text,
  prompt_fragment text,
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
  requested_style_name text := btrim(create_project.visual_style_name);
  requested_fragment text := btrim(create_project.prompt_fragment);
  requested_genre text := nullif(btrim(coalesce(create_project.genre, '')), '');
  requested_logline text := nullif(btrim(coalesce(create_project.logline, '')), '');
  membership_count integer;
  caller_org uuid;
  created_style_id uuid;
  created_project_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  if requested_style_name is null or requested_style_name = '' then
    raise exception 'blank_visual_style';
  end if;

  if requested_fragment is null or requested_fragment = '' then
    raise exception 'blank_prompt_fragment';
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

  insert into public.visual_styles (organization_id, name, prompt_fragment)
  values (caller_org, requested_style_name, requested_fragment)
  returning id into created_style_id;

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
    created_style_id,
    null
  )
  returning id into created_project_id;

  return created_project_id;
end;
$$;

revoke all on function public.create_project(text, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(text, text, text, text, text, text) to authenticated;
