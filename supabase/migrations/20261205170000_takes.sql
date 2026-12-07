-- Shot takes. This story writes kind still. The picture is stored in the private
-- productions bucket at {organization_id}/{project_id}/{episode_id}/{job_id}/still.png.
-- Authenticated members are not granted storage_path.

create table public.takes (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references public.shots (id) on delete cascade,
  organization_id uuid not null references public.organizations (id),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind text not null check (kind in ('still', 'motion', 'video')),
  storage_path text not null check (char_length(btrim(storage_path)) between 1 and 1024),
  approved boolean not null default false,
  main boolean not null default false,
  failure_reason text,
  created_at timestamptz not null default now()
);

create index takes_shot_id_idx on public.takes (shot_id);

create index takes_organization_id_idx on public.takes (organization_id);

create index takes_job_id_idx on public.takes (job_id);

create unique index takes_one_main_kind
  on public.takes (shot_id, kind)
  where main;

alter table public.takes enable row level security;

revoke all on table public.takes from public, anon, authenticated;

grant select (
  id,
  shot_id,
  organization_id,
  job_id,
  kind,
  approved,
  main,
  failure_reason,
  created_at
) on table public.takes to authenticated;

create policy takes_select_member
on public.takes
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create function public.enqueue_shot_still(shot_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  shot_episode uuid;
  shot_status text;
  shot_block text;
  shot_direction boolean;
  shot_coverage boolean;
  shot_scene uuid;
  cap integer;
  running_jobs integer;
  created_job_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select
    shots.episode_id,
    shots.status,
    shots.block_reason,
    shots.direction_override,
    shots.coverage_override,
    shots.scene_asset_id
  into
    shot_episode,
    shot_status,
    shot_block,
    shot_direction,
    shot_coverage,
    shot_scene
  from public.shots
  where shots.id = enqueue_shot_still.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if exists (
    select 1
    from public.shot_performers
    join public.assets on assets.id = shot_performers.asset_id
    where shot_performers.shot_id = enqueue_shot_still.shot_id
      and shot_performers.organization_id = caller_org
      and assets.organization_id = caller_org
      and assets.kind = 'character'
      and assets.deleted_at is null
      and assets.trashed_at is null
      and assets.sheet_approved_at is null
  ) then
    raise exception 'sheet_required';
  end if;

  if shot_scene is null or not exists (
    select 1
    from public.asset_files
    where asset_files.asset_id = shot_scene
      and asset_files.organization_id = caller_org
      and asset_files.role = 'still'
      and asset_files.approved = true
  ) then
    raise exception 'shot_draft';
  end if;

  if shot_status = 'blocked' then
    if shot_block in ('Open on the room.', 'This repeats the previous angle.') then
      if shot_coverage is distinct from true then
        raise exception 'coverage_blocked';
      end if;
    elsif shot_block in ('Both faces look the same way.', 'Split the reverse into its own segment.') then
      if shot_direction is distinct from true then
        raise exception 'direction_blocked';
      end if;
    else
      raise exception 'direction_blocked';
    end if;
  end if;

  select organizations.concurrency_cap into cap
  from public.organizations
  where organizations.id = caller_org
  for update;

  select count(*) into running_jobs
  from public.jobs
  where jobs.organization_id = caller_org
    and jobs.status in ('queued', 'running');

  if running_jobs >= cap then
    raise exception 'concurrency_cap';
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
    provider_billed,
    asset_id
  )
  values (
    caller_org,
    shot_episode,
    enqueue_shot_still.shot_id,
    'still',
    'queued',
    null,
    0,
    'sandbox',
    false,
    null
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_shot_still(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_shot_still(uuid) to authenticated;

create function public.decide_shot_still(shot_id uuid, take_id uuid, approved boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  take_kind text;
  shot_status text;
  other_approved integer;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select takes.kind
    into take_kind
  from public.takes
  where takes.id = decide_shot_still.take_id
    and takes.organization_id = caller_org
    and takes.shot_id = decide_shot_still.shot_id;

  if not found or take_kind is distinct from 'still' then
    raise exception 'take_not_found';
  end if;

  select shots.status
    into shot_status
  from public.shots
  where shots.id = decide_shot_still.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if approved then
    update public.takes
    set main = false
    where takes.shot_id = decide_shot_still.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'still'
      and takes.id is distinct from decide_shot_still.take_id;

    update public.takes
    set approved = true,
      main = true,
      failure_reason = null
    where takes.id = decide_shot_still.take_id
      and takes.organization_id = caller_org;

    if shot_status in ('draft', 'blocked', 'ready') then
      update public.shots
      set status = 'still_approved'
      where shots.id = decide_shot_still.shot_id
        and shots.organization_id = caller_org;
    end if;
  else
    update public.takes
    set approved = false,
      main = false
    where takes.id = decide_shot_still.take_id
      and takes.organization_id = caller_org;

    select count(*) into other_approved
    from public.takes
    where takes.shot_id = decide_shot_still.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'still'
      and takes.approved = true
      and takes.id is distinct from decide_shot_still.take_id;

    if other_approved = 0 and shot_status = 'still_approved' then
      update public.shots
      set status = 'ready'
      where shots.id = decide_shot_still.shot_id
        and shots.organization_id = caller_org;
    end if;
  end if;
end;
$$;

revoke all on function public.decide_shot_still(uuid, uuid, boolean) from public, anon, authenticated, service_role;

grant execute on function public.decide_shot_still(uuid, uuid, boolean) to authenticated;
