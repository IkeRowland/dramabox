create table seasons (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  boundary text not null default '',
  unique (project_id, position)
);

create table episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  title text not null,
  resolution text not null default '720p',
  raw_text text not null default '',
  script text not null default '',
  script_locked_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'locked', 'done')),
  unique (season_id, position)
);

alter table seasons enable row level security;
alter table episodes enable row level security;

revoke all on table seasons from public, anon, authenticated;
revoke all on table episodes from public, anon, authenticated;
grant select on table seasons to authenticated;
grant select on table episodes to authenticated;

create policy seasons_select_authenticated
on seasons
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy episodes_select_authenticated
on episodes
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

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
  created_season_id uuid;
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

  insert into public.seasons (project_id, organization_id, position, boundary)
  values (created_project_id, caller_org, 1, '')
  returning id into created_season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (created_season_id, caller_org, 1, 'Episode 1');

  return created_project_id;
end;
$$;

revoke all on function public.create_project(text, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(text, text, text, text, text, text) to authenticated;

insert into seasons (project_id, organization_id, position, boundary)
select projects.id, projects.organization_id, 1, ''
from projects
where not exists (
  select 1 from seasons
  where seasons.project_id = projects.id
);

insert into episodes (season_id, organization_id, position, title)
select seasons.id, seasons.organization_id, 1, 'Episode 1'
from seasons
where not exists (
  select 1 from episodes
  where episodes.season_id = seasons.id
);

create or replace function public.add_episode(season_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  season_org uuid;
  next_position integer;
  created_episode_id uuid;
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

  select seasons.organization_id into season_org
  from public.seasons
  where seasons.id = add_episode.season_id;

  if season_org is null or season_org is distinct from caller_org then
    raise exception 'season_not_found';
  end if;

  select coalesce(max(episodes.position), 0) + 1 into next_position
  from public.episodes
  where episodes.season_id = add_episode.season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (add_episode.season_id, caller_org, next_position, 'Episode ' || next_position::text)
  returning id into created_episode_id;

  return created_episode_id;
end;
$$;

revoke all on function public.add_episode(uuid) from public, anon, authenticated, service_role;
grant execute on function public.add_episode(uuid) to authenticated;
