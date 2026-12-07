-- A shot stores the scene heading it belongs to. Motion copies the still's
-- picture text from the take and does not rebuild an earlier state.
-- Authenticated members are not granted takes.picture_prompt.

alter table public.shots
  add column scene_number text;

alter table public.shots
  add constraint shots_scene_number_shape
  check (scene_number is null or scene_number ~ '^S[0-9]+[A-Z]?$');

comment on column public.shots.scene_number is
  'Scene heading this shot belongs to, such as S04. Null when no locked heading matches the bound scene.';

alter table public.takes
  add column picture_prompt text;

comment on column public.takes.picture_prompt is
  'Picture text sent for this still. Motion and the full shot copy it. Members are not granted this column.';
