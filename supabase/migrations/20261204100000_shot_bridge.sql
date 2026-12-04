create function public.insert_bridge(
  p_episode_id uuid,
  p_after_shot_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  target_project_id uuid;
  after_id uuid;
  after_episode uuid;
  after_number integer;
  after_scene uuid;
  next_scene uuid;
  from_place uuid;
  to_place uuid;
  from_name text;
  to_name text;
  bridge_location text;
  bridge_name text;
  bridge_scene_id uuid;
  later_shot record;
  created_shot_id uuid;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, seasons.project_id
    into episode_row_id, episode_org, locked_at, target_project_id
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where episodes.id = p_episode_id
  for update of episodes;

  if episode_row_id is null or episode_org is distinct from caller_org or target_project_id is null then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  select shots.id, shots.episode_id, shots.number, shots.scene_asset_id
    into after_id, after_episode, after_number, after_scene
  from public.shots
  where shots.id = p_after_shot_id
    and shots.organization_id = caller_org
  for update;

  if after_id is null or after_episode is distinct from p_episode_id then
    raise exception 'shot_not_found';
  end if;

  select shots.scene_asset_id into next_scene
  from public.shots
  where shots.episode_id = p_episode_id
    and shots.organization_id = caller_org
    and shots.number = after_number + 1
  for update;

  if next_scene is null then
    raise exception 'bridge_not_offered';
  end if;

  select places.id, places.name into from_place, from_name
  from public.assets
  join public.places on places.id = assets.place_id
  where assets.id = after_scene
    and assets.kind = 'scene'
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = target_project_id;

  select places.id, places.name into to_place, to_name
  from public.assets
  join public.places on places.id = assets.place_id
  where assets.id = next_scene
    and assets.kind = 'scene'
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = target_project_id;

  if from_place is null or to_place is null or from_place = to_place then
    raise exception 'bridge_not_offered';
  end if;

  bridge_location := from_name || ' to ' || to_name;

  select assets.id into bridge_scene_id
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = p_episode_id
   and episode_assets.organization_id = caller_org
  where assets.kind = 'scene'
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = target_project_id
    and strpos(lower(btrim(coalesce(assets.facts->>'location', ''))), lower(from_name)) > 0
    and strpos(lower(btrim(coalesce(assets.facts->>'location', ''))), lower(to_name)) > 0
  order by
    case
      when lower(btrim(assets.facts->>'location')) in (lower(bridge_location), lower(to_name || ' to ' || from_name)) then 0
      else 1
    end,
    assets.name
  limit 1;

  if bridge_scene_id is null then
    bridge_name := bridge_location || ' · day';
    begin
      insert into public.assets (
        project_id,
        organization_id,
        kind,
        name,
        facts,
        prompt,
        prompt_stale,
        sheet_approved_at,
        voice_ref,
        deleted_at,
        place_id,
        site_id,
        side
      )
      values (
        target_project_id,
        caller_org,
        'scene',
        bridge_name,
        jsonb_build_object(
          'location', bridge_location,
          'time', 'day',
          'description', 'An empty view and open sky.',
          'lighting', 'Day'
        ),
        '',
        false,
        null,
        null,
        null,
        null,
        null,
        'exterior'
      )
      returning id into bridge_scene_id;
    exception
      when unique_violation then
        select assets.id into bridge_scene_id
        from public.assets
        where assets.project_id = target_project_id
          and assets.organization_id = caller_org
          and assets.kind = 'scene'
          and assets.name = bridge_name
          and assets.deleted_at is null;
    end;

    if bridge_scene_id is null then
      raise exception 'bridge_not_offered';
    end if;

    insert into public.episode_assets (episode_id, asset_id, organization_id)
    values (p_episode_id, bridge_scene_id, caller_org)
    on conflict (episode_id, asset_id) do nothing;
  end if;

  for later_shot in
    select shots.id, shots.number
    from public.shots
    where shots.episode_id = p_episode_id
      and shots.organization_id = caller_org
      and shots.number > after_number
    order by shots.number desc
  loop
    update public.shots
    set number = later_shot.number + 1
    where shots.id = later_shot.id;
  end loop;

  insert into public.shots (
    episode_id,
    organization_id,
    number,
    description,
    atmosphere,
    shot_type,
    camera_angle,
    camera_movement,
    sound_cue,
    duration_ms,
    camera_side,
    status,
    block_reason,
    direction_override,
    prompt_override,
    scene_asset_id,
    coverage,
    from_shot_id,
    to_shot_id
  )
  values (
    p_episode_id,
    caller_org,
    after_number + 1,
    bridge_location,
    '',
    '',
    '',
    '',
    null,
    9000,
    null,
    'draft',
    null,
    false,
    null,
    bridge_scene_id,
    'bridge',
    null,
    null
  )
  returning id into created_shot_id;

  return created_shot_id;
end;
$$;

revoke all on function public.insert_bridge(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.insert_bridge(uuid, uuid) to authenticated;

create function public.delete_bridge(p_shot_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_shot_id uuid;
  target_episode uuid;
  target_number integer;
  target_coverage text;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  later_shot record;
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

  select shots.id, shots.episode_id, shots.number, shots.coverage
    into target_shot_id, target_episode, target_number, target_coverage
  from public.shots
  where shots.id = p_shot_id
    and shots.organization_id = caller_org
  for update;

  if target_shot_id is null or target_coverage is distinct from 'bridge' then
    raise exception 'bridge_not_found';
  end if;

  select episodes.id, episodes.organization_id, episodes.script_locked_at
    into episode_row_id, episode_org, locked_at
  from public.episodes
  where episodes.id = target_episode
  for update;

  if episode_row_id is null or episode_org is distinct from caller_org then
    raise exception 'bridge_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  update public.shots
  set from_shot_id = null
  where shots.from_shot_id = target_shot_id
    and shots.organization_id = caller_org;

  update public.shots
  set to_shot_id = null
  where shots.to_shot_id = target_shot_id
    and shots.organization_id = caller_org;

  delete from public.shots
  where shots.id = target_shot_id;

  for later_shot in
    select shots.id, shots.number
    from public.shots
    where shots.episode_id = target_episode
      and shots.organization_id = caller_org
      and shots.number > target_number
    order by shots.number asc
  loop
    update public.shots
    set number = later_shot.number - 1
    where shots.id = later_shot.id;
  end loop;

  return target_shot_id;
end;
$$;

revoke all on function public.delete_bridge(uuid) from public, anon, authenticated, service_role;

grant execute on function public.delete_bridge(uuid) to authenticated;
