-- Story 2.16: a site under one place, and a side on the scene.

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id),
  project_id uuid not null references public.projects (id),
  organization_id uuid not null references public.organizations (id),
  name text not null,
  kind text not null,
  materials text not null,
  condition text not null,
  constraint sites_kind_known check (kind in ('home', 'public')),
  constraint sites_text_not_blank check (
    btrim(name) <> ''
    and btrim(materials) <> ''
    and btrim(condition) <> ''
  )
);

create unique index sites_place_lower_name_idx
  on public.sites (place_id, lower(name));

create index sites_organization_id_idx on public.sites (organization_id);

create index sites_project_id_idx on public.sites (project_id);

alter table public.sites enable row level security;

revoke all on table public.sites from public, anon, authenticated;

grant select on table public.sites to authenticated;

create policy sites_select_authenticated
on public.sites
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

alter table public.assets
  add column site_id uuid null references public.sites (id);

alter table public.assets
  add column side text null;

alter table public.assets
  add constraint assets_site_id_scene check (site_id is null or kind = 'scene');

alter table public.assets
  add constraint assets_side_scene check (
    side is null or (kind = 'scene' and side in ('interior', 'exterior'))
  );

create index assets_site_id_idx on public.assets (site_id);

create or replace function public.sites_match_place()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  place_project uuid;
  place_org uuid;
begin
  select places.project_id, places.organization_id
    into place_project, place_org
  from public.places
  where places.id = new.place_id;
  if place_project is null
     or place_project is distinct from new.project_id
     or place_org is distinct from new.organization_id then
    raise exception 'place_not_found';
  end if;
  return new;
end;
$$;

revoke all on function public.sites_match_place() from public, anon, authenticated;

create trigger sites_match_place
before insert or update of place_id, project_id, organization_id on public.sites
for each row
execute function public.sites_match_place();

create or replace function public.assets_site_in_place()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  site_place uuid;
begin
  if new.site_id is null then
    return new;
  end if;
  select sites.place_id into site_place
  from public.sites
  where sites.id = new.site_id;
  if site_place is null or site_place is distinct from new.place_id then
    raise exception 'site_not_found';
  end if;
  return new;
end;
$$;

revoke all on function public.assets_site_in_place() from public, anon, authenticated;

create trigger assets_site_in_place
before insert or update of site_id, place_id on public.assets
for each row
execute function public.assets_site_in_place();

