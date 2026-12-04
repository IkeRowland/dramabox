alter table public.facts
  add column from_scene text not null default 'S01',
  add column until_scene text;

alter table public.facts
  add constraint facts_from_scene_shape check (from_scene ~ '^S[0-9]+[A-Z]?$'),
  add constraint facts_until_scene_shape check (until_scene is null or until_scene ~ '^S[0-9]+[A-Z]?$');

update public.facts
set until_scene = 'S01'
where still_true is false;

alter table public.facts
  add constraint facts_still_true_is_open_span check (still_true = (until_scene is null));

create function public.scene_number_rank(scene text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  body text;
  digits text;
  suffix text;
begin
  if scene is null or scene !~ '^S[0-9]+[A-Z]?$' then
    return null;
  end if;
  body := substring(scene from 2);
  if body ~ '[A-Z]$' then
    suffix := right(body, 1);
    digits := left(body, length(body) - 1);
    return digits::integer * 100 + ascii(suffix) - ascii('A') + 1;
  end if;
  return body::integer * 100;
end;
$$;

revoke all on function public.scene_number_rank(text) from public, anon, authenticated;

drop function public.save_episode_fact(uuid, uuid, text, text, text, boolean);

create function public.save_episode_fact(
  episode_id uuid,
  fact_id uuid,
  kind text,
  subject text,
  statement text,
  still_true boolean,
  from_scene text default null,
  until_scene text default null
)
returns jsonb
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
  trimmed_subject text;
  trimmed_statement text;
  trimmed_from text;
  trimmed_until text;
  stored_id uuid;
  stored_episode_id uuid;
  stored_kind text;
  stored_subject text;
  stored_statement text;
  stored_still_true boolean;
  stored_source_episode_id uuid;
  stored_from_scene text;
  stored_until_scene text;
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
  where episodes.id = save_episode_fact.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  trimmed_subject := btrim(save_episode_fact.subject);
  trimmed_statement := btrim(save_episode_fact.statement);

  if trimmed_subject is null
     or trimmed_subject = ''
     or trimmed_statement is null
     or trimmed_statement = ''
     or save_episode_fact.kind is null
     or save_episode_fact.kind not in ('motive', 'wardrobe', 'prop', 'event')
     or save_episode_fact.still_true is null then
    raise exception 'invalid_fact';
  end if;

  trimmed_from := btrim(coalesce(save_episode_fact.from_scene, ''));
  if trimmed_from = '' then
    trimmed_from := 'S01';
  end if;
  if trimmed_from !~ '^S[0-9]+[A-Z]?$' then
    raise exception 'invalid_fact';
  end if;

  if save_episode_fact.until_scene is null then
    if save_episode_fact.still_true then
      trimmed_until := null;
    else
      trimmed_until := trimmed_from;
    end if;
  else
    trimmed_until := nullif(btrim(save_episode_fact.until_scene), '');
    if trimmed_until is not null and trimmed_until !~ '^S[0-9]+[A-Z]?$' then
      raise exception 'invalid_fact';
    end if;
    if save_episode_fact.still_true is distinct from (trimmed_until is null) then
      raise exception 'invalid_fact';
    end if;
  end if;

  if save_episode_fact.fact_id is null then
    update public.facts
    set
      until_scene = trimmed_from,
      still_true = false
    where facts.episode_id = target_id
      and facts.organization_id = caller_org
      and facts.kind = save_episode_fact.kind
      and facts.subject = trimmed_subject
      and facts.until_scene is null
      and public.scene_number_rank(facts.from_scene) <= public.scene_number_rank(trimmed_from);

    insert into public.facts (
      episode_id,
      organization_id,
      kind,
      subject,
      statement,
      still_true,
      source_episode_id,
      from_scene,
      until_scene
    ) values (
      target_id,
      caller_org,
      save_episode_fact.kind,
      trimmed_subject,
      trimmed_statement,
      trimmed_until is null,
      target_id,
      trimmed_from,
      trimmed_until
    )
    returning
      facts.id,
      facts.episode_id,
      facts.kind,
      facts.subject,
      facts.statement,
      facts.still_true,
      facts.source_episode_id,
      facts.from_scene,
      facts.until_scene
    into
      stored_id,
      stored_episode_id,
      stored_kind,
      stored_subject,
      stored_statement,
      stored_still_true,
      stored_source_episode_id,
      stored_from_scene,
      stored_until_scene;
  else
    update public.facts
    set
      kind = save_episode_fact.kind,
      subject = trimmed_subject,
      statement = trimmed_statement,
      still_true = trimmed_until is null,
      from_scene = trimmed_from,
      until_scene = trimmed_until
    where facts.id = save_episode_fact.fact_id
      and facts.episode_id = target_id
      and facts.organization_id = caller_org
    returning
      facts.id,
      facts.episode_id,
      facts.kind,
      facts.subject,
      facts.statement,
      facts.still_true,
      facts.source_episode_id,
      facts.from_scene,
      facts.until_scene
    into
      stored_id,
      stored_episode_id,
      stored_kind,
      stored_subject,
      stored_statement,
      stored_still_true,
      stored_source_episode_id,
      stored_from_scene,
      stored_until_scene;

    if not found then
      raise exception 'fact_not_found';
    end if;
  end if;

  return jsonb_build_object(
    'id', stored_id,
    'episodeId', stored_episode_id,
    'kind', stored_kind,
    'subject', stored_subject,
    'statement', stored_statement,
    'stillTrue', stored_still_true,
    'sourceEpisodeId', stored_source_episode_id,
    'fromScene', stored_from_scene,
    'untilScene', stored_until_scene
  );
end;
$$;

revoke all on function public.save_episode_fact(uuid, uuid, text, text, text, boolean, text, text) from public, anon, authenticated, service_role;

grant execute on function public.save_episode_fact(uuid, uuid, text, text, text, boolean, text, text) to authenticated;

create or replace function public.add_episode(season_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  season_org uuid;
  season_project_id uuid;
  next_position integer;
  created_episode_id uuid;
  previous_episode_id uuid;
  carried_from_scene text;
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

  select seasons.organization_id, seasons.project_id
    into season_org, season_project_id
  from public.seasons
  where seasons.id = add_episode.season_id;

  if season_org is null or season_org is distinct from caller_org then
    raise exception 'season_not_found';
  end if;

  select coalesce(max(episodes.position), 0) + 1 into next_position
  from public.episodes
  where episodes.season_id = add_episode.season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (add_episode.season_id, caller_org, next_position, 'Episode ' || next_position::text)
  returning id into created_episode_id;

  select episodes.id
    into previous_episode_id
  from public.episodes
  where episodes.season_id = add_episode.season_id
    and episodes.organization_id = caller_org
    and episodes.position < next_position
  order by episodes.position desc
  limit 1
  for update;

  if previous_episode_id is not null then
    select (regexp_match(coalesce(episodes.script, ''), '^## (S[0-9]+[A-Z]?) \|', 'n'))[1]
      into carried_from_scene
    from public.episodes
    where episodes.id = created_episode_id;

    if carried_from_scene is null or carried_from_scene !~ '^S[0-9]+[A-Z]?$' then
      carried_from_scene := 'S01';
    end if;

    insert into public.facts (
      episode_id,
      organization_id,
      kind,
      subject,
      statement,
      still_true,
      source_episode_id,
      from_scene,
      until_scene
    )
    select
      created_episode_id,
      caller_org,
      facts.kind,
      facts.subject,
      facts.statement,
      true,
      facts.source_episode_id,
      carried_from_scene,
      null
    from public.facts
    where facts.episode_id = previous_episode_id
      and facts.organization_id = caller_org
      and facts.until_scene is null;
  end if;

  if to_regclass('public.assets') is not null
     and to_regclass('public.episode_assets') is not null then
    execute $bind$
      insert into public.episode_assets (episode_id, asset_id, organization_id)
      select distinct $1, assets.id, $2
      from public.assets
      inner join public.episode_assets as bound
        on bound.asset_id = assets.id
       and bound.organization_id = assets.organization_id
      inner join public.episodes as bound_episode
        on bound_episode.id = bound.episode_id
       and bound_episode.season_id = $3
       and bound_episode.organization_id = $2
      where assets.kind = 'character'
        and assets.sheet_approved_at is not null
        and assets.deleted_at is null
        and assets.organization_id = $2
        and assets.project_id = $4
      on conflict (episode_id, asset_id) do nothing
    $bind$
    using created_episode_id, caller_org, add_episode.season_id, season_project_id;
  end if;

  return created_episode_id;
end;
$$;

revoke all on function public.add_episode(uuid) from public, anon, authenticated, service_role;
grant execute on function public.add_episode(uuid) to authenticated;
