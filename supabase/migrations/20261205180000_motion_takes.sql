-- Motion tests keep the approved still's storage path. Authenticated members
-- are not granted source_still_path. Reject updates the motion take only and
-- does not insert a video job.

alter table public.takes
  add column source_still_path text;

alter table public.takes
  add constraint takes_source_still_path_length
  check (
    source_still_path is null
    or char_length(btrim(source_still_path)) between 1 and 1024
  );

comment on column public.takes.source_still_path is
  'Storage path of the approved still this motion take starts from. Members are not granted this column.';

create function public.enqueue_shot_motion(shot_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  shot_episode uuid;
  shot_status text;
  cap integer;
  running_jobs integer;
  created_job_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select shots.episode_id, shots.status
    into shot_episode, shot_status
  from public.shots
  where shots.id = enqueue_shot_motion.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if shot_status is distinct from 'still_approved' then
    raise exception 'still_not_approved';
  end if;

  if not exists (
    select 1
    from public.takes
    where takes.shot_id = enqueue_shot_motion.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'still'
      and takes.approved = true
  ) then
    raise exception 'still_not_approved';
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
    enqueue_shot_motion.shot_id,
    'motion',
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

revoke all on function public.enqueue_shot_motion(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_shot_motion(uuid) to authenticated;

create function public.decide_shot_motion(shot_id uuid, take_id uuid, approved boolean)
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
  where takes.id = decide_shot_motion.take_id
    and takes.organization_id = caller_org
    and takes.shot_id = decide_shot_motion.shot_id;

  if not found or take_kind is distinct from 'motion' then
    raise exception 'take_not_found';
  end if;

  select shots.status
    into shot_status
  from public.shots
  where shots.id = decide_shot_motion.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if approved then
    update public.takes
    set main = false
    where takes.shot_id = decide_shot_motion.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'motion'
      and takes.id is distinct from decide_shot_motion.take_id;

    update public.takes
    set approved = true,
      main = true,
      failure_reason = null
    where takes.id = decide_shot_motion.take_id
      and takes.organization_id = caller_org
      and takes.kind = 'motion';

    if shot_status = 'still_approved' then
      update public.shots
      set status = 'motion_accepted'
      where shots.id = decide_shot_motion.shot_id
        and shots.organization_id = caller_org;
    end if;
  else
    update public.takes
    set approved = false,
      main = false
    where takes.id = decide_shot_motion.take_id
      and takes.organization_id = caller_org
      and takes.kind = 'motion';

    select count(*) into other_approved
    from public.takes
    where takes.shot_id = decide_shot_motion.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'motion'
      and takes.approved = true
      and takes.id is distinct from decide_shot_motion.take_id;

    if other_approved = 0 and shot_status = 'motion_accepted' then
      update public.shots
      set status = 'still_approved'
      where shots.id = decide_shot_motion.shot_id
        and shots.organization_id = caller_org;
    end if;
  end if;
end;
$$;

revoke all on function public.decide_shot_motion(uuid, uuid, boolean) from public, anon, authenticated, service_role;

grant execute on function public.decide_shot_motion(uuid, uuid, boolean) to authenticated;
