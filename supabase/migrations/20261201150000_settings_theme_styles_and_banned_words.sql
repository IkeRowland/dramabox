alter table memberships
  add column theme text not null default 'system'
  check (theme in ('light', 'dark', 'system'));

alter table visual_styles
  add column position integer,
  add column retired_at timestamptz;

with ranked as (
  select id, row_number() over (partition by organization_id order by id) as position
  from visual_styles
)
update visual_styles as style
set position = ranked.position
from ranked
where style.id = ranked.id;

alter table visual_styles
  add constraint visual_styles_active_position
  check (
    (retired_at is null and position is not null and position > 0)
    or
    (retired_at is not null and position is null)
  );

create unique index visual_styles_active_position_key
  on visual_styles (organization_id, position)
  where retired_at is null;

create table banned_words (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  word text not null,
  replacement text
);

create unique index banned_words_organization_word
  on banned_words (organization_id, word);

alter table banned_words enable row level security;

revoke all on table banned_words from public, anon, authenticated;
grant select on table banned_words to authenticated;

create policy banned_words_select_authenticated
on banned_words
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create or replace function public.set_member_theme(theme text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  requested_theme text := set_member_theme.theme;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_theme is distinct from 'light'
     and requested_theme is distinct from 'dark'
     and requested_theme is distinct from 'system' then
    raise exception 'invalid_theme';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  update public.memberships
  set theme = requested_theme
  where memberships.user_id = caller_id;
end;
$$;

revoke all on function public.set_member_theme(text) from public, anon, authenticated, service_role;
grant execute on function public.set_member_theme(text) to authenticated;

create or replace function public.add_visual_style(name text, prompt_fragment text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(add_visual_style.name);
  requested_fragment text := btrim(add_visual_style.prompt_fragment);
  next_position integer;
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_visual_style';
  end if;

  if requested_fragment is null or requested_fragment = '' then
    raise exception 'blank_prompt_fragment';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_org::text, 0));

  select coalesce(max(visual_styles.position), 0) + 1
    into next_position
  from public.visual_styles
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null;

  insert into public.visual_styles (
    organization_id,
    name,
    prompt_fragment,
    position,
    retired_at
  )
  values (
    caller_org,
    requested_name,
    requested_fragment,
    next_position,
    null
  )
  returning id into created_id;

  return created_id;
end;
$$;

revoke all on function public.add_visual_style(text, text) from public, anon, authenticated, service_role;
grant execute on function public.add_visual_style(text, text) to authenticated;

