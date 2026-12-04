import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("supabase/migrations/20261203160000_extract_assets.sql", "utf8").replace(/\r\n/g, "\n");
const start = src.indexOf("create function public.apply_extract_result");
if (start < 0) throw new Error("function not found");
let fn = src.slice(start).replace(
  "create function public.apply_extract_result",
  "create or replace function public.apply_extract_result",
);

const declared = fn.replace(
  "  fact_statement text;\nbegin",
  `  fact_statement text;
  place_name text;
  place_light text;
  place_ground text;
  place_movement text;
  place_distinguish text;
  resolved_place uuid;
begin`,
);
if (declared === fn) throw new Error("declare insert failed");
fn = declared;

const reset = fn.replace(
  `      resolved_id := null;
      parsed_asset_id := null;
      replacement_facts := null;`,
  `      resolved_id := null;
      parsed_asset_id := null;
      replacement_facts := null;
      resolved_place := null;
      place_name := '';`,
);
if (reset === fn) throw new Error("reset insert failed");
fn = reset;

const placeBlock = `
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
      end if;

`;

const marker = `      end if;

      if write_action = 'update' then`;
const marked = fn.replace(
  marker,
  `      end if;
${placeBlock}      if write_action = 'update' then`,
);
if (marked === fn) throw new Error("place block insert failed");
fn = marked;

const sceneSet = /([ ]*)set facts = jsonb_set\(\r?\n\1  jsonb_set\(assets\.facts, '\{description\}', to_jsonb\(description_text\), true\),\r?\n\1  '\{lighting\}',\r?\n\1  to_jsonb\(lighting_text\),\r?\n\1  true\r?\n\1\)/g;
const matches = fn.match(sceneSet);
if (!matches || matches.length !== 2) {
  throw new Error(`expected 2 scene updates, found ${matches?.length ?? 0}`);
}
fn = fn.replace(sceneSet, (_full, indent) => `${indent}set facts = jsonb_set(
${indent}  jsonb_set(assets.facts, '{description}', to_jsonb(description_text), true),
${indent}  '{lighting}',
${indent}  to_jsonb(lighting_text),
${indent}  true
${indent}),
${indent}place_id = case
${indent}  when lower(place_name) = 'unplaced' then assets.place_id
${indent}  else resolved_place
${indent}end`);

const insertOld = `          insert into public.assets (
            project_id,
            organization_id,
            kind,
            name,
            facts,
            prompt,
            prompt_stale,
            sheet_approved_at,
            voice_ref,
            deleted_at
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
            null
          )`;
const insertNext = `          insert into public.assets (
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
            place_id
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
            end
          )`;
if (!fn.includes(insertOld)) throw new Error("insert block missing");
fn = fn.replace(insertOld, insertNext);

const header = `create table public.places (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  light text not null,
  ground text not null,
  movement text not null,
  distinguish text not null,
  constraint places_lines_not_blank check (
    btrim(name) <> ''
    and lower(btrim(name)) <> 'unplaced'
    and btrim(light) <> ''
    and btrim(ground) <> ''
    and btrim(movement) <> ''
    and btrim(distinguish) <> ''
  )
);

create unique index places_project_lower_name_idx
  on public.places (project_id, lower(name));

create index places_organization_id_idx on public.places (organization_id);

alter table public.places enable row level security;

revoke all on table public.places from public, anon, authenticated;

grant select on table public.places to authenticated;

create policy places_select_authenticated
on public.places
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

alter table public.assets
  add column place_id uuid null references public.places (id);

alter table public.assets
  add constraint assets_place_id_scene check (place_id is null or kind = 'scene');

create index assets_place_id_idx on public.assets (place_id);

`;

const rpcs = `
create function public.assign_scene_place(project_id uuid, episode_id uuid, asset_id uuid, place_id uuid)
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
  found_place uuid;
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

  select episodes.id, seasons.project_id
    into episode_row_id, episode_project_id
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  where episodes.id = assign_scene_place.episode_id
    and episodes.organization_id = caller_org;

  if episode_row_id is null or episode_project_id is distinct from assign_scene_place.project_id then
    raise exception 'episode_not_found';
  end if;

  select assets.id into found_asset
  from public.assets
  join public.episode_assets
    on episode_assets.asset_id = assets.id
   and episode_assets.episode_id = episode_row_id
  where assets.id = assign_scene_place.asset_id
    and assets.project_id = assign_scene_place.project_id
    and assets.organization_id = caller_org
    and assets.kind = 'scene'
    and assets.deleted_at is null
  for update;

  if found_asset is null then
    raise exception 'asset_not_found';
  end if;

  select places.id into found_place
  from public.places
  where places.id = assign_scene_place.place_id
    and places.project_id = assign_scene_place.project_id
    and places.organization_id = caller_org;

  if found_place is null then
    raise exception 'place_not_found';
  end if;

  update public.assets
  set place_id = found_place
  where assets.id = found_asset;

  return found_asset;
end;
$$;

revoke all on function public.assign_scene_place(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.assign_scene_place(uuid, uuid, uuid, uuid) to authenticated;

create function public.update_place_lines(
  project_id uuid,
  place_id uuid,
  light text,
  ground text,
  movement text,
  distinguish text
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
  requested_light text := btrim(coalesce(update_place_lines.light, ''));
  requested_ground text := btrim(coalesce(update_place_lines.ground, ''));
  requested_movement text := btrim(coalesce(update_place_lines.movement, ''));
  requested_distinguish text := btrim(coalesce(update_place_lines.distinguish, ''));
  found_place uuid;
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

  if requested_light = '' or requested_ground = '' or requested_movement = '' or requested_distinguish = '' then
    raise exception 'blank_place';
  end if;

  update public.places
  set
    light = requested_light,
    ground = requested_ground,
    movement = requested_movement,
    distinguish = requested_distinguish
  where places.id = update_place_lines.place_id
    and places.project_id = update_place_lines.project_id
    and places.organization_id = caller_org
  returning places.id into found_place;

  if found_place is null then
    raise exception 'place_not_found';
  end if;

  return found_place;
end;
$$;

revoke all on function public.update_place_lines(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;

grant execute on function public.update_place_lines(uuid, uuid, text, text, text, text) to authenticated;
`;

writeFileSync(
  "supabase/migrations/20261204030000_file_scene_under_city.sql",
  `${header}${fn.trim()}\n${rpcs}`,
);
console.log("wrote migration", fn.length);
