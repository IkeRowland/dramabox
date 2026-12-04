alter table public.episodes
  add column target_seconds integer,
  add column beats_accepted_at timestamptz;

alter table public.episodes
  add constraint episodes_target_seconds_positive
  check (target_seconds is null or target_seconds > 0);

create table public.episode_beats (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.episodes (id) on delete cascade,
  organization_id uuid not null references public.organizations (id),
  position integer not null,
  body text not null,
  constraint episode_beats_position_positive check (position > 0),
  constraint episode_beats_body_present check (char_length(btrim(body)) > 0),
  constraint episode_beats_episode_position unique (episode_id, position)
);

create index episode_beats_episode_position_idx
  on public.episode_beats (episode_id, position);

create index episode_beats_organization_id_idx
  on public.episode_beats (organization_id);

alter table public.episode_beats enable row level security;

revoke all on table public.episode_beats from public, anon, authenticated;

grant select on table public.episode_beats to authenticated;

create policy episode_beats_select_authenticated
on public.episode_beats
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create function public.set_episode_target_seconds(
  episode_id uuid,
  target_seconds integer
)
returns integer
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
  requested_seconds integer := set_episode_target_seconds.target_seconds;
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
  where episodes.id = set_episode_target_seconds.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if requested_seconds is null or requested_seconds <= 0 then
    raise exception 'invalid_length';
  end if;

  update public.episodes
  set
    target_seconds = requested_seconds,
    beats_accepted_at = null
  where episodes.id = target_id;

  return requested_seconds;
end;
$$;

revoke all on function public.set_episode_target_seconds(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.set_episode_target_seconds(uuid, integer) to authenticated;

create function public.save_episode_beats(
  episode_id uuid,
  bodies text[]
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
  beat_count integer;
  beat_index integer;
  beat_body text;
  stored jsonb;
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
  where episodes.id = save_episode_beats.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if save_episode_beats.bodies is null then
    raise exception 'invalid_beat';
  end if;

  beat_count := coalesce(array_length(save_episode_beats.bodies, 1), 0);

  for beat_index in 1 .. beat_count loop
    beat_body := btrim(save_episode_beats.bodies[beat_index]);
    if beat_body is null or beat_body = '' then
      raise exception 'invalid_beat';
    end if;
  end loop;

  delete from public.episode_beats
  where episode_beats.episode_id = target_id;

  for beat_index in 1 .. beat_count loop
    insert into public.episode_beats (episode_id, organization_id, position, body)
    values (target_id, caller_org, beat_index, btrim(save_episode_beats.bodies[beat_index]));
  end loop;

  update public.episodes
  set beats_accepted_at = null
  where episodes.id = target_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('position', episode_beats.position, 'body', episode_beats.body)
      order by episode_beats.position
    ),
    '[]'::jsonb
  )
  into stored
  from public.episode_beats
  where episode_beats.episode_id = target_id;

  return stored;
end;
$$;

revoke all on function public.save_episode_beats(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.save_episode_beats(uuid, text[]) to authenticated;

create function public.accept_episode_beats(episode_id uuid)
returns timestamptz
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
  stored_seconds integer;
  accepted_at timestamptz;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at, episodes.target_seconds
    into target_id, target_org, locked_at, stored_seconds
  from public.episodes
  where episodes.id = accept_episode_beats.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  if stored_seconds is null or stored_seconds <= 0 then
    raise exception 'length_missing';
  end if;

  if not exists (
    select 1
    from public.episode_beats
    where episode_beats.episode_id = target_id
  ) then
    raise exception 'beats_empty';
  end if;

  update public.episodes
  set beats_accepted_at = now()
  where episodes.id = target_id
  returning episodes.beats_accepted_at into accepted_at;

  return accepted_at;
end;
$$;

revoke all on function public.accept_episode_beats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.accept_episode_beats(uuid) to authenticated;

create or replace function public.enqueue_rewrite(episode_id uuid)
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
  accepted_at timestamptz;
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
    episodes.target_seconds,
    episodes.beats_accepted_at
    into target_id, target_org, locked_at, stored_raw, stored_seconds, accepted_at
  from public.episodes
  where episodes.id = enqueue_rewrite.episode_id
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

  if stored_seconds is null
     or stored_seconds <= 0
     or accepted_at is null
     or not exists (
       select 1
       from public.episode_beats
       where episode_beats.episode_id = target_id
     ) then
    raise exception 'beats_not_accepted';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'rewrite'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'rewrite_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.episode_id = target_id
      and jobs.stage = 'rewrite'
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
    'rewrite',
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

revoke all on function public.enqueue_rewrite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_rewrite(uuid) to authenticated;
