create function public.enqueue_asset_still(asset_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  asset_kind text;
  asset_deleted timestamptz;
  asset_trashed timestamptz;
  asset_prompt text;
  asset_stale boolean;
  cap integer;
  running_jobs integer;
  created_job_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select assets.kind, assets.deleted_at, assets.trashed_at, assets.prompt, assets.prompt_stale
    into asset_kind, asset_deleted, asset_trashed, asset_prompt, asset_stale
  from public.assets
  where assets.id = enqueue_asset_still.asset_id
    and assets.organization_id = caller_org;

  if not found or asset_deleted is not null or asset_trashed is not null then
    raise exception 'asset_not_found';
  end if;

  if asset_kind is distinct from 'scene' and asset_kind is distinct from 'prop' then
    raise exception 'asset_not_found';
  end if;

  if asset_stale or btrim(coalesce(asset_prompt, '')) = '' then
    raise exception 'blank_prompt';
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
    null,
    null,
    'still',
    'queued',
    null,
    0,
    'sandbox',
    false,
    enqueue_asset_still.asset_id
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_asset_still(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_asset_still(uuid) to authenticated;

create function public.save_asset_still_upload(
  asset_id uuid,
  storage_path text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  asset_kind text;
  asset_deleted timestamptz;
  asset_trashed timestamptz;
  stored_path text := btrim(save_asset_still_upload.storage_path);
  still_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  if stored_path = ''
     or char_length(stored_path) > 1024
     or stored_path not like caller_org::text || '/%' then
    raise exception 'invalid_asset';
  end if;

  select assets.kind, assets.deleted_at, assets.trashed_at
    into asset_kind, asset_deleted, asset_trashed
  from public.assets
  where assets.id = save_asset_still_upload.asset_id
    and assets.organization_id = caller_org;

  if not found
     or asset_deleted is not null
     or asset_trashed is not null
     or (asset_kind is distinct from 'scene' and asset_kind is distinct from 'prop') then
    raise exception 'asset_not_found';
  end if;

  update public.asset_files
  set approved = false
  where asset_files.asset_id = save_asset_still_upload.asset_id
    and asset_files.organization_id = caller_org
    and asset_files.role = 'still';

  insert into public.asset_files (asset_id, organization_id, role, storage_path, approved)
  values (save_asset_still_upload.asset_id, caller_org, 'still', stored_path, false)
  returning id into still_id;

  return still_id;
end;
$$;

revoke all on function public.save_asset_still_upload(uuid, text) from public, anon, authenticated, service_role;

grant execute on function public.save_asset_still_upload(uuid, text) to authenticated;

create function public.approve_asset_still(asset_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_org uuid := private.studio_caller_org();
  asset_kind text;
  asset_deleted timestamptz;
  asset_trashed timestamptz;
  current_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select assets.kind, assets.deleted_at, assets.trashed_at
    into asset_kind, asset_deleted, asset_trashed
  from public.assets
  where assets.id = approve_asset_still.asset_id
    and assets.organization_id = caller_org;

  if not found
     or asset_deleted is not null
     or asset_trashed is not null
     or (asset_kind is distinct from 'scene' and asset_kind is distinct from 'prop') then
    raise exception 'asset_not_found';
  end if;

  select asset_files.id
    into current_id
  from public.asset_files
  where asset_files.asset_id = approve_asset_still.asset_id
    and asset_files.organization_id = caller_org
    and asset_files.role = 'still'
  order by asset_files.created_at desc
  limit 1;

  if current_id is null then
    raise exception 'still_required';
  end if;

  update public.asset_files
  set approved = false
  where asset_files.asset_id = approve_asset_still.asset_id
    and asset_files.organization_id = caller_org
    and asset_files.role = 'still'
    and asset_files.id is distinct from current_id;

  update public.asset_files
  set approved = true
  where asset_files.id = current_id
    and asset_files.organization_id = caller_org;

  return current_id;
end;
$$;

revoke all on function public.approve_asset_still(uuid) from public, anon, authenticated, service_role;

grant execute on function public.approve_asset_still(uuid) to authenticated;
