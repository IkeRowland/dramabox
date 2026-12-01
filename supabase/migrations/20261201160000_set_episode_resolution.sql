create or replace function public.set_episode_resolution(
  episode_id uuid,
  resolution text
)
returns void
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
  requested text := btrim(set_episode_resolution.resolution);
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

  if requested is distinct from '480p' and requested is distinct from '720p' then
    raise exception 'invalid_resolution';
  end if;

  select episodes.id, episodes.organization_id
    into target_id, target_org
  from public.episodes
  where episodes.id = set_episode_resolution.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  update public.episodes
  set resolution = requested
  where episodes.id = target_id;
end;
$$;

revoke all on function public.set_episode_resolution(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_episode_resolution(uuid, text) to authenticated;
