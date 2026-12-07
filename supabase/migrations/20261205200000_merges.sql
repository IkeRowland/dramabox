-- Finished films. The picture and poster live in the private productions bucket.
-- Authenticated members are not granted storage_path or poster_path.

create table public.merges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  episode_id uuid not null references public.episodes (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  shot_ids uuid[] not null check (cardinality(shot_ids) > 0),
  storage_path text not null check (char_length(btrim(storage_path)) between 1 and 1024),
  poster_path text not null check (char_length(btrim(poster_path)) between 1 and 1024),
  created_at timestamptz not null default now()
);

create unique index merges_job_id_idx on public.merges (job_id);

create index merges_episode_id_idx on public.merges (episode_id);

create index merges_organization_id_idx on public.merges (organization_id);

alter table public.merges enable row level security;

revoke all on table public.merges from public, anon, authenticated;

grant select (
  id,
  organization_id,
  episode_id,
  job_id,
  shot_ids,
  created_at
) on table public.merges to authenticated;

create policy merges_select_member
on public.merges
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));
