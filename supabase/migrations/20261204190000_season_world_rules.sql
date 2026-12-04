alter table public.seasons
  add column world_rules text not null default '';

create or replace function public.save_season_world_rules(season_id uuid, world_rules text)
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
  where seasons.id = save_season_world_rules.season_id
  for update;

  if season_org is null or season_org is distinct from caller_org then
    raise exception 'season_not_found';
  end if;

  if save_season_world_rules.world_rules is null then
    raise exception 'invalid_world_rules';
  end if;

  trimmed := btrim(save_season_world_rules.world_rules);

  update public.seasons
  set world_rules = trimmed
  where seasons.id = save_season_world_rules.season_id
    and seasons.organization_id = caller_org
  returning seasons.world_rules into trimmed;

  if not found then
    raise exception 'season_not_found';
  end if;

  return jsonb_build_object('worldRules', trimmed);
end;
$$;

revoke all on function public.save_season_world_rules(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.save_season_world_rules(uuid, text) to authenticated;
