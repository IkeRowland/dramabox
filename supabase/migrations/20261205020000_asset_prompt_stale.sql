create or replace function public.save_library_asset(
  project_id uuid,
  episode_id uuid,
  asset_id uuid,
  kind text,
  name text,
  facts jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_project_id uuid;
  locked_at timestamptz;
  episode_trashed timestamptz;
  project_trashed timestamptz;
  write_kind text;
  stored_name text;
  stored_facts jsonb;
  target_kind text;
  target_trashed timestamptz;
  target_deleted timestamptz;
  clash_trashed timestamptz;
  saved_id uuid;
  previous_facts jsonb;
  facts_changed boolean := false;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  write_kind := save_library_asset.kind;
  if write_kind not in ('character', 'scene', 'prop') then
    raise exception 'invalid_asset';
  end if;

  if save_library_asset.facts is null or jsonb_typeof(save_library_asset.facts) is distinct from 'object' then
    raise exception 'invalid_asset';
  end if;

  select seasons.project_id, episodes.script_locked_at, episodes.trashed_at, projects.trashed_at
    into target_project_id, locked_at, episode_trashed, project_trashed
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  where episodes.id = save_library_asset.episode_id
    and episodes.organization_id = caller_org
    and seasons.organization_id = caller_org
    and projects.organization_id = caller_org
    and projects.id = save_library_asset.project_id;

  if not found or episode_trashed is not null or project_trashed is not null then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if write_kind = 'character' then
    if btrim(coalesce(save_library_asset.name, '')) = ''
       or char_length(btrim(save_library_asset.name)) > 200
       or save_library_asset.facts->>'role' not in ('protagonist', 'supporting', 'extra')
       or btrim(coalesce(save_library_asset.facts->>'appearance', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'appearance')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'styling', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'styling')) > 2000 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.name);
    if stored_name ~ ' \([^()]*\)$' then
      stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
    end if;
    stored_facts := jsonb_build_object(
      'role', save_library_asset.facts->>'role',
      'appearance', btrim(save_library_asset.facts->>'appearance'),
      'styling', btrim(save_library_asset.facts->>'styling')
    );
  elsif write_kind = 'scene' then
    if btrim(coalesce(save_library_asset.facts->>'location', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'location')) > 160
       or btrim(coalesce(save_library_asset.facts->>'time', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'time')) > 160
       or btrim(coalesce(save_library_asset.facts->>'description', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'description')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'lighting', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'lighting')) > 2000 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.facts->>'location') || ' · ' || btrim(save_library_asset.facts->>'time');
    stored_facts := jsonb_build_object(
      'location', btrim(save_library_asset.facts->>'location'),
      'time', btrim(save_library_asset.facts->>'time'),
      'description', btrim(save_library_asset.facts->>'description'),
      'lighting', btrim(save_library_asset.facts->>'lighting')
    );
  else
    if btrim(coalesce(save_library_asset.name, '')) = ''
       or char_length(btrim(save_library_asset.name)) > 200
       or btrim(coalesce(save_library_asset.facts->>'type', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'type')) > 160
       or btrim(coalesce(save_library_asset.facts->>'description', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'description')) > 2000
       or btrim(coalesce(save_library_asset.facts->>'rank', '')) = ''
       or char_length(btrim(save_library_asset.facts->>'rank')) > 40 then
      raise exception 'invalid_asset';
    end if;
    stored_name := btrim(save_library_asset.name);
    if stored_name ~ ' \([^()]*\)$' then
      stored_name := btrim(regexp_replace(stored_name, ' \([^()]*\)$', ''));
    end if;
    stored_facts := jsonb_build_object(
      'type', btrim(save_library_asset.facts->>'type'),
      'description', btrim(save_library_asset.facts->>'description'),
      'rank', btrim(save_library_asset.facts->>'rank')
    );
  end if;

  if stored_name = '' or char_length(stored_name) > 400 then
    raise exception 'invalid_asset';
  end if;

  if save_library_asset.asset_id is not null then
    select assets.kind, assets.trashed_at, assets.deleted_at, assets.facts
      into target_kind, target_trashed, target_deleted, previous_facts
    from public.assets
    where assets.id = save_library_asset.asset_id
      and assets.project_id = target_project_id
      and assets.organization_id = caller_org;

    if not found or target_deleted is not null then
      raise exception 'episode_not_found';
    end if;
    if target_trashed is not null then
      raise exception 'name_trashed';
    end if;
    if target_kind is distinct from write_kind then
      raise exception 'invalid_asset';
    end if;

    select exists (
      select 1
      from jsonb_each_text(stored_facts) as incoming(key, value)
      where coalesce(previous_facts ->> incoming.key, '') is distinct from incoming.value
    ) into facts_changed;
  end if;

  select assets.trashed_at
    into clash_trashed
  from public.assets
  where assets.project_id = target_project_id
    and assets.organization_id = caller_org
    and assets.kind = write_kind
    and assets.name = stored_name
    and assets.deleted_at is null
    and (save_library_asset.asset_id is null or assets.id <> save_library_asset.asset_id)
  order by assets.trashed_at nulls first
  limit 1;

  if found then
    if clash_trashed is null then
      raise exception 'name_taken';
    end if;
    raise exception 'name_trashed';
  end if;

  begin
    if save_library_asset.asset_id is null then
      insert into public.assets (
        project_id,
        organization_id,
        kind,
        name,
        facts,
        prompt,
        prompt_stale,
        deleted_at,
        trashed_at
      )
      values (
        target_project_id,
        caller_org,
        write_kind,
        stored_name,
        stored_facts,
        '',
        false,
        null,
        null
      )
      returning id into saved_id;
    else
      update public.assets
      set name = stored_name,
          facts = assets.facts || stored_facts,
          prompt = case when facts_changed then '' else assets.prompt end,
          prompt_stale = case when facts_changed then true else assets.prompt_stale end
      where assets.id = save_library_asset.asset_id
        and assets.project_id = target_project_id
        and assets.organization_id = caller_org
        and assets.deleted_at is null
        and assets.trashed_at is null
      returning assets.id into saved_id;

      if saved_id is null then
        raise exception 'episode_not_found';
      end if;
    end if;
  exception
    when unique_violation then
      select assets.trashed_at
        into clash_trashed
      from public.assets
      where assets.project_id = target_project_id
        and assets.organization_id = caller_org
        and assets.kind = write_kind
        and assets.name = stored_name
        and assets.deleted_at is null
        and (save_library_asset.asset_id is null or assets.id <> save_library_asset.asset_id)
      order by assets.trashed_at nulls first
      limit 1;

      if found and clash_trashed is not null then
        raise exception 'name_trashed';
      end if;
      raise exception 'name_taken';
  end;

  insert into public.episode_assets (episode_id, asset_id, organization_id)
  values (save_library_asset.episode_id, saved_id, caller_org)
  on conflict do nothing;

  return saved_id;
