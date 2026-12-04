-- Story 2.23: a spoken line records where the voice is heard.

alter table public.spoken_lines
  add column delivery text not null default 'on_camera';

alter table public.spoken_lines
  add constraint spoken_lines_delivery_check
  check (delivery in ('on_camera', 'vo', 'os', 'phone'));

comment on column public.spoken_lines.delivery is
  'Where the voice is heard: on_camera, vo, os, or phone.';
