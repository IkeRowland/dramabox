create or replace function public.lock_episode_script(
  episode_id uuid,
  confirm_repeat boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  target_season uuid;
  target_position integer;
  target_script text;
  locked_at timestamptz;
  target_status text;
  previous_script text;
  flagged text;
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

  select
    episodes.id,
    episodes.organization_id,
    episodes.season_id,
    episodes.position,
    episodes.script,
    episodes.script_locked_at,
    episodes.status
  into
    target_id,
    target_org,
    target_season,
    target_position,
    target_script,
    locked_at,
    target_status
  from public.episodes
  where episodes.id = lock_episode_script.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if btrim(target_script) = '' then
    raise exception 'script_empty';
  end if;

  if locked_at is not null then
    return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
  end if;

  select episodes.script
    into previous_script
  from public.episodes
  where episodes.season_id = target_season
    and episodes.organization_id = caller_org
    and episodes.position < target_position
    and episodes.script_locked_at is not null
  order by episodes.position desc
  limit 1;

  if lock_episode_script.confirm_repeat is distinct from true and previous_script is not null then
    select current_lines.mechanism
      into flagged
    from (
      select
        btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) as mechanism,
        lines.ordinality
      from unnest(
        string_to_array(
          replace(replace(target_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) with ordinality as lines(line, ordinality)
      where starts_with(btrim(lines.line), 'Reversal: ')
        and btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) <> ''
    ) as current_lines
    where current_lines.mechanism in (
      select btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1))
      from unnest(
        string_to_array(
          replace(replace(previous_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) as previous_lines(line)
      where starts_with(btrim(previous_lines.line), 'Reversal: ')
        and btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1)) <> ''
    )
    order by current_lines.ordinality
    limit 1;
  end if;

  if flagged is not null then
    raise exception using message = 'reversal_repeat' || chr(10) || flagged;
  end if;

  update public.episodes
  set
    script_locked_at = now(),
    status = 'locked'
  where episodes.id = target_id
  returning episodes.script_locked_at, episodes.status
  into locked_at, target_status;

  return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
end;
$function$;

revoke all on function public.lock_episode_script(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.lock_episode_script(uuid, boolean) to authenticated;

create or replace function public.unlock_episode_script(
  episode_id uuid,
  confirm_clear boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
  target_status text;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.status
    into target_id, target_org, locked_at, target_status
  from public.episodes
  where episodes.id = unlock_episode_script.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if unlock_episode_script.confirm_clear is distinct from true then
    raise exception 'unlock_unconfirmed';
  end if;

  update public.episodes
  set
    script_locked_at = null,
    status = 'draft'
  where episodes.id = target_id
  returning episodes.script_locked_at, episodes.status
  into locked_at, target_status;

  if to_regclass('public.shots') is not null then
    execute $sql$
      update public.shots
      set status = 'draft'
      where episode_id = $1
        and organization_id = $2
        and status in ('still_approved', 'motion_accepted', 'picture_ready')
    $sql$
    using target_id, caller_org;
  end if;

  if to_regclass('public.asset_files') is not null
     and to_regclass('public.episode_assets') is not null then
    execute $sql$
      update public.asset_files
      set approved = false
      where asset_id in (
        select episode_assets.asset_id
        from public.episode_assets
        where episode_assets.episode_id = $1
          and episode_assets.organization_id = $2
      )
    $sql$
    using target_id, caller_org;
  end if;

  if to_regclass('public.assets') is not null
     and to_regclass('public.episode_assets') is not null then
    execute $sql$
      update public.assets
      set sheet_approved_at = null
      where id in (
        select episode_assets.asset_id
        from public.episode_assets
        where episode_assets.episode_id = $1
          and episode_assets.organization_id = $2
      )
    $sql$
    using target_id, caller_org;
  end if;

  if to_regclass('public.spoken_lines') is not null
     and to_regclass('public.shots') is not null then
    execute $sql$
      update public.spoken_lines
      set lipsync_accepted = false
      where shot_id in (
        select shots.id
        from public.shots
        where shots.episode_id = $1
          and shots.organization_id = $2
      )
    $sql$
    using target_id, caller_org;
  end if;

  return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
end;
$function$;

revoke all on function public.unlock_episode_script(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.unlock_episode_script(uuid, boolean) to authenticated;

-- regprocedure was an exact match and hid pg_catalog.pg_get_functiondef(oid).
drop function if exists public.pg_get_functiondef(regprocedure);

-- Authenticated reads of this one definition. Text is not chosen for a regprocedure argument.
create or replace function public.pg_get_functiondef(funcoid text)
returns text
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select case
    when btrim(pg_get_functiondef.funcoid) = 'public.unlock_episode_script(uuid,boolean)'
      then pg_catalog.pg_get_functiondef('public.unlock_episode_script(uuid,boolean)'::regprocedure)
    else null
  end;
$$;

revoke all on function public.pg_get_functiondef(text) from public, anon, authenticated, service_role;
grant execute on function public.pg_get_functiondef(text) to authenticated;
