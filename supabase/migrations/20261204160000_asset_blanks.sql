-- Story 2.21: list the physical fields the script left open.

create table public.asset_blanks (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id) on delete cascade,
  field text not null,
  status text not null,
  decision text null,
  constraint asset_blanks_field_known check (field in ('age impression', 'hair', 'build', 'materials')),
  constraint asset_blanks_status_known check (status in ('open', 'decided')),
  constraint asset_blanks_decision_matches_status check (
    (status = 'open' and decision is null)
    or (status = 'decided' and decision is not null and btrim(decision) <> '')
  ),
  constraint asset_blanks_asset_field_unique unique (asset_id, field)
);

alter table public.asset_blanks enable row level security;

revoke all on table public.asset_blanks from public, anon, authenticated;

grant select on table public.asset_blanks to authenticated;

create policy asset_blanks_select_authenticated
on public.asset_blanks
for select
to authenticated
using (
  exists (
    select 1
    from public.assets
    where assets.id = asset_blanks.asset_id
      and assets.organization_id in (select private.caller_organization_ids())
  )
);

create or replace function public.appearance_states_field(appearance text, field text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case field
    when 'age impression' then coalesce(appearance, '') ~* '\mage impression\M|\myears old\M|\myoung\M|\melderly\M|\mmiddle-aged\M|\mteenage\M|\mteen\M|\maged\M|\mold\M|\m[0-9]{1,3}\M'
    when 'hair' then coalesce(appearance, '') ~* '\mhair\M'
    when 'build' then coalesce(appearance, '') ~* '\mbuild\M|\mphysique\M'
    else false
  end;
$$;

revoke all on function public.appearance_states_field(text, text) from public, anon, authenticated, service_role;

create or replace function public.keep_decided_appearance(target_asset uuid, appearance text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  kept text := btrim(coalesce(appearance, ''));
  line text;
begin
  for line in
    select blanks.decision
    from public.asset_blanks as blanks
    where blanks.asset_id = target_asset
      and blanks.status = 'decided'
      and blanks.field in ('age impression', 'hair', 'build')
      and blanks.decision is not null
    order by case blanks.field
      when 'age impression' then 1
      when 'hair' then 2
      when 'build' then 3
      else 4
    end
  loop
    if position(line in kept) = 0 then
      if kept = '' then
        kept := line;
      else
        kept := kept || E'\n' || line;
      end if;
    end if;
  end loop;
  return kept;
end;
$$;

revoke all on function public.keep_decided_appearance(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.sync_asset_blanks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kept text;
  stored_materials text;
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if new.deleted_at is not null then
    return new;
  end if;

  if new.kind = 'character' then
    kept := public.keep_decided_appearance(new.id, coalesce(new.facts->>'appearance', ''));
    if kept is distinct from btrim(coalesce(new.facts->>'appearance', '')) then
      update public.assets
      set facts = jsonb_set(assets.facts, '{appearance}', to_jsonb(kept), true)
      where assets.id = new.id;
    end if;
    insert into public.asset_blanks (asset_id, field, status)
    select new.id, wanted.field, 'open'
    from (values ('age impression'), ('hair'), ('build')) as wanted(field)
    where public.appearance_states_field(kept, wanted.field) is not true
    on conflict (asset_id, field) do nothing;
  elsif new.kind = 'scene' and new.site_id is not null then
    select btrim(coalesce(sites.materials, '')) into stored_materials
    from public.sites
    where sites.id = new.site_id;
    if stored_materials is null or stored_materials = '' then
      insert into public.asset_blanks (asset_id, field, status)
      values (new.id, 'materials', 'open')
      on conflict (asset_id, field) do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_asset_blanks() from public, anon, authenticated, service_role;

grant execute on function public.sync_asset_blanks() to authenticated;

create trigger assets_sync_blanks
after insert or update of facts, site_id, deleted_at on public.assets
for each row
execute function public.sync_asset_blanks();

alter table public.sites drop constraint sites_text_not_blank;

alter table public.sites add constraint sites_text_not_blank check (
  btrim(name) <> ''
  and btrim(condition) <> ''
);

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
