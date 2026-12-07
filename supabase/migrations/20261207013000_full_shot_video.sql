-- Full shot after an accepted motion test that still points at the approved still.
-- credit_charge stays 0. Make main swaps the video take and inserts no job.

create function public.enqueue_shot_video(shot_id uuid)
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
  where shots.id = enqueue_shot_video.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if shot_status is distinct from 'motion_accepted' and shot_status is distinct from 'picture_ready' then
    raise exception 'motion_not_accepted';
  end if;

  if not exists (
    select 1
    from public.takes as motion
    join public.takes as still
      on still.shot_id = motion.shot_id
     and still.organization_id = motion.organization_id
     and still.kind = 'still'
     and still.approved = true
     and still.storage_path = motion.source_still_path
    where motion.shot_id = enqueue_shot_video.shot_id
      and motion.organization_id = caller_org
      and motion.kind = 'motion'
      and motion.approved = true
      and motion.source_still_path is not null
  ) then
    raise exception 'motion_not_accepted';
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
    enqueue_shot_video.shot_id,
    'video',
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

revoke all on function public.enqueue_shot_video(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_shot_video(uuid) to authenticated;

create function public.make_shot_video_main(shot_id uuid, take_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  take_kind text;
  take_failure text;
  shot_status text;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select takes.kind, takes.failure_reason
    into take_kind, take_failure
  from public.takes
  where takes.id = make_shot_video_main.take_id
    and takes.organization_id = caller_org
    and takes.shot_id = make_shot_video_main.shot_id;

  if not found or take_kind is distinct from 'video' then
    raise exception 'take_not_found';
  end if;

  if take_failure is not null then
    raise exception 'take_failed';
  end if;

  update public.takes
  set main = false
  where takes.shot_id = make_shot_video_main.shot_id
    and takes.organization_id = caller_org
    and takes.kind = 'video'
    and takes.id is distinct from make_shot_video_main.take_id;

  update public.takes
  set main = true
  where takes.id = make_shot_video_main.take_id
    and takes.organization_id = caller_org
    and takes.kind = 'video'
    and takes.failure_reason is null;

  select shots.status
    into shot_status
  from public.shots
  where shots.id = make_shot_video_main.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if shot_status in ('motion_accepted', 'picture_ready') then
    update public.shots
    set status = 'picture_ready'
    where shots.id = make_shot_video_main.shot_id
      and shots.organization_id = caller_org;
  end if;
end;
$$;

revoke all on function public.make_shot_video_main(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.make_shot_video_main(uuid, uuid) to authenticated;
