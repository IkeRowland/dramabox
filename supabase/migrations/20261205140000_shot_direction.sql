create function public.apply_proposed_shot_directions(proposals jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  item jsonb;
  shot_uuid uuid;
  target_org uuid;
  target_episode uuid;
  target_status text;
  target_reason text;
  locked_at timestamptz;
  performer jsonb;
  performer_asset uuid;
  performer_direction text;
  performer_target text;
  proposed_side text;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  if proposals is null or jsonb_typeof(proposals) is distinct from 'array' then
    raise exception 'invalid_direction';
  end if;

  if jsonb_array_length(proposals) = 0 then
    return;
  end if;

  for item in
    select elements.value
    from jsonb_array_elements(proposals) as elements(value)
    order by elements.value->>'shotId'
  loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception 'invalid_direction';
    end if;

    if coalesce(item->>'shotId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'invalid_direction';
    end if;

    shot_uuid := (item->>'shotId')::uuid;

    select shots.organization_id, shots.episode_id, shots.status, shots.block_reason
      into target_org, target_episode, target_status, target_reason
    from public.shots
    where shots.id = shot_uuid
    for update;

    if target_org is null or target_org is distinct from caller_org then
      raise exception 'shot_not_found';
    end if;

    select episodes.script_locked_at
      into locked_at
    from public.episodes
    where episodes.id = target_episode
      and episodes.organization_id = caller_org;

    if locked_at is null then
      raise exception 'script_unlocked';
    end if;

    if item->>'blocked' = 'true' then
      if target_status in ('draft', 'blocked', 'ready') then
        update public.shots
        set
          status = 'blocked',
          block_reason = 'The scene still is not approved.'
        where shots.id = shot_uuid;
      end if;
      continue;
    end if;

    if jsonb_typeof(item->'cameraSide') = 'string' then
      proposed_side := item->>'cameraSide';
      if proposed_side is distinct from 'a' and proposed_side is distinct from 'b' then
        raise exception 'invalid_direction';
      end if;
      update public.shots
      set camera_side = proposed_side
      where shots.id = shot_uuid
        and shots.camera_side is null;
    end if;

    if jsonb_typeof(item->'performers') = 'array' then
      for performer in
        select elements.value
        from jsonb_array_elements(item->'performers') as elements(value)
      loop
        if jsonb_typeof(performer) is distinct from 'object'
           or coalesce(performer->>'assetId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'invalid_direction';
        end if;

        performer_asset := (performer->>'assetId')::uuid;

        perform 1
        from public.shot_performers
        where shot_performers.shot_id = shot_uuid
          and shot_performers.asset_id = performer_asset
          and shot_performers.organization_id = caller_org;

        if not found then
          raise exception 'invalid_direction';
        end if;

        if jsonb_typeof(performer->'screenDirection') = 'string' then
          performer_direction := performer->>'screenDirection';
          if performer_direction not in ('left', 'right', 'camera') then
            raise exception 'invalid_direction';
          end if;
          update public.shot_performers
          set screen_direction = performer_direction
          where shot_performers.shot_id = shot_uuid
            and shot_performers.asset_id = performer_asset
            and shot_performers.screen_direction is null;
        end if;

        if jsonb_typeof(performer->'lookTarget') = 'string' then
          performer_target := nullif(btrim(performer->>'lookTarget'), '');
          if performer_target is not null then
            if char_length(performer_target) > 200 then
              raise exception 'invalid_direction';
            end if;
            update public.shot_performers
            set look_target = performer_target
            where shot_performers.shot_id = shot_uuid
              and shot_performers.asset_id = performer_asset
              and shot_performers.look_target is null;
          end if;
        end if;
      end loop;
    end if;

    if target_status = 'blocked' and target_reason = 'The scene still is not approved.' then
      update public.shots
      set
        status = 'draft',
        block_reason = null
      where shots.id = shot_uuid
        and shots.status = 'blocked'
        and shots.block_reason = 'The scene still is not approved.';
    end if;
  end loop;
end;
$$;

revoke all on function public.apply_proposed_shot_directions(jsonb) from public, anon, authenticated, service_role;

grant execute on function public.apply_proposed_shot_directions(jsonb) to authenticated;

create function public.save_shot_direction(
  shot_id uuid,
  camera_side text,
  performers jsonb,
  sound_cue text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_shot_id uuid;
  target_org uuid;
  target_episode_id uuid;
  locked_at timestamptz;
  performer jsonb;
  performer_asset uuid;
  performer_direction text;
  performer_target text;
  expected_count integer;
  given_count integer;
  stored_cue text;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  if save_shot_direction.camera_side is distinct from 'a'
     and save_shot_direction.camera_side is distinct from 'b' then
    raise exception 'invalid_direction';
  end if;

  if jsonb_typeof(save_shot_direction.performers) is distinct from 'array' then
    raise exception 'invalid_direction';
  end if;

  stored_cue := nullif(btrim(coalesce(save_shot_direction.sound_cue, '')), '');
  if stored_cue is not null and char_length(stored_cue) > 4000 then
    raise exception 'invalid_direction';
  end if;

  select shots.id, shots.organization_id, shots.episode_id
    into target_shot_id, target_org, target_episode_id
  from public.shots
  where shots.id = save_shot_direction.shot_id
  for update;

  if target_shot_id is null or target_org is distinct from caller_org then
    raise exception 'shot_not_found';
  end if;

  select episodes.script_locked_at
    into locked_at
  from public.episodes
  where episodes.id = target_episode_id
    and episodes.organization_id = caller_org
  for update;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  select count(*)
    into expected_count
  from public.shot_performers
  where shot_performers.shot_id = target_shot_id
    and shot_performers.organization_id = caller_org;

  given_count := jsonb_array_length(save_shot_direction.performers);
  if given_count <> expected_count then
    raise exception 'invalid_direction';
  end if;

  if (
    select count(distinct elements.value->>'assetId')
    from jsonb_array_elements(save_shot_direction.performers) as elements(value)
  ) <> expected_count then
    raise exception 'invalid_direction';
  end if;

  for performer in
    select elements.value
    from jsonb_array_elements(save_shot_direction.performers) as elements(value)
  loop
    if jsonb_typeof(performer) is distinct from 'object'
       or coalesce(performer->>'assetId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'invalid_direction';
    end if;

    performer_asset := (performer->>'assetId')::uuid;
    performer_direction := performer->>'screenDirection';
    performer_target := nullif(btrim(coalesce(performer->>'lookTarget', '')), '');

    if performer_direction not in ('left', 'right', 'camera')
       or performer_target is null
       or char_length(performer_target) > 200 then
      raise exception 'invalid_direction';
    end if;

    update public.shot_performers
    set
      screen_direction = performer_direction,
      look_target = performer_target
    where shot_performers.shot_id = target_shot_id
      and shot_performers.asset_id = performer_asset
      and shot_performers.organization_id = caller_org;

    if not found then
      raise exception 'invalid_direction';
    end if;
  end loop;

  update public.shots
  set
    camera_side = save_shot_direction.camera_side,
    sound_cue = stored_cue,
    prompt_override = null
  where shots.id = target_shot_id;

  return target_shot_id;
end;
$$;

revoke all on function public.save_shot_direction(uuid, text, jsonb, text) from public, anon, authenticated, service_role;

grant execute on function public.save_shot_direction(uuid, text, jsonb, text) to authenticated;
