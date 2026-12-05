alter table public.projects
  add column if not exists source_text text not null default '';
