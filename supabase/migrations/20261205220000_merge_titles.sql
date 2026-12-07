-- Title cards and caption edits for a merge.
-- Caption text here overrides the track only. It does not change spoken_lines.text.
-- Authenticated members can read the words. Writes go through the service role.

create table public.merge_titles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  episode_id uuid not null references public.episodes (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 200),
  start_ms integer not null check (start_ms >= 0 and start_ms <= 21600000),
  end_ms integer not null check (end_ms > start_ms and end_ms <= 21600000),
  placement text not null check (placement in ('top', 'middle', 'bottom'))
);

create index merge_titles_episode_id_idx on public.merge_titles (episode_id);

create index merge_titles_organization_id_idx on public.merge_titles (organization_id);

alter table public.merge_titles enable row level security;

revoke all on table public.merge_titles from public, anon, authenticated;

grant select (
  id,
  organization_id,
  episode_id,
  text,
  start_ms,
  end_ms,
  placement
) on table public.merge_titles to authenticated;

create policy merge_titles_select_member
on public.merge_titles
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create table public.merge_captions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  episode_id uuid not null references public.episodes (id) on delete cascade,
  line_id uuid not null references public.spoken_lines (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 1000),
  placement text not null default 'bottom' check (placement in ('top', 'middle', 'bottom'))
);

create unique index merge_captions_episode_line_idx on public.merge_captions (episode_id, line_id);

create index merge_captions_line_id_idx on public.merge_captions (line_id);

create index merge_captions_organization_id_idx on public.merge_captions (organization_id);

alter table public.merge_captions enable row level security;

revoke all on table public.merge_captions from public, anon, authenticated;

grant select (
  id,
  organization_id,
  episode_id,
  line_id,
  text,
  placement
) on table public.merge_captions to authenticated;

create policy merge_captions_select_member
on public.merge_captions
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));
