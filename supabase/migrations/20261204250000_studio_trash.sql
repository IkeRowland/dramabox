alter table public.projects
  add column trashed_at timestamptz;

alter table public.episodes
  add column trashed_at timestamptz;

alter table public.assets
  add column trashed_at timestamptz;

create index projects_trashed_at_idx
  on public.projects (organization_id)
  where trashed_at is not null;

create index episodes_trashed_at_idx
  on public.episodes (organization_id)
  where trashed_at is not null;

create index assets_trashed_at_idx
  on public.assets (organization_id)
  where trashed_at is not null;

create function private.studio_caller_org()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  membership_count integer;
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

  return caller_org;
end;
$$;

revoke all on function private.studio_caller_org() from public, anon, authenticated, service_role;

create function private.delete_trashed_episodes(caller_org uuid, episode_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  shot_ids uuid[];
begin
  if episode_ids is null or cardinality(episode_ids) = 0 then
    return;
  end if;

  select coalesce(array_agg(shots.id), '{}')
    into shot_ids
  from public.shots
  where shots.episode_id = any(episode_ids)
    and shots.organization_id = caller_org;

  update public.episodes
  set script_revision_id = null
  where episodes.id = any(episode_ids)
    and episodes.organization_id = caller_org
    and episodes.trashed_at is not null;

  update public.jobs
  set script_revision_id = null
  where jobs.script_revision_id in (
    select script_revisions.id
    from public.script_revisions
    where script_revisions.episode_id = any(episode_ids)
      and script_revisions.organization_id = caller_org
  );

  delete from public.ledger_entries
  where ledger_entries.job_id in (
    select jobs.id
    from public.jobs
    where jobs.episode_id = any(episode_ids)
      and jobs.organization_id = caller_org
  );

  delete from public.jobs
  where jobs.episode_id = any(episode_ids)
    and jobs.organization_id = caller_org;

  update public.shots
  set from_shot_id = null
  where shots.from_shot_id = any(shot_ids);

  update public.shots
  set to_shot_id = null
  where shots.to_shot_id = any(shot_ids);

  delete from public.shots
  where shots.id = any(shot_ids);

  delete from public.facts
  where facts.organization_id = caller_org
    and (
      facts.episode_id = any(episode_ids)
      or facts.source_episode_id = any(episode_ids)
    );

  delete from public.script_revisions
  where script_revisions.episode_id = any(episode_ids)
    and script_revisions.organization_id = caller_org;

  delete from public.episodes
  where episodes.id = any(episode_ids)
    and episodes.organization_id = caller_org
    and episodes.trashed_at is not null;
end;
$$;

revoke all on function private.delete_trashed_episodes(uuid, uuid[]) from public, anon, authenticated, service_role;

create function private.delete_trashed_assets(caller_org uuid, asset_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if asset_ids is null or cardinality(asset_ids) = 0 then
    return;
  end if;

  delete from public.episode_assets
  where episode_assets.asset_id = any(asset_ids)
    and episode_assets.organization_id = caller_org;

  delete from public.shot_performers
  where shot_performers.asset_id = any(asset_ids);

  delete from public.shot_props
  where shot_props.asset_id = any(asset_ids);

  delete from public.spoken_lines
  where spoken_lines.speaker_asset_id = any(asset_ids);

  update public.shots
  set scene_asset_id = null
  where shots.scene_asset_id = any(asset_ids)
    and shots.organization_id = caller_org;

  delete from public.ledger_entries
  where ledger_entries.job_id in (
    select jobs.id
    from public.jobs
    where jobs.asset_id = any(asset_ids)
      and jobs.organization_id = caller_org
  );

  delete from public.jobs
  where jobs.asset_id = any(asset_ids)
    and jobs.organization_id = caller_org;

  delete from public.assets
  where assets.id = any(asset_ids)
    and assets.organization_id = caller_org
    and assets.trashed_at is not null;
end;
$$;

revoke all on function private.delete_trashed_assets(uuid, uuid[]) from public, anon, authenticated, service_role;

create function private.delete_trashed_projects(caller_org uuid, project_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  episode_ids uuid[];
  asset_ids uuid[];
begin
  if project_ids is null or cardinality(project_ids) = 0 then
    return;
  end if;

  select coalesce(array_agg(episodes.id), '{}')
    into episode_ids
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where seasons.project_id = any(project_ids)
    and seasons.organization_id = caller_org
    and episodes.organization_id = caller_org;

  select coalesce(array_agg(assets.id), '{}')
    into asset_ids
  from public.assets
  where assets.project_id = any(project_ids)
    and assets.organization_id = caller_org;

  update public.episodes
  set trashed_at = coalesce(episodes.trashed_at, now())
  where episodes.id = any(episode_ids);

  update public.assets
  set trashed_at = coalesce(assets.trashed_at, now())
  where assets.id = any(asset_ids);

  perform private.delete_trashed_episodes(caller_org, episode_ids);
  perform private.delete_trashed_assets(caller_org, asset_ids);

  update public.assets
  set site_id = null, place_id = null
  where assets.project_id = any(project_ids)
    and assets.organization_id = caller_org;

  delete from public.sites
  where sites.project_id = any(project_ids);

  delete from public.places
  where places.project_id = any(project_ids);

  delete from public.seasons
  where seasons.project_id = any(project_ids)
    and seasons.organization_id = caller_org;

  delete from public.projects
  where projects.id = any(project_ids)
    and projects.organization_id = caller_org
    and projects.trashed_at is not null;
end;
$$;

revoke all on function private.delete_trashed_projects(uuid, uuid[]) from public, anon, authenticated, service_role;

create function public.trash_projects(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.projects
  set trashed_at = now()
  where projects.id = any(coalesce(ids, '{}'))
    and projects.organization_id = caller_org
    and projects.trashed_at is null;
end;
$$;

create function public.restore_projects(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.projects
  set trashed_at = null
  where projects.id = any(coalesce(ids, '{}'))
    and projects.organization_id = caller_org
    and projects.trashed_at is not null;
end;
$$;

create function public.delete_trashed_projects(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(projects.id), '{}')
    into target_ids
  from public.projects
  where projects.id = any(coalesce(ids, '{}'))
    and projects.organization_id = caller_org
    and projects.trashed_at is not null;

  perform private.delete_trashed_projects(caller_org, target_ids);
end;
$$;

create function public.empty_project_trash()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(projects.id), '{}')
    into target_ids
  from public.projects
  where projects.organization_id = caller_org
    and projects.trashed_at is not null;

  perform private.delete_trashed_projects(caller_org, target_ids);
end;
$$;

create function public.trash_episodes(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.episodes
  set trashed_at = now()
  where episodes.id = any(coalesce(ids, '{}'))
    and episodes.organization_id = caller_org
    and episodes.trashed_at is null;
end;
$$;

create function public.restore_episodes(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.episodes
  set trashed_at = null
  where episodes.id = any(coalesce(ids, '{}'))
    and episodes.organization_id = caller_org
    and episodes.trashed_at is not null;
end;
$$;

create function public.delete_trashed_episodes(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(episodes.id), '{}')
    into target_ids
  from public.episodes
  where episodes.id = any(coalesce(ids, '{}'))
    and episodes.organization_id = caller_org
    and episodes.trashed_at is not null;

  perform private.delete_trashed_episodes(caller_org, target_ids);
end;
$$;

create function public.empty_episode_trash(project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(episodes.id), '{}')
    into target_ids
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where seasons.project_id = empty_episode_trash.project_id
    and seasons.organization_id = caller_org
    and episodes.organization_id = caller_org
    and episodes.trashed_at is not null;

  perform private.delete_trashed_episodes(caller_org, target_ids);
end;
$$;

create function public.trash_assets(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.assets
  set trashed_at = now()
  where assets.id = any(coalesce(ids, '{}'))
    and assets.organization_id = caller_org
    and assets.deleted_at is null
    and assets.trashed_at is null;
end;
$$;

create function public.restore_assets(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
begin
  update public.assets
  set trashed_at = null
  where assets.id = any(coalesce(ids, '{}'))
    and assets.organization_id = caller_org
    and assets.trashed_at is not null;
end;
$$;

create function public.delete_trashed_assets(ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(assets.id), '{}')
    into target_ids
  from public.assets
  where assets.id = any(coalesce(ids, '{}'))
    and assets.organization_id = caller_org
    and assets.trashed_at is not null;

  perform private.delete_trashed_assets(caller_org, target_ids);
end;
$$;

create function public.empty_asset_trash(project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_ids uuid[];
begin
  select coalesce(array_agg(assets.id), '{}')
    into target_ids
  from public.assets
  where assets.project_id = empty_asset_trash.project_id
    and assets.organization_id = caller_org
    and assets.trashed_at is not null;

  perform private.delete_trashed_assets(caller_org, target_ids);
end;
$$;

create function public.purge_expired_trash()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  project_ids uuid[];
  episode_ids uuid[];
  asset_ids uuid[];
begin
  select coalesce(array_agg(projects.id), '{}')
    into project_ids
  from public.projects
  where projects.organization_id = caller_org
    and projects.trashed_at < now() - interval '30 days';

  select coalesce(array_agg(episodes.id), '{}')
    into episode_ids
  from public.episodes
  where episodes.organization_id = caller_org
    and episodes.trashed_at < now() - interval '30 days'
    and not exists (
      select 1
      from public.seasons
      join public.projects on projects.id = seasons.project_id
      where seasons.id = episodes.season_id
        and projects.id = any(project_ids)
    );

  select coalesce(array_agg(assets.id), '{}')
    into asset_ids
  from public.assets
  where assets.organization_id = caller_org
    and assets.trashed_at < now() - interval '30 days'
    and not (assets.project_id = any(project_ids));

  perform private.delete_trashed_episodes(caller_org, episode_ids);
  perform private.delete_trashed_assets(caller_org, asset_ids);
  perform private.delete_trashed_projects(caller_org, project_ids);
end;
$$;

revoke all on function public.trash_projects(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.restore_projects(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.delete_trashed_projects(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.empty_project_trash() from public, anon, authenticated, service_role;
revoke all on function public.trash_episodes(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.restore_episodes(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.delete_trashed_episodes(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.empty_episode_trash(uuid) from public, anon, authenticated, service_role;
revoke all on function public.trash_assets(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.restore_assets(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.delete_trashed_assets(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.empty_asset_trash(uuid) from public, anon, authenticated, service_role;
revoke all on function public.purge_expired_trash() from public, anon, authenticated, service_role;

grant execute on function public.trash_projects(uuid[]) to authenticated;
grant execute on function public.restore_projects(uuid[]) to authenticated;
grant execute on function public.delete_trashed_projects(uuid[]) to authenticated;
grant execute on function public.empty_project_trash() to authenticated;
grant execute on function public.trash_episodes(uuid[]) to authenticated;
grant execute on function public.restore_episodes(uuid[]) to authenticated;
grant execute on function public.delete_trashed_episodes(uuid[]) to authenticated;
grant execute on function public.empty_episode_trash(uuid) to authenticated;
grant execute on function public.trash_assets(uuid[]) to authenticated;
grant execute on function public.restore_assets(uuid[]) to authenticated;
grant execute on function public.delete_trashed_assets(uuid[]) to authenticated;
grant execute on function public.empty_asset_trash(uuid) to authenticated;
grant execute on function public.purge_expired_trash() to authenticated;