create or replace function public.apply_extract_result(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  void_debit boolean,
  writes jsonb,
  added_facts jsonb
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
  target_job_id uuid;
  target_org uuid;
  target_stage text;
  target_status text;
  target_charge numeric;
  target_episode_id uuid;
  target_extract_kind text;
  episode_row_id uuid;
  episode_org uuid;
  locked_at timestamptz;
  target_project_id uuid;
  write_index integer;
  write_item jsonb;
  write_action text;
  write_kind text;
  stored_name text;
  parsed_asset_id uuid;
  resolved_id uuid;
  role_text text;
  appearance_text text;
  styling_text text;
  location_text text;
  time_text text;
  description_text text;
  lighting_text text;
  type_text text;
  rank_text text;
  replacement_facts jsonb;
  fact_index integer;
  fact_item jsonb;
  fact_kind text;
  fact_subject text;
  fact_statement text;
  place_name text;
  place_light text;
  place_ground text;
  place_movement text;
  place_distinguish text;
  resolved_place uuid;
  site_name text;
  site_kind text;
  site_materials text;
  site_condition text;
  resolved_site uuid;
  has_side boolean;
  raw_side text;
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
    jobs.id,
    jobs.organization_id,
    jobs.stage,
    jobs.status,
    jobs.credit_charge,
    jobs.episode_id,
    jobs.extract_kind
  into
    target_job_id,
    target_org,
    target_stage,
    target_status,
    target_charge,
    target_episode_id,
    target_extract_kind
  from public.jobs
  where jobs.id = apply_extract_result.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'extract'
     or target_extract_kind is null
     or target_status not in ('queued', 'running', 'recoverable')
     or target_episode_id is null then
    raise exception 'job_not_found';
  end if;

  if apply_extract_result.status = 'succeeded' then
    if apply_extract_result.provider_billed is distinct from true
       or apply_extract_result.amount_usd is null
       or target_charge <= apply_extract_result.amount_usd then
      raise exception 'below_cost';
    end if;

    select episodes.id, episodes.organization_id, episodes.script_locked_at, seasons.project_id
      into episode_row_id, episode_org, locked_at, target_project_id
    from public.episodes
    join public.seasons on seasons.id = episodes.season_id
    where episodes.id = target_episode_id
    for update of episodes;

    if episode_row_id is null or episode_org is distinct from caller_org or target_project_id is null then
      raise exception 'episode_not_found';
    end if;

    if locked_at is null then
      raise exception 'script_unlocked';
    end if;

    if jsonb_typeof(apply_extract_result.writes) is distinct from 'array'
       or jsonb_typeof(apply_extract_result.added_facts) is distinct from 'array' then
      raise exception 'invalid_kind';
    end if;

    for write_index in 0 .. jsonb_array_length(apply_extract_result.writes) - 1 loop
      write_item := apply_extract_result.writes -> write_index;
      resolved_id := null;
      parsed_asset_id := null;
      replacement_facts := null;
      resolved_place := null;
      place_name := '';
      site_name := '';
      resolved_site := null;
      has_side := false;
      raw_side := '';

      if jsonb_typeof(write_item) is distinct from 'object'
         or jsonb_typeof(write_item->'facts') is distinct from 'object' then
        raise exception 'invalid_kind';
      end if;

      write_action := btrim(coalesce(write_item->>'action', ''));
      write_kind := btrim(coalesce(write_item->>'kind', ''));
      if write_action not in ('insert', 'update') or write_kind is distinct from target_extract_kind then
        raise exception 'invalid_kind';
      end if;

      if nullif(write_item->>'assetId', '') is null then
        parsed_asset_id := null;
      else
        parsed_asset_id := (write_item->>'assetId')::uuid;
      end if;

      if write_action = 'insert' and parsed_asset_id is not null then
        raise exception 'invalid_kind';
      end if;
      if write_action = 'update' and parsed_asset_id is null then
        raise exception 'invalid_kind';
      end if;

      stored_name := btrim(coalesce(write_item->>'name', ''));
      if write_kind in ('character', 'prop') and stored_name ~ ' \([^()]*\)$' then
        stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
      end if;
      if stored_name = '' then
        raise exception 'invalid_kind';
      end if;

      if write_kind = 'character' then
        role_text := btrim(write_item->'facts'->>'role');
        appearance_text := btrim(write_item->'facts'->>'appearance');
        styling_text := btrim(write_item->'facts'->>'styling');
        if role_text is null or role_text not in ('protagonist', 'supporting', 'extra')
           or appearance_text is null or appearance_text = ''
           or styling_text is null or styling_text = '' then
          raise exception 'invalid_kind';
        end if;
        replacement_facts := jsonb_build_object(
          'role', role_text,
          'appearance', appearance_text,
          'styling', styling_text
        );
      elsif write_kind = 'scene' then
        location_text := btrim(write_item->'facts'->>'location');
        time_text := btrim(write_item->'facts'->>'time');
        description_text := btrim(write_item->'facts'->>'description');
        lighting_text := btrim(write_item->'facts'->>'lighting');
        if location_text is null or location_text = ''
           or time_text is null or time_text = ''
           or description_text is null or description_text = ''
           or lighting_text is null or lighting_text = '' then
          raise exception 'invalid_kind';
        end if;
        replacement_facts := jsonb_build_object(
          'location', location_text,
          'time', time_text,
          'description', description_text,
          'lighting', lighting_text
        );
      else
        type_text := btrim(write_item->'facts'->>'type');
        description_text := btrim(write_item->'facts'->>'description');
        rank_text := btrim(write_item->'facts'->>'rank');
        if type_text is null or type_text = ''
           or description_text is null or description_text = ''
           or rank_text is null or rank_text !~ '^[1-9][0-9]*$' then
          raise exception 'invalid_kind';
        end if;
        replacement_facts := jsonb_build_object(
          'type', type_text,
          'description', description_text,
          'rank', rank_text
        );
      end if;

      if write_kind = 'scene' then
        place_name := btrim(coalesce(write_item->'facts'->>'place', ''));
        place_light := btrim(coalesce(write_item->'facts'->>'light', ''));
        place_ground := btrim(coalesce(write_item->'facts'->>'ground', ''));
        place_movement := btrim(coalesce(write_item->'facts'->>'movement', ''));
        place_distinguish := btrim(coalesce(write_item->'facts'->>'distinguish', ''));
        if place_name = '' then
          raise exception 'invalid_kind';
        end if;
        if lower(place_name) <> 'unplaced' then
          if place_light = '' or place_ground = '' or place_movement = '' or place_distinguish = '' then
            raise exception 'invalid_kind';
          end if;
          insert into public.places (
            project_id,
            organization_id,
            name,
            light,
            ground,
            movement,
            distinguish
          )
          values (
            target_project_id,
            caller_org,
            place_name,
            place_light,
            place_ground,
            place_movement,
            place_distinguish
          )
          on conflict (project_id, (lower(name))) do nothing;
          select places.id into resolved_place
          from public.places
          where places.project_id = target_project_id
            and places.organization_id = caller_org
            and lower(places.name) = lower(place_name);
          if resolved_place is null then
            raise exception 'invalid_kind';
          end if;
        end if;
        site_name := btrim(coalesce(write_item->'facts'->>'site', ''));
        site_kind := lower(btrim(coalesce(write_item->'facts'->>'kind', '')));
        site_materials := btrim(coalesce(write_item->'facts'->>'materials', ''));
        site_condition := btrim(coalesce(write_item->'facts'->>'condition', ''));
        has_side := jsonb_exists(write_item->'facts', 'side');
        raw_side := lower(btrim(coalesce(write_item->'facts'->>'side', '')));
        if has_side and raw_side <> '' and raw_side not in ('interior', 'exterior') then
          raise exception 'invalid_kind';
        end if;
        if resolved_place is not null and site_name <> '' then
          if site_kind not in ('home', 'public')
             or site_materials = ''
             or site_condition = '' then
            raise exception 'invalid_kind';
          end if;
          insert into public.sites (
            place_id,
            project_id,
            organization_id,
            name,
            kind,
            materials,
            condition
          )
          values (
            resolved_place,
            target_project_id,
            caller_org,
            site_name,
            site_kind,
            site_materials,
            site_condition
          )
          on conflict (place_id, (lower(name))) do nothing;
          select sites.id into resolved_site
          from public.sites
          where sites.place_id = resolved_place
            and sites.project_id = target_project_id
            and sites.organization_id = caller_org
            and lower(sites.name) = lower(site_name);
          if resolved_site is null then
            raise exception 'invalid_kind';
          end if;
        end if;
      end if;

      if write_action = 'update' then
        if write_kind = 'scene' then
          update public.assets
          set facts = jsonb_set(
            jsonb_set(assets.facts, '{description}', to_jsonb(description_text), true),
            '{lighting}',
            to_jsonb(lighting_text),
            true
          ),
          place_id = case
            when lower(place_name) = 'unplaced' then assets.place_id
            else resolved_place
          end,
          site_id = case
            when lower(place_name) = 'unplaced' or site_name = '' then assets.site_id
            else resolved_site
          end,
          side = case
            when has_side and raw_side in ('interior', 'exterior') then raw_side
            when has_side then null
            else assets.side
          end
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
          returning assets.id into resolved_id;
        else
          update public.assets
          set name = stored_name,
              facts = replacement_facts
          where assets.id = parsed_asset_id
            and assets.project_id = target_project_id
            and assets.organization_id = caller_org
            and assets.kind = write_kind
            and assets.deleted_at is null
          returning assets.id into resolved_id;
        end if;
        if resolved_id is null then
          raise exception 'invalid_kind';
        end if;
      else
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
            write_kind,
            stored_name,
            replacement_facts,
            '',
            false,
            null,
            null,
            null,
            case
              when write_kind = 'scene' and lower(place_name) <> 'unplaced' then resolved_place
              else null
            end,
            case
              when write_kind = 'scene' and lower(place_name) <> 'unplaced' and site_name <> '' then resolved_site
              else null
            end,
            case
              when write_kind = 'scene' and has_side and raw_side in ('interior', 'exterior') then raw_side
              else null
            end
          )
          returning id into resolved_id;
        exception
          when unique_violation then
            if write_kind = 'scene' then
              update public.assets
              set facts = jsonb_set(
                jsonb_set(assets.facts, '{description}', to_jsonb(description_text), true),
                '{lighting}',
                to_jsonb(lighting_text),
                true
              ),
              place_id = case
                when lower(place_name) = 'unplaced' then assets.place_id
                else resolved_place
              end,
              site_id = case
                when lower(place_name) = 'unplaced' or site_name = '' then assets.site_id
                else resolved_site
              end,
              side = case
                when has_side and raw_side in ('interior', 'exterior') then raw_side
                when has_side then null
                else assets.side
              end
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
              returning assets.id into resolved_id;
            else
              update public.assets
              set name = stored_name,
                  facts = replacement_facts
              where assets.project_id = target_project_id
                and assets.organization_id = caller_org
                and assets.kind = write_kind
                and assets.name = stored_name
                and assets.deleted_at is null
              returning assets.id into resolved_id;
            end if;
            if resolved_id is null then
              raise exception 'invalid_kind';
            end if;
        end;
      end if;

      insert into public.episode_assets (episode_id, asset_id, organization_id)
      values (target_episode_id, resolved_id, caller_org)
      on conflict (episode_id, asset_id) do nothing;
    end loop;

    for fact_index in 0 .. jsonb_array_length(apply_extract_result.added_facts) - 1 loop
      fact_item := apply_extract_result.added_facts -> fact_index;
      if jsonb_typeof(fact_item) is distinct from 'object' then
        raise exception 'invalid_kind';
      end if;
      fact_kind := btrim(coalesce(fact_item->>'kind', ''));
      fact_subject := btrim(coalesce(fact_item->>'subject', ''));
      fact_statement := btrim(coalesce(fact_item->>'statement', ''));
      if fact_kind not in ('wardrobe', 'prop') or fact_subject = '' or fact_statement = '' then
        raise exception 'invalid_kind';
      end if;
      if not exists (
        select 1
        from public.facts
        where facts.episode_id = target_episode_id
          and facts.organization_id = caller_org
          and facts.kind = fact_kind
          and facts.subject = fact_subject
          and facts.still_true
      ) then
        insert into public.facts (
          episode_id,
          organization_id,
          kind,
          subject,
          statement,
          still_true,
          source_episode_id
        )
        values (
          target_episode_id,
          caller_org,
          fact_kind,
          fact_subject,
          fact_statement,
          true,
          target_episode_id
        );
      end if;
    end loop;
  end if;

  update public.jobs
  set
    status = apply_extract_result.status,
    amount_usd = apply_extract_result.amount_usd,
    provider_billed = apply_extract_result.provider_billed,
    failure_code = apply_extract_result.failure_code,
    failure_reason = apply_extract_result.failure_reason,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_extract_result.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;


