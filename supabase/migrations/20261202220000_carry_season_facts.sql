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
  season_project_id uuid;
  next_position integer;
  created_episode_id uuid;
  previous_episode_id uuid;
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

  select seasons.organization_id, seasons.project_id
    into season_org, season_project_id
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

  select episodes.id
    into previous_episode_id
  from public.episodes
  where episodes.season_id = add_episode.season_id
    and episodes.organization_id = caller_org
    and episodes.position < next_position
  order by episodes.position desc
  limit 1
  for update;

  if previous_episode_id is not null then
    insert into public.facts (
      episode_id,
      organization_id,
      kind,
      subject,
      statement,
      still_true,
      source_episode_id
    )
    select
      created_episode_id,
      caller_org,
      facts.kind,
      facts.subject,
      facts.statement,
      true,
      facts.source_episode_id
    from public.facts
    where facts.episode_id = previous_episode_id
      and facts.organization_id = caller_org
      and facts.still_true is true;
  end if;

  if to_regclass('public.assets') is not null
     and to_regclass('public.episode_assets') is not null then
    execute $bind$
      insert into public.episode_assets (episode_id, asset_id, organization_id)
      select distinct $1, assets.id, $2
      from public.assets
      inner join public.episode_assets as bound
        on bound.asset_id = assets.id
       and bound.organization_id = assets.organization_id
      inner join public.episodes as bound_episode
        on bound_episode.id = bound.episode_id
       and bound_episode.season_id = $3
       and bound_episode.organization_id = $2
      where assets.kind = 'character'
        and assets.sheet_approved_at is not null
        and assets.deleted_at is null
        and assets.organization_id = $2
        and assets.project_id = $4
      on conflict (episode_id, asset_id) do nothing
    $bind$
    using created_episode_id, caller_org, add_episode.season_id, season_project_id;
  end if;

  return created_episode_id;
end;
$$;

revoke all on function public.add_episode(uuid) from public, anon, authenticated, service_role;
grant execute on function public.add_episode(uuid) to authenticated;

create or replace function public.save_season_boundary(season_id uuid, boundary text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  season_org uuid;
  trimmed text;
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

  select seasons.organization_id
    into season_org
  from public.seasons
  where seasons.id = save_season_boundary.season_id
  for update;

  if season_org is null or season_org is distinct from caller_org then
    raise exception 'season_not_found';
  end if;

  trimmed := btrim(save_season_boundary.boundary);

  if trimmed is null
     or position(chr(10) in trimmed) > 0
     or position(chr(13) in trimmed) > 0 then
    raise exception 'invalid_boundary';
  end if;

  update public.seasons
  set boundary = trimmed
  where seasons.id = save_season_boundary.season_id
    and seasons.organization_id = caller_org
  returning seasons.boundary into trimmed;

  if not found then
    raise exception 'season_not_found';
  end if;

  return jsonb_build_object('boundary', trimmed);
end;
$$;

revoke all on function public.save_season_boundary(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.save_season_boundary(uuid, text) to authenticated;