end;
$$;

revoke all on function public.save_library_asset(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.save_library_asset(uuid, uuid, uuid, text, text, jsonb) to authenticated;

create or replace function public.save_asset_prompt(
  project_id uuid,
  episode_id uuid,
  asset_id uuid,
  prompt text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  target_project_id uuid;
  locked_at timestamptz;
  episode_trashed timestamptz;
  project_trashed timestamptz;
  saved_id uuid;
  stored_prompt text;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  stored_prompt := btrim(coalesce(save_asset_prompt.prompt, ''));
  if stored_prompt = '' or char_length(stored_prompt) > 8000 then
    raise exception 'invalid_asset';
  end if;

  select seasons.project_id, episodes.script_locked_at, episodes.trashed_at, projects.trashed_at
    into target_project_id, locked_at, episode_trashed, project_trashed
  from public.episodes
  join public.seasons on seasons.id = episodes.season_id
  join public.projects on projects.id = seasons.project_id
  where episodes.id = save_asset_prompt.episode_id
    and episodes.organization_id = caller_org
    and seasons.organization_id = caller_org
    and projects.organization_id = caller_org
    and projects.id = save_asset_prompt.project_id;

  if not found or episode_trashed is not null or project_trashed is not null then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if not exists (
    select 1
    from public.episode_assets
    where episode_assets.episode_id = save_asset_prompt.episode_id
      and episode_assets.asset_id = save_asset_prompt.asset_id
      and episode_assets.organization_id = caller_org
  ) then
    raise exception 'episode_not_found';
  end if;

  update public.assets
  set prompt = stored_prompt,
      prompt_stale = false
  where assets.id = save_asset_prompt.asset_id
    and assets.project_id = target_project_id
    and assets.organization_id = caller_org
    and assets.deleted_at is null
    and assets.trashed_at is null
  returning assets.id into saved_id;

  if saved_id is null then
    raise exception 'episode_not_found';
  end if;

  return saved_id;
end;
$$;

revoke all on function public.save_asset_prompt(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

grant execute on function public.save_asset_prompt(uuid, uuid, uuid, text) to authenticated;
