-- Story 2.21: a member line closes the blank and blocks an open still prompt.

revoke all on function public.sync_asset_blanks() from authenticated;

create function public.decide_asset_blank(
  episode_id uuid,
  asset_id uuid,
  field text,
  decision text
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
  found_asset uuid;
  asset_kind text;
  asset_site uuid;
  current_appearance text;
  next_appearance text;
  blank_id uuid;
  requested_field text := btrim(coalesce(decide_asset_blank.field, ''));
  requested text := coalesce(decide_asset_blank.decision, '');
  line text;
  updated_site uuid;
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

  if requested is null
     or position(E'\n' in requested) > 0
     or position(E'\r' in requested) > 0
     or btrim(requested) = '' then
    raise exception 'blank_decision';
  end if;
  line := btrim(requested);

  if requested_field not in ('age impression', 'hair', 'build', 'materials') then
    raise exception 'blank_not_found';
  end if;

  select episodes.id into episode_row_id
  from public.episodes
  where episodes.id = decide_asset_blank.episode_id
    and episodes.organization_id = caller_org;

  if episode_row_id is null then
    raise exception 'episode_not_found';
  end if;

  select assets.id, assets.kind, assets.site_id, assets.facts->>'appearance'
    into found_asset, asset_kind, asset_site, current_appearance
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = episode_row_id
  where assets.id = decide_asset_blank.asset_id
    and assets.organization_id = caller_org
    and assets.deleted_at is null
  for update of assets;

  if found_asset is null then
    raise exception 'asset_not_found';
  end if;

  select asset_blanks.id into blank_id
  from public.asset_blanks
  where asset_blanks.asset_id = found_asset
    and asset_blanks.field = requested_field
    and asset_blanks.status = 'open'
  for update;

  if blank_id is null then
    raise exception 'blank_not_found';
  end if;

  if requested_field in ('age impression', 'hair', 'build') and asset_kind = 'character' then
    if position(line in coalesce(current_appearance, '')) = 0 then
      if btrim(coalesce(current_appearance, '')) = '' then
        next_appearance := line;
      else
        next_appearance := btrim(current_appearance) || E'\n' || line;
      end if;
      update public.assets
      set facts = jsonb_set(assets.facts, '{appearance}', to_jsonb(next_appearance), true)
      where assets.id = found_asset;
    end if;
  elsif requested_field = 'materials' and asset_kind = 'scene' then
    if asset_site is null then
      raise exception 'site_not_found';
    end if;
    update public.sites
    set materials = case
      when btrim(coalesce(sites.materials, '')) = '' then line
      when position(line in sites.materials) > 0 then sites.materials
      else btrim(sites.materials) || E'\n' || line
    end
    where sites.id = asset_site
      and sites.organization_id = caller_org
    returning sites.id into updated_site;
    if updated_site is null then
      raise exception 'site_not_found';
    end if;
  else
    raise exception 'blank_not_found';
  end if;

  update public.asset_blanks
  set status = 'decided',
      decision = line
  where asset_blanks.id = blank_id;

  return blank_id;
end;
$$;

revoke all on function public.decide_asset_blank(uuid, uuid, text, text) from public, anon, authenticated, service_role;

grant execute on function public.decide_asset_blank(uuid, uuid, text, text) to authenticated;

create or replace function public.enqueue_still_prompt(episode_id uuid, asset_id uuid)
returns uuid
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
  stored_script text;
  found_asset uuid;
  asset_kind text;
  style_fragment text;
  chat_count integer;
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  created_job_id uuid;
  open_fields text;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.script
    into target_id, target_org, locked_at, stored_script
  from public.episodes
  where episodes.id = enqueue_still_prompt.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if btrim(stored_script) = '' then
    raise exception 'script_empty';
  end if;

  select assets.id, assets.kind into found_asset, asset_kind
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = target_id
  join public.episodes on episodes.id = target_id
  join public.seasons on seasons.id = episodes.season_id
  where assets.id = enqueue_still_prompt.asset_id
    and assets.deleted_at is null
    and assets.organization_id = caller_org
    and assets.project_id = seasons.project_id
    and assets.kind in ('character', 'scene', 'prop')
    and episode_assets.organization_id = caller_org;

  if found_asset is null then
    raise exception 'asset_not_found';
  end if;

  select string_agg(asset_blanks.field, ', ' order by case asset_blanks.field
    when 'age impression' then 1
    when 'hair' then 2
    when 'build' then 3
    when 'materials' then 4
    else 5
  end)
    into open_fields
  from public.asset_blanks
  where asset_blanks.asset_id = found_asset
    and asset_blanks.status = 'open';

  if open_fields is not null and btrim(open_fields) <> '' then
    raise exception 'Decide the open facts first. %', open_fields;
  end if;

  if asset_kind = 'scene' then
    perform places.id
    from public.assets
    left join public.places on places.id = assets.place_id
    where assets.id = found_asset;
  end if;

  select visual_styles.prompt_fragment into style_fragment
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  join public.visual_styles on visual_styles.id = projects.visual_style_id
  where episodes.id = target_id;

  if style_fragment is null or btrim(style_fragment) = '' then
    raise exception 'blank_visual_style';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.asset_id = found_asset
      and jobs.stage = 'prompt'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'prompt_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.asset_id = found_asset
      and jobs.stage = 'prompt'
      and jobs.status = 'recoverable'
  ) then
    raise exception 'recoverable';
  end if;

  select task_routes.model_id into routed_id
  from public.task_routes
  where task_routes.stage = 'rewrite'
    and task_routes.tier = 'draft';

  if routed_id is not null then
    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.id = routed_id
      and model_catalog.modality = 'chat'
      and model_catalog.retired_at is null;
  else
    select count(*) into chat_count
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if chat_count <> 1 then
      raise exception 'below_cost';
    end if;

    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;
  end if;

  if catalog_endpoint is null
     or catalog_price is null
     or catalog_price <= 0
     or (catalog_amount is not null and catalog_price <= catalog_amount) then
    raise exception 'below_cost';
  end if;

  insert into public.jobs (
    organization_id,
    episode_id,
    shot_id,
    stage,
    status,
    amount_usd,
    credit_charge,
    balance_kind,
    muapi_endpoint,
    muapi_request_id,
    output_path,
    provider_billed,
    failure_code,
    failure_reason,
    extract_kind,
    asset_id
  )
  values (
    caller_org,
    target_id,
    null,
    'prompt',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null,
    null,
    found_asset
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;
