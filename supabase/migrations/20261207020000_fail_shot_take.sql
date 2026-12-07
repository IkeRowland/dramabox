-- Fail a video take for a broken hand, a merged body, or a wardrobe mismatch.
-- The file stays. The still take is not updated. No job is inserted.

create function public.fail_shot_take(shot_id uuid, take_id uuid, reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  take_kind text;
  shot_status text;
  accepted_motion integer;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  if reason is distinct from 'Broken hand'
     and reason is distinct from 'Merged body'
     and reason is distinct from 'Wardrobe mismatch' then
    raise exception 'validation';
  end if;

  select takes.kind
    into take_kind
  from public.takes
  where takes.id = fail_shot_take.take_id
    and takes.organization_id = caller_org
    and takes.shot_id = fail_shot_take.shot_id;

  if not found or take_kind is distinct from 'video' then
    raise exception 'take_not_found';
  end if;

  update public.takes
  set failure_reason = fail_shot_take.reason,
      main = false
  where takes.id = fail_shot_take.take_id
    and takes.organization_id = caller_org
    and takes.kind = 'video';

  select shots.status
    into shot_status
  from public.shots
  where shots.id = fail_shot_take.shot_id
    and shots.organization_id = caller_org;

  if not found then
    raise exception 'shot_not_found';
  end if;

  if exists (
    select 1
    from public.takes
    where takes.shot_id = fail_shot_take.shot_id
      and takes.organization_id = caller_org
      and takes.kind = 'video'
      and takes.main = true
  ) then
    return;
  end if;

  select count(*) into accepted_motion
  from public.takes
  where takes.shot_id = fail_shot_take.shot_id
    and takes.organization_id = caller_org
    and takes.kind = 'motion'
    and takes.approved = true;

  if accepted_motion > 0 then
    if shot_status in ('picture_ready', 'motion_accepted') then
      update public.shots
      set status = 'motion_accepted'
      where shots.id = fail_shot_take.shot_id
        and shots.organization_id = caller_org;
    end if;
    return;
  end if;

  if shot_status in ('picture_ready', 'motion_accepted', 'still_approved') then
    update public.shots
    set status = 'still_approved'
    where shots.id = fail_shot_take.shot_id
      and shots.organization_id = caller_org;
  end if;
end;
$$;

revoke all on function public.fail_shot_take(uuid, uuid, text) from public, anon, authenticated, service_role;

grant execute on function public.fail_shot_take(uuid, uuid, text) to authenticated;
