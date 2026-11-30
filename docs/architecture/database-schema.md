# Database Schema

```sql
create extension if not exists pgcrypto;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  concurrency_cap integer not null default 2 check (concurrency_cap > 0),
  created_at timestamptz not null default now()
);

create table memberships (
  organization_id uuid not null references organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('owner', 'member')),
  primary key (organization_id, user_id)
);

create table visual_styles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  prompt_fragment text not null
);

create table prompt_packs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  body text not null
);

create table banned_words (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  word text not null,
  replacement text
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  genre text,
  logline text,
  cover_path text,
  aspect_ratio text not null check (aspect_ratio in ('16:9', '9:16')),
  visual_style_id uuid not null references visual_styles(id),
  prompt_pack_id uuid references prompt_packs(id),
  created_at timestamptz not null default now()
);

create table seasons (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  boundary text not null default '',
  unique (project_id, position)
);

create table episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  title text not null,
  resolution text not null default '720p',
  raw_text text not null default '',
  script text not null default '',
  script_locked_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'locked', 'done')),
  unique (season_id, position)
);

create table facts (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('motive', 'wardrobe', 'prop', 'event')),
  subject text not null,
  statement text not null,
  still_true boolean not null default true,
  source_episode_id uuid not null references episodes(id)
);

create table assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('character', 'scene', 'prop')),
  name text not null,
  facts jsonb not null default '{}',
  prompt text not null default '',
  prompt_stale boolean not null default false,
  sheet_approved_at timestamptz,
  voice_ref text,
  deleted_at timestamptz
);

create unique index assets_active_name
  on assets (project_id, kind, name)
  where deleted_at is null;

create table episode_assets (
  episode_id uuid not null references episodes(id) on delete cascade,
  asset_id uuid not null references assets(id),
  organization_id uuid not null references organizations(id),
  primary key (episode_id, asset_id)
);

create table asset_files (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  role text not null check (role in ('front', 'angle', 'still', 'voice_sample')),
  storage_path text not null,
  approved boolean not null default false
);

create table favorites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  asset_id uuid references assets(id),
  prompt_pack_id uuid references prompt_packs(id),
  check (num_nonnulls(asset_id, prompt_pack_id) = 1)
);

create table shots (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  number integer not null,
  description text not null default '',
  atmosphere text not null default '',
  shot_type text not null default '',
  camera_angle text not null default '',
  camera_movement text not null default '',
  sound_cue text,
  duration_ms integer not null check (duration_ms > 0),
  camera_side text not null default 'a' check (camera_side in ('a', 'b')),
  status text not null default 'draft',
  block_reason text,
  direction_override boolean not null default false,
  prompt_override text,
  unique (episode_id, number)
);

create table shot_performers (
  shot_id uuid not null references shots(id) on delete cascade,
  asset_id uuid not null references assets(id),
  organization_id uuid not null references organizations(id),
  screen_direction text not null check (screen_direction in ('left', 'right', 'camera')),
  look_target text not null,
  primary key (shot_id, asset_id)
);

create table shot_refs (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  asset_id uuid references assets(id),
  kind text not null check (kind in ('image', 'video', 'audio', 'first', 'last')),
  storage_path text,
  blocked_reason text
);

create table spoken_lines (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  speaker_asset_id uuid not null references assets(id),
  text text not null,
  pace text not null default 'natural',
  emotion text not null default 'neutral',
  face_box jsonb,
  stem_path text,
  lipsync_accepted boolean not null default false
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  episode_id uuid references episodes(id),
  shot_id uuid references shots(id),
  stage text not null,
  status text not null,
  muapi_request_id text,
  muapi_endpoint text,
  amount_usd numeric(12, 6),
  credit_charge numeric(12, 4) not null default 0,
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  output_path text,
  failure_code text,
  failure_reason text,
  provider_billed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index jobs_one_open_request
  on jobs (muapi_request_id)
  where muapi_request_id is not null;

create table takes (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  job_id uuid not null references jobs(id),
  organization_id uuid not null references organizations(id),
  slot text not null check (slot in ('still', 'motion', 'picture', 'lipsync')),
  is_main boolean not null default false,
  fail_reason text
);

create unique index takes_one_main
  on takes (shot_id, slot)
  where is_main;

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('grant', 'purchase', 'debit', 'void')),
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  credits numeric(12, 4) not null check (credits > 0),
  job_id uuid references jobs(id),
  paystack_reference text,
  posted boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index ledger_paystack_once
  on ledger_entries (paystack_reference)
  where paystack_reference is not null;

create table model_catalog (
  id text primary key,
  modality text not null check (modality in ('chat', 'image', 'video', 'voice', 'lipsync')),
  tier text not null check (tier in ('draft', 'final')),
  endpoint text not null,
  latest_amount_usd numeric(12, 6),
  credit_price numeric(12, 4),
  live_enabled boolean not null default false
);

create table credit_packs (
  id text primary key,
  paystack_amount_subunit integer not null,
  currency text not null,
  credits numeric(12, 4) not null
);

create table merges (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  job_id uuid references jobs(id),
  storage_path text,
  status text not null
);

alter table organizations enable row level security;
-- Repeat ENABLE ROW LEVEL SECURITY on every table above.
-- Policy shape: organization_id in (select organization_id from memberships where user_id = auth.uid())
```

Storage bucket `productions` is private. Object key: `{organization_id}/{project_id}/{episode_id}/{job_id}/{filename}`. Storage policies use the same membership subquery. The service role is used by Modal and is not shipped to the browser.

`ledger_hold(organization_id, job_id, credits, balance_kind)` runs in one transaction: lock the organization's ledger rows, compute available, insert the pending debit, or raise `balance_insufficient`. The concurrency check counts `jobs` in `queued` or `running` for that organization inside the same transaction.

Indexes: `jobs (organization_id, status)`, `jobs (episode_id, created_at desc)`, `facts (episode_id, still_true)`, `shots (episode_id, number)`.