revoke all on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.apply_extract_result(uuid, text, numeric, boolean, text, text, boolean, jsonb, jsonb) to authenticated;

create function public.save_scene_site(
  project_id uuid,
  episode_id uuid,
  asset_id uuid,
  site_id uuid,
  side text,
  materials text,
  condition text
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
  episode_project_id uuid;
  found_asset uuid;
  asset_place uuid;
  found_site uuid;
  requested_side text := lower(btrim(coalesce(save_scene_site.side, '')));
  requested_materials text := btrim(coalesce(save_scene_site.materials, ''));
  requested_condition text := btrim(coalesce(save_scene_site.condition, ''));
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

  if requested_side not in ('interior', 'exterior')
     or requested_materials = ''
     or requested_condition = '' then
    raise exception 'blank_site';
  end if;

  select episodes.id, seasons.project_id
    into episode_row_id, episode_project_id
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where episodes.id = save_scene_site.episode_id
    and episodes.organization_id = caller_org;

  if episode_row_id is null or episode_project_id is distinct from save_scene_site.project_id then
    raise exception 'episode_not_found';
  end if;

  select assets.id, assets.place_id
    into found_asset, asset_place
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = episode_row_id
  where assets.id = save_scene_site.asset_id
    and assets.project_id = save_scene_site.project_id
    and assets.organization_id = caller_org
    and assets.kind = 'scene'
    and assets.deleted_at is null
  for update;

  if found_asset is null or asset_place is null then
    raise exception 'asset_not_found';
  end if;

  select sites.id into found_site
  from public.sites
  where sites.id = save_scene_site.site_id
    and sites.place_id = asset_place
    and sites.project_id = save_scene_site.project_id
    and sites.organization_id = caller_org;

  if found_site is null then
    raise exception 'site_not_found';
  end if;

  update public.sites
  set
    materials = requested_materials,
    condition = requested_condition
  where sites.id = found_site;

  update public.assets
  set
    site_id = found_site,
    side = requested_side
  where assets.id = found_asset;

  return found_asset;
end;
$$;

revoke all on function public.save_scene_site(uuid, uuid, uuid, uuid, text, text, text) from public, anon, authenticated, service_role;

grant execute on function public.save_scene_site(uuid, uuid, uuid, uuid, text, text, text) to authenticated;
