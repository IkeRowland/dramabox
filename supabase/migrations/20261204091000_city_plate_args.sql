drop function public.ensure_city_plate(uuid, uuid, uuid, text);

create function public.ensure_city_plate(
  p_project_id uuid,
  p_organization_id uuid,
  p_episode_id uuid,
  p_place_name text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_place uuid;
  resolved_name text;
  plate_location text;
  plate_asset_name text;
  plate_id uuid;
begin
  if btrim(coalesce(ensure_city_plate.p_place_name, '')) = '' then
    return null;
  end if;

  select places.id, places.name
    into resolved_place, resolved_name
  from public.places
  join public.assets
    on assets.place_id = places.id
   and assets.kind = 'scene'
   and assets.deleted_at is null
   and assets.project_id = ensure_city_plate.p_project_id
   and assets.organization_id = ensure_city_plate.p_organization_id
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = ensure_city_plate.p_episode_id
   and episode_assets.organization_id = ensure_city_plate.p_organization_id
  where places.project_id = ensure_city_plate.p_project_id
    and places.organization_id = ensure_city_plate.p_organization_id
    and lower(places.name) = lower(btrim(ensure_city_plate.p_place_name))
  limit 1;

  if resolved_place is null then
    return null;
  end if;

  plate_location := resolved_name || ' plate';
  plate_asset_name := plate_location || ' · day';

  select assets.id into plate_id
  from public.assets
  where assets.project_id = ensure_city_plate.p_project_id
    and assets.organization_id = ensure_city_plate.p_organization_id
    and assets.kind = 'scene'
    and assets.deleted_at is null
    and assets.place_id = resolved_place
    and lower(btrim(assets.facts->>'location')) = lower(plate_location)
    and lower(btrim(assets.facts->>'time')) = 'day'
  order by assets.id
  limit 1;

  if plate_id is null then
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
        ensure_city_plate.p_project_id,
        ensure_city_plate.p_organization_id,
        'scene',
        plate_asset_name,
        jsonb_build_object(
          'location', plate_location,
          'time', 'day',
          'description', 'An empty street and open sky.',
          'lighting', 'Day'
        ),
        '',
        false,
        null,
        null,
        null,
        resolved_place,
        null,
        'exterior'
      )
      returning id into plate_id;
    exception
      when unique_violation then
        select assets.id into plate_id
        from public.assets
        where assets.project_id = ensure_city_plate.p_project_id
          and assets.organization_id = ensure_city_plate.p_organization_id
          and assets.kind = 'scene'
          and assets.name = plate_asset_name
          and assets.deleted_at is null;
    end;
  end if;

  if plate_id is null then
    return null;
  end if;

  update public.assets
  set side = 'exterior'
  where assets.id = plate_id
    and assets.side is null;

  insert into public.episode_assets (episode_id, asset_id, organization_id)
  values (ensure_city_plate.p_episode_id, plate_id, ensure_city_plate.p_organization_id)
  on conflict (episode_id, asset_id) do nothing;

  return plate_id;
end;
$$;

revoke all on function public.ensure_city_plate(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

