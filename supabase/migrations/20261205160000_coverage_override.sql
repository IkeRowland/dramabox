alter table public.shots
  add column coverage_override boolean not null default false;
