create or replace function public.save_episode_raw(
  episode_id uuid,
  raw_text text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at
    into target_id, target_org, locked_at
  from public.episodes
  where episodes.id = save_episode_raw.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  update public.episodes
  set raw_text = save_episode_raw.raw_text
  where episodes.id = target_id;

  return save_episode_raw.raw_text;
end;
$$;

revoke all on function public.save_episode_raw(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.save_episode_raw(uuid, text) to authenticated;

create or replace function public.copy_raw_text_to_script(
  episode_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
  stored_raw text;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.raw_text
    into target_id, target_org, locked_at, stored_raw
  from public.episodes
  where episodes.id = copy_raw_text_to_script.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if btrim(stored_raw) = '' then
    raise exception 'raw_empty';
  end if;

  update public.episodes
  set script = stored_raw
  where episodes.id = target_id;

  return stored_raw;
end;
$$;

revoke all on function public.copy_raw_text_to_script(uuid) from public, anon, authenticated, service_role;
grant execute on function public.copy_raw_text_to_script(uuid) to authenticated;