create or replace function public.update_visual_style(
  style_id uuid,
  name text,
  prompt_fragment text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(update_visual_style.name);
  requested_fragment text := btrim(update_visual_style.prompt_fragment);
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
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

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_visual_style';
  end if;

  if requested_fragment is null or requested_fragment = '' then
    raise exception 'blank_prompt_fragment';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = update_visual_style.style_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  update public.visual_styles
  set name = requested_name,
      prompt_fragment = requested_fragment
  where visual_styles.id = target_id;
end;
$$;

revoke all on function public.update_visual_style(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_visual_style(uuid, text, text) to authenticated;

create or replace function public.move_visual_style(style_id uuid, direction text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_direction text := move_visual_style.direction;
  target_id uuid;
  target_org uuid;
  target_position integer;
  target_retired timestamptz;
  neighbor_id uuid;
  neighbor_position integer;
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

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  if requested_direction is distinct from 'up'
     and requested_direction is distinct from 'down' then
    raise exception 'invalid_direction';
  end if;

  select
    visual_styles.id,
    visual_styles.organization_id,
    visual_styles.position,
    visual_styles.retired_at
    into target_id, target_org, target_position, target_retired
  from public.visual_styles
  where visual_styles.id = move_visual_style.style_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  if requested_direction = 'up' then
    select visual_styles.id, visual_styles.position
      into neighbor_id, neighbor_position
    from public.visual_styles
    where visual_styles.organization_id = caller_org
      and visual_styles.retired_at is null
      and visual_styles.position < target_position
    order by visual_styles.position desc
    limit 1;
  else
    select visual_styles.id, visual_styles.position
      into neighbor_id, neighbor_position
    from public.visual_styles
    where visual_styles.organization_id = caller_org
      and visual_styles.retired_at is null
      and visual_styles.position > target_position
    order by visual_styles.position asc
    limit 1;
  end if;

  if neighbor_id is null then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_org::text, 0));

  -- The active-position check rejects a negative value, and that check cannot
  -- be deferred. Drop it for this transaction, park one row, then restore it.
  alter table public.visual_styles drop constraint visual_styles_active_position;

  update public.visual_styles
  set position = -1
  where visual_styles.id = target_id;

  update public.visual_styles
  set position = target_position
  where visual_styles.id = neighbor_id;

  update public.visual_styles
  set position = neighbor_position
  where visual_styles.id = target_id;

  alter table public.visual_styles
    add constraint visual_styles_active_position
    check (
      (retired_at is null and position is not null and position > 0)
      or
      (retired_at is not null and position is null)
    );
end;
$$;

revoke all on function public.move_visual_style(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.move_visual_style(uuid, text) to authenticated;

create or replace function public.retire_visual_style(style_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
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

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = retire_visual_style.style_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_org::text, 0));

  update public.visual_styles
  set retired_at = now(),
      position = null
  where visual_styles.id = target_id;

  alter table public.visual_styles drop constraint visual_styles_active_position;

  with ranked as (
    select visual_styles.id, row_number() over (order by visual_styles.position) as rn
    from public.visual_styles
    where visual_styles.organization_id = caller_org
      and visual_styles.retired_at is null
  )
  update public.visual_styles as style
  set position = -ranked.rn
  from ranked
  where style.id = ranked.id;

  update public.visual_styles
  set position = -position
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null
    and visual_styles.position < 0;

  alter table public.visual_styles
    add constraint visual_styles_active_position
    check (
      (retired_at is null and position is not null and position > 0)
      or
      (retired_at is not null and position is null)
    );
end;
$$;

revoke all on function public.retire_visual_style(uuid) from public, anon, authenticated, service_role;
grant execute on function public.retire_visual_style(uuid) to authenticated;

create or replace function public.add_banned_word(word text, replacement text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_word text := btrim(add_banned_word.word);
  requested_replacement text := nullif(btrim(coalesce(add_banned_word.replacement, '')), '');
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_word is null or requested_word = '' then
    raise exception 'blank_banned_word';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  begin
    insert into public.banned_words (organization_id, word, replacement)
    values (caller_org, requested_word, requested_replacement);
  exception
    when unique_violation then
      raise exception 'duplicate_banned_word';
  end;
end;
$$;

revoke all on function public.add_banned_word(text, text) from public, anon, authenticated, service_role;
grant execute on function public.add_banned_word(text, text) to authenticated;

create or replace function public.remove_banned_word(word_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  deleted_count integer;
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

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  delete from public.banned_words
  where banned_words.id = remove_banned_word.word_id
    and banned_words.organization_id = caller_org;

  get diagnostics deleted_count = row_count;

  if deleted_count <> 1 then
    raise exception 'forbidden';
  end if;
end;
$$;

revoke all on function public.remove_banned_word(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_banned_word(uuid) to authenticated;

create or replace function public.create_project(
  name text,
  aspect_ratio text,
  visual_style_name text,
  prompt_fragment text,
  genre text default null,
  logline text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_name text := btrim(create_project.name);
  requested_ratio text := create_project.aspect_ratio;
  requested_style_name text := btrim(create_project.visual_style_name);
  requested_fragment text := btrim(create_project.prompt_fragment);
  requested_genre text := nullif(btrim(coalesce(create_project.genre, '')), '');
  requested_logline text := nullif(btrim(coalesce(create_project.logline, '')), '');
  membership_count integer;
  caller_org uuid;
  created_style_id uuid;
  created_project_id uuid;
  created_season_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  if requested_style_name is null or requested_style_name = '' then
    raise exception 'blank_visual_style';
  end if;

  if requested_fragment is null or requested_fragment = '' then
    raise exception 'blank_prompt_fragment';
  end if;

  if requested_ratio is distinct from '16:9' and requested_ratio is distinct from '9:16' then
    raise exception 'invalid_aspect_ratio';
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

  insert into public.visual_styles (
    organization_id,
    name,
    prompt_fragment,
    position,
    retired_at
  )
  values (
    caller_org,
    requested_style_name,
    requested_fragment,
    coalesce(
      (
        select max(visual_styles.position)
        from public.visual_styles
        where visual_styles.organization_id = caller_org
          and visual_styles.retired_at is null
      ),
      0
    ) + 1,
    null
  )
  returning id into created_style_id;

  insert into public.projects (
    organization_id,
    name,
    genre,
    logline,
    cover_path,
    aspect_ratio,
    visual_style_id,
    prompt_pack_id
  )
  values (
    caller_org,
    requested_name,
    requested_genre,
    requested_logline,
    null,
    requested_ratio,
    created_style_id,
    null
  )
  returning id into created_project_id;

  insert into public.seasons (project_id, organization_id, position, boundary)
  values (created_project_id, caller_org, 1, '')
  returning id into created_season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (created_season_id, caller_org, 1, 'Episode 1');

  return created_project_id;
end;
$$;

revoke all on function public.create_project(text, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(text, text, text, text, text, text) to authenticated;
