alter table public.jobs drop constraint jobs_stage_check;

alter table public.jobs
  add constraint jobs_stage_check
  check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge', 'prompt', 'storyboard', 'style', 'beats'
  ));

create function public.apply_episode_beats(
  episode_id uuid,
  output_text text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  bodies text[] := array[]::text[];
  line text;
  beat_body text;
begin
  if apply_episode_beats.output_text is null then
    raise exception 'invalid_beat';
  end if;

  for line in
    select unnest(
      string_to_array(
        replace(replace(apply_episode_beats.output_text, E'\r\n', E'\n'), E'\r', E'\n'),
        E'\n'
      )
    )
  loop
    if btrim(line) ~ '^Beat:' then
      beat_body := btrim(substring(btrim(line) from 6));
      if beat_body <> '' then
        bodies := array_append(bodies, beat_body);
      end if;
    end if;
  end loop;

  return public.save_episode_beats(apply_episode_beats.episode_id, bodies);
end;
$$;

revoke all on function public.apply_episode_beats(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.apply_episode_beats(uuid, text) to authenticated;

create function public.enqueue_beats(episode_id uuid)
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
  stored_raw text;
  stored_seconds integer;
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

  select
    episodes.id,
    episodes.organization_id,
    episodes.script_locked_at,
    episodes.raw_text,
    episodes.target_seconds
    into target_id, target_org, locked_at, stored_raw, stored_seconds
  from public.episodes
  where episodes.id = enqueue_beats.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if btrim(stored_raw) = '' then
    raise exception 'raw_empty';
  end if;

  if stored_seconds is null or stored_seconds <= 0 then
    raise exception 'length_unset';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'beats'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'beats_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'beats'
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
    failure_reason
  )
  values (
    caller_org,
    target_id,
    null,
    'beats',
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

revoke all on function public.enqueue_beats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_beats(uuid) to authenticated;
