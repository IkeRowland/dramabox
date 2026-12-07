-- One music file, one effects file, and one room file for an episode.
-- Paths live in the private productions bucket. Authenticated members are not granted them.

create table public.episode_audio (
  episode_id uuid primary key references public.episodes (id) on delete cascade,
  organization_id uuid not null references public.organizations (id),
  music_path text,
  effects_path text,
  room_path text,
  constraint episode_audio_music_path_check check (
    music_path is null or char_length(btrim(music_path)) between 1 and 1024
  ),
  constraint episode_audio_effects_path_check check (
    effects_path is null or char_length(btrim(effects_path)) between 1 and 1024
  ),
  constraint episode_audio_room_path_check check (
    room_path is null or char_length(btrim(room_path)) between 1 and 1024
  )
);

create index episode_audio_organization_id_idx on public.episode_audio (organization_id);

alter table public.episode_audio enable row level security;

revoke all on table public.episode_audio from public, anon, authenticated;

grant select (episode_id, organization_id) on table public.episode_audio to authenticated;

create policy episode_audio_select_member
on public.episode_audio
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));
