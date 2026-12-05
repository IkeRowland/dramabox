create table public.asset_files (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id),
  organization_id uuid not null references public.organizations (id),
  role text not null check (role in ('front', 'angle', 'still', 'voice_sample')),
  storage_path text not null check (char_length(btrim(storage_path)) between 1 and 1024),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create index asset_files_asset_id_idx on public.asset_files (asset_id);

create index asset_files_organization_id_idx on public.asset_files (organization_id);

alter table public.asset_files enable row level security;

revoke all on table public.asset_files from public, anon, authenticated;

grant select on table public.asset_files to authenticated;

create policy asset_files_select_member
on public.asset_files
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

insert into storage.buckets (id, name, public)
values ('productions', 'productions', false)
on conflict (id) do update set public = false;

create function public.enqueue_character_sheet(asset_id uuid)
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
  where assets.id = enqueue_character_sheet.asset_id
    and assets.organization_id = caller_org;

  if not found or asset_deleted is not null or asset_trashed is not null then
    raise exception 'asset_not_found';
  end if;

  if asset_kind in ('scene', 'prop') then
    raise exception 'scene_or_prop';
  end if;

  if asset_kind is distinct from 'character' then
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
    'sheet',
    'queued',
    null,
    0,
    'sandbox',
    false,
    enqueue_character_sheet.asset_id
  )
  returning id into created_job_id;

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_character_sheet(uuid) from public, anon, authenticated, service_role;

grant execute on function public.enqueue_character_sheet(uuid) to authenticated;

create function public.save_character_sheet_upload(
  asset_id uuid,
  storage_path text,
  choice text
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
  stored_path text := btrim(save_character_sheet_upload.storage_path);
  front_id uuid;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  if save_character_sheet_upload.choice not in ('sheet', 'portrait')
     or stored_path = ''
     or char_length(stored_path) > 1024
     or stored_path not like caller_org::text || '/%' then
    raise exception 'invalid_asset';
  end if;

  select assets.kind, assets.deleted_at, assets.trashed_at
    into asset_kind, asset_deleted, asset_trashed
  from public.assets
  where assets.id = save_character_sheet_upload.asset_id
    and assets.organization_id = caller_org;

  if not found or asset_deleted is not null or asset_trashed is not null or asset_kind is distinct from 'character' then
    raise exception 'asset_not_found';
  end if;

  if save_character_sheet_upload.choice = 'portrait' then
    insert into public.asset_files (asset_id, organization_id, role, storage_path, approved)
    values (save_character_sheet_upload.asset_id, caller_org, 'front', stored_path, false)
    returning id into front_id;
    return front_id;
  end if;

  update public.asset_files
  set approved = false
  where asset_files.asset_id = save_character_sheet_upload.asset_id
    and asset_files.organization_id = caller_org;

  update public.assets
  set sheet_approved_at = null
  where assets.id = save_character_sheet_upload.asset_id
    and assets.organization_id = caller_org;

  insert into public.asset_files (asset_id, organization_id, role, storage_path, approved)
  values (save_character_sheet_upload.asset_id, caller_org, 'front', stored_path, false)
  returning id into front_id;

  insert into public.asset_files (asset_id, organization_id, role, storage_path, approved)
  values (save_character_sheet_upload.asset_id, caller_org, 'angle', stored_path, false);

  return front_id;
end;
$$;

revoke all on function public.save_character_sheet_upload(uuid, text, text) from public, anon, authenticated, service_role;

grant execute on function public.save_character_sheet_upload(uuid, text, text) to authenticated;

create function public.approve_character_sheet(asset_id uuid)
returns timestamptz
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
  current_path text;
  approved_at timestamptz;
begin
  if public.caller_is_suspended() then
    raise exception 'account_suspended';
  end if;

  select assets.kind, assets.deleted_at, assets.trashed_at
    into asset_kind, asset_deleted, asset_trashed
  from public.assets
  where assets.id = approve_character_sheet.asset_id
    and assets.organization_id = caller_org;

  if not found or asset_deleted is not null or asset_trashed is not null or asset_kind is distinct from 'character' then
    raise exception 'asset_not_found';
  end if;

  select asset_files.id, asset_files.storage_path
    into current_id, current_path
  from public.asset_files
  where asset_files.asset_id = approve_character_sheet.asset_id
    and asset_files.organization_id = caller_org
    and asset_files.role = 'front'
    and asset_files.storage_path not like '%/portrait'
  order by asset_files.created_at desc
  limit 1;

  if current_id is null then
    raise exception 'sheet_required';
  end if;

  update public.asset_files
  set approved = true
  where asset_files.id = current_id
    and asset_files.organization_id = caller_org;

  if exists (
    select 1
    from public.asset_files
    where asset_files.asset_id = approve_character_sheet.asset_id
      and asset_files.organization_id = caller_org
      and asset_files.role = 'angle'
      and asset_files.storage_path = current_path
  ) then
    update public.asset_files
    set approved = true
    where asset_files.asset_id = approve_character_sheet.asset_id
      and asset_files.organization_id = caller_org
      and asset_files.role = 'angle'
      and asset_files.storage_path = current_path;
  else
    insert into public.asset_files (asset_id, organization_id, role, storage_path, approved)
    values (approve_character_sheet.asset_id, caller_org, 'angle', current_path, true);
  end if;

  update public.assets
  set sheet_approved_at = now()
  where assets.id = approve_character_sheet.asset_id
    and assets.organization_id = caller_org
  returning assets.sheet_approved_at into approved_at;

  return approved_at;
end;
$$;

revoke all on function public.approve_character_sheet(uuid) from public, anon, authenticated, service_role;

grant execute on function public.approve_character_sheet(uuid) to authenticated;
