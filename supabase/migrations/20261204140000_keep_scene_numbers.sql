create or replace function public.script_without_omitted(script_text text)
returns text
language plpgsql
immutable
security invoker
set search_path = public
as $$
declare
  line text;
  heading text[];
  skipping boolean := false;
  kept text := '';
  started boolean := false;
  changed boolean := false;
begin
  if script_text is null then
    return null;
  end if;

  for line in
    select unnest(
      string_to_array(
        replace(replace(script_text, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
        chr(10)
      )
    )
  loop
    heading := regexp_match(btrim(line), '^## (S[0-9]+[A-Z]?) \| (.*)$');
    if heading is not null then
      skipping := btrim(heading[2]) = 'OMITTED';
      if skipping then
        changed := true;
        continue;
      end if;
    end if;
    if skipping then
      changed := true;
      continue;
    end if;
    if not started then
      kept := line;
      started := true;
    else
      kept := kept || chr(10) || line;
    end if;
  end loop;

  if not changed then
    return script_text;
  end if;
  return kept;
end;
$$;

revoke all on function public.script_without_omitted(text) from public, anon, authenticated, service_role;

create or replace function public.assert_scene_numbers(
  episode_id uuid,
  script_text text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  heading record;
  prior record;
  seen text[] := '{}'::text[];
  owners jsonb := '{}'::jsonb;
  slugs jsonb := '{}'::jsonb;
  required text[] := '{}'::text[];
  scene_number text;
begin
  for heading in
    select headings.scene_number, headings.slug
    from public.scene_headings(assert_scene_numbers.script_text) as headings
    order by headings.ordinality
  loop
    if heading.scene_number = any(seen) then
      raise exception 'scene_number_used';
    end if;
    seen := array_append(seen, heading.scene_number);
  end loop;

  select coalesce(array_agg(distinct numbers.scene_number), '{}'::text[])
    into required
  from public.script_revisions as revisions
  cross join lateral unnest(revisions.scene_numbers) as numbers(scene_number)
  where revisions.episode_id = assert_scene_numbers.episode_id;

  for prior in
    select revisions.body as body
    from public.script_revisions as revisions
    where revisions.episode_id = assert_scene_numbers.episode_id
    order by revisions.locked_at asc, revisions.id asc
  loop
    for heading in
      select headings.scene_number, headings.slug
      from public.scene_headings(prior.body) as headings
      order by headings.ordinality
    loop
      if not (heading.scene_number = any(required)) then
        required := array_append(required, heading.scene_number);
      end if;
      if heading.slug is distinct from 'OMITTED' and not (owners ? heading.scene_number) then
        owners := owners || jsonb_build_object(heading.scene_number, heading.slug);
      end if;
      if heading.slug is distinct from 'OMITTED' and not (slugs ? heading.slug) then
        slugs := slugs || jsonb_build_object(heading.slug, heading.scene_number);
      end if;
    end loop;
  end loop;

  for heading in
    select headings.scene_number, headings.slug
    from public.scene_headings(assert_scene_numbers.script_text) as headings
    order by headings.ordinality
  loop
    if heading.slug is distinct from 'OMITTED' then
      if owners ? heading.scene_number
         and (owners ->> heading.scene_number) is distinct from heading.slug then
        raise exception 'scene_number_used';
      end if;
      if slugs ? heading.slug
         and (slugs ->> heading.slug) is distinct from heading.scene_number then
        raise exception 'scene_number_used';
      end if;
    end if;
  end loop;

  if required is not null then
    foreach scene_number in array required loop
      if scene_number is null or btrim(scene_number) = '' then
        continue;
      end if;
      if not (scene_number = any(seen)) then
        raise exception 'scene_number_used';
      end if;
    end loop;
  end if;
end;
$$;

revoke all on function public.assert_scene_numbers(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.episodes_guard_scene_numbers()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.script is distinct from old.script then
    perform public.assert_scene_numbers(new.id, new.script);
  end if;
  return new;
end;
$$;

revoke all on function public.episodes_guard_scene_numbers() from public, anon, authenticated, service_role;

drop trigger if exists episodes_guard_scene_numbers on public.episodes;

create trigger episodes_guard_scene_numbers
before update of script on public.episodes
for each row
execute function public.episodes_guard_scene_numbers();

create or replace function public.jobs_record_script_revision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.stage in ('extract', 'storyboard') and new.episode_id is not null then
    select episodes.script_revision_id
      into new.script_revision_id
    from public.episodes
    where episodes.id = new.episode_id;
  end if;
  return new;
end;
$$;

revoke all on function public.jobs_record_script_revision() from public, anon, authenticated, service_role;

drop trigger if exists jobs_record_script_revision on public.jobs;

create trigger jobs_record_script_revision
before insert on public.jobs
for each row
execute function public.jobs_record_script_revision();

create or replace function public.lock_episode_script(
  episode_id uuid,
  confirm_repeat boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  target_season uuid;
  target_position integer;
  target_script text;
  locked_at timestamptz;
  target_status text;
  previous_script text;
  flagged text;
  parsed_numbers text[];
  revision_id uuid;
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
    episodes.id,
    episodes.organization_id,
    episodes.season_id,
    episodes.position,
    episodes.script,
    episodes.script_locked_at,
    episodes.status
  into
    target_id,
    target_org,
    target_season,
    target_position,
    target_script,
    locked_at,
    target_status
  from public.episodes
  where episodes.id = lock_episode_script.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if btrim(target_script) = '' then
    raise exception 'script_empty';
  end if;

  if locked_at is not null then
    return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
  end if;

  select episodes.script
    into previous_script
  from public.episodes
  where episodes.season_id = target_season
    and episodes.organization_id = caller_org
    and episodes.position < target_position
    and episodes.script_locked_at is not null
  order by episodes.position desc
  limit 1;

  if lock_episode_script.confirm_repeat is distinct from true and previous_script is not null then
    select current_lines.mechanism
      into flagged
    from (
      select
        btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) as mechanism,
        lines.ordinality
      from unnest(
        string_to_array(
          replace(replace(target_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) with ordinality as lines(line, ordinality)
      where starts_with(btrim(lines.line), 'Reversal: ')
        and btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) <> ''
    ) as current_lines
    where current_lines.mechanism in (
      select btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1))
      from unnest(
        string_to_array(
          replace(replace(previous_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) as previous_lines(line)
      where starts_with(btrim(previous_lines.line), 'Reversal: ')
        and btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1)) <> ''
    )
    order by current_lines.ordinality
    limit 1;
  end if;

  if flagged is not null then
    raise exception using message = 'reversal_repeat' || chr(10) || flagged;
  end if;

  perform public.assert_scene_numbers(target_id, target_script);

  update public.episodes
  set
    script_locked_at = now(),
    status = 'locked'
  where episodes.id = target_id
  returning episodes.script_locked_at, episodes.status
  into locked_at, target_status;

  select coalesce(array_agg(headings.scene_number order by headings.ordinality), '{}'::text[])
    into parsed_numbers
  from public.scene_headings(target_script) as headings;

  insert into public.script_revisions (
    episode_id,
    organization_id,
    locked_at,
    body,
    scene_numbers
  )
  values (
    target_id,
    caller_org,
    locked_at,
    target_script,
    parsed_numbers
  )
  returning id into revision_id;

  update public.episodes
  set script_revision_id = revision_id
  where episodes.id = target_id;

  return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
end;
$function$;


create or replace function public.enqueue_extract(episode_id uuid, kind text)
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
  current_revision uuid;
  revision_script text;
  chat_count integer;
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  created_job_id uuid;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.script, episodes.script_revision_id
    into target_id, target_org, locked_at, stored_script, current_revision
  from public.episodes
  where episodes.id = enqueue_extract.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if current_revision is not null then
    select script_revisions.body
      into revision_script
    from public.script_revisions
    where script_revisions.id = current_revision
      and script_revisions.episode_id = target_id;
    if revision_script is not null then
      stored_script := revision_script;
    end if;
  end if;

  stored_script := public.script_without_omitted(stored_script);

  if btrim(stored_script) = '' then
    raise exception 'script_empty';
  end if;

  if enqueue_extract.kind is null
     or enqueue_extract.kind not in ('character', 'scene', 'prop') then
    raise exception 'invalid_kind';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'extract'
      and jobs.extract_kind = enqueue_extract.kind
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'extract_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'extract'
      and jobs.extract_kind = enqueue_extract.kind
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
    extract_kind
  )
  values (
    caller_org,
    target_id,
    null,
    'extract',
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
    enqueue_extract.kind
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;


create or replace function public.enqueue_storyboard(episode_id uuid)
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
  current_revision uuid;
  revision_script text;
  chat_count integer;
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  created_job_id uuid;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.script, episodes.script_revision_id
    into target_id, target_org, locked_at, stored_script, current_revision
  from public.episodes
  where episodes.id = enqueue_storyboard.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is null then
    raise exception 'script_unlocked';
  end if;

  if current_revision is not null then
    select script_revisions.body
      into revision_script
    from public.script_revisions
    where script_revisions.id = current_revision
      and script_revisions.episode_id = target_id;
    if revision_script is not null then
      stored_script := revision_script;
    end if;
  end if;

  stored_script := public.script_without_omitted(stored_script);

  if btrim(stored_script) = '' then
    raise exception 'script_empty';
  end if;

  if not exists (
    select 1
    from public.assets
    join public.episode_assets
      on episode_assets.asset_id = assets.id
     and episode_assets.episode_id = target_id
    join public.episodes on episodes.id = target_id
    join public.seasons on seasons.id = episodes.season_id
    where assets.deleted_at is null
      and assets.organization_id = caller_org
      and assets.project_id = seasons.project_id
      and assets.kind = 'character'
      and episode_assets.organization_id = caller_org
  ) or not exists (
    select 1
    from public.assets
    join public.episode_assets
      on episode_assets.asset_id = assets.id
     and episode_assets.episode_id = target_id
    join public.episodes on episodes.id = target_id
    join public.seasons on seasons.id = episodes.season_id
    where assets.deleted_at is null
      and assets.organization_id = caller_org
      and assets.project_id = seasons.project_id
      and assets.kind = 'scene'
      and episode_assets.organization_id = caller_org
  ) then
    raise exception 'storyboard_not_ready';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'storyboard'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'storyboard_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'storyboard'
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
    extract_kind,
    asset_id
  )
  values (
    caller_org,
    target_id,
    null,
    'storyboard',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;



revoke all on function public.lock_episode_script(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.lock_episode_script(uuid, boolean) to authenticated;

revoke all on function public.enqueue_extract(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_extract(uuid, text) to authenticated;

revoke all on function public.enqueue_storyboard(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_storyboard(uuid) to authenticated;
