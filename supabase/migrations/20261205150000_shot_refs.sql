create table public.shot_refs (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references public.shots (id) on delete cascade,
  organization_id uuid not null references public.organizations (id),
  kind text not null check (kind in ('first_frame', 'last_frame', 'image', 'video', 'audio')),
  asset_file_id uuid references public.asset_files (id) on delete cascade,
  storage_path text,
  blocked boolean not null default false,
  block_reason text,
  constraint shot_refs_storage_path_length check (
    storage_path is null or char_length(btrim(storage_path)) between 1 and 1024
  )
);

create index shot_refs_shot_id_idx on public.shot_refs (shot_id);

create index shot_refs_organization_id_idx on public.shot_refs (organization_id);

create index shot_refs_asset_file_id_idx on public.shot_refs (asset_file_id);

create unique index shot_refs_one_first_frame
  on public.shot_refs (shot_id)
  where kind = 'first_frame';

create unique index shot_refs_one_last_frame
  on public.shot_refs (shot_id)
  where kind = 'last_frame';

alter table public.shot_refs enable row level security;

revoke all on table public.shot_refs from public, anon, authenticated;

grant select on table public.shot_refs to authenticated;

create policy shot_refs_select_member
on public.shot_refs
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));
