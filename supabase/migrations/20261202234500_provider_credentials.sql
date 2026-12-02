-- Provider credentials. The super-admin server action is the only writer.
-- anon and authenticated have no privileges. Ciphertext is not selectable by them.

create table public.providers (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  base_url text not null check (base_url ~ '^https://[^[:space:]]+$' and char_length(base_url) <= 300),
  auth_scheme text not null check (auth_scheme in ('bearer', 'x-api-key')),
  kind text not null check (kind in ('built_in', 'custom'))
);

create table public.provider_credentials (
  provider_id text primary key references public.providers (id),
  secret_ciphertext text not null check (char_length(secret_ciphertext) between 1 and 8000),
  secret_suffix text not null check (char_length(secret_suffix) = 4 and secret_suffix !~ '[[:space:]]'),
  key_mode text check (key_mode in ('sandbox', 'production')),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  constraint provider_credentials_muapi_key_mode check (
    provider_id <> 'muapi' or key_mode is not null
  )
);

create index provider_credentials_updated_by_idx
  on public.provider_credentials (updated_by);

insert into public.providers (id, name, base_url, auth_scheme, kind) values
  ('muapi', 'MuAPI', 'https://api.muapi.ai', 'x-api-key', 'built_in'),
  ('grok', 'xAI Grok', 'https://api.x.ai/v1', 'bearer', 'built_in'),
  ('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com', 'x-api-key', 'built_in'),
  ('openai', 'OpenAI', 'https://api.openai.com/v1', 'bearer', 'built_in'),
  ('fal', 'Fal', 'https://api.fal.ai/v1', 'x-api-key', 'built_in');

alter table public.providers enable row level security;
alter table public.provider_credentials enable row level security;

revoke all on table public.providers from public, anon, authenticated;
revoke all on table public.provider_credentials from public, anon, authenticated;

grant select, insert, update, delete on table public.providers to service_role;
grant select, insert, update, delete on table public.provider_credentials to service_role;

alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check
  check (action in (
    'platform_admin.grant',
    'platform_admin.revoke',
    'provider_credential.replace',
    'provider_credential.remove'
  ));

alter table public.audit_events drop constraint audit_events_target_type_check;
alter table public.audit_events add constraint audit_events_target_type_check
  check (target_type in ('user', 'provider'));

create or replace function public.replace_provider_credential(
  actor_user_id uuid,
  provider_id text,
  base_url text,
  auth_scheme text,
  secret_ciphertext text,
  secret_suffix text,
  key_mode text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_id text := btrim(replace_provider_credential.provider_id);
  requested_base text := btrim(replace_provider_credential.base_url);
  requested_scheme text := btrim(replace_provider_credential.auth_scheme);
  requested_secret text := replace_provider_credential.secret_ciphertext;
  requested_suffix text := replace_provider_credential.secret_suffix;
  requested_mode text := nullif(btrim(coalesce(replace_provider_credential.key_mode, '')), '');
  provider_kind text;
  existing_secret text;
  existing_suffix text;
begin
  if actor_user_id is null or not exists (
    select 1 from public.platform_admins where platform_admins.user_id = actor_user_id
  ) then
    raise exception 'not_platform_admin';
  end if;

  select providers.kind into provider_kind
  from public.providers
  where providers.id = requested_id;

  if provider_kind is null then
    raise exception 'unknown_provider';
  end if;

  if requested_base is null
    or requested_base !~ '^https://[^[:space:]]+$'
    or char_length(requested_base) > 300
    or position('@' in requested_base) > 0 then
    raise exception 'invalid_base_url';
  end if;

  if requested_scheme not in ('bearer', 'x-api-key') then
    raise exception 'invalid_auth_scheme';
  end if;

  if requested_id = 'muapi' and requested_scheme <> 'x-api-key' then
    raise exception 'invalid_auth_scheme';
  end if;

  if requested_id in ('grok', 'openai') and requested_scheme <> 'bearer' then
    raise exception 'invalid_auth_scheme';
  end if;

  if requested_id = 'muapi' and (requested_mode is null or requested_mode not in ('sandbox', 'production')) then
    raise exception 'key_mode_required';
  end if;

  if requested_id <> 'muapi' then
    requested_mode := null;
  end if;

  select provider_credentials.secret_ciphertext, provider_credentials.secret_suffix
    into existing_secret, existing_suffix
  from public.provider_credentials
  where provider_credentials.provider_id = requested_id;

  if requested_secret is null or btrim(requested_secret) = '' then
    if existing_secret is null then
      raise exception 'missing_secret';
    end if;
    requested_secret := existing_secret;
    requested_suffix := existing_suffix;
  elsif requested_suffix is null
    or char_length(requested_suffix) <> 4
    or requested_suffix ~ '[[:space:]]' then
    raise exception 'invalid_suffix';
  end if;

  update public.providers
  set base_url = requested_base,
      auth_scheme = requested_scheme
  where providers.id = requested_id;

  insert into public.provider_credentials (
    provider_id,
    secret_ciphertext,
    secret_suffix,
    key_mode,
    updated_at,
    updated_by
  ) values (
    requested_id,
    requested_secret,
    requested_suffix,
    requested_mode,
    now(),
    actor_user_id
  )
  on conflict (provider_id) do update
  set secret_ciphertext = excluded.secret_ciphertext,
      secret_suffix = excluded.secret_suffix,
      key_mode = excluded.key_mode,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    actor_user_id,
    'provider_credential.replace',
    'provider',
    requested_id,
    'Replaced the provider credential'
  );
end;
$$;

create or replace function public.remove_provider_credential(
  actor_user_id uuid,
  provider_id text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_id text := btrim(remove_provider_credential.provider_id);
  removed integer;
begin
  if actor_user_id is null or not exists (
    select 1 from public.platform_admins where platform_admins.user_id = actor_user_id
  ) then
    raise exception 'not_platform_admin';
  end if;

  if not exists (select 1 from public.providers where providers.id = requested_id) then
    raise exception 'unknown_provider';
  end if;

  delete from public.provider_credentials
  where provider_credentials.provider_id = requested_id;

  get diagnostics removed = row_count;

  if removed <> 1 then
    raise exception 'missing_credential';
  end if;

  insert into public.audit_events (actor_user_id, action, target_type, target_id, summary)
  values (
    actor_user_id,
    'provider_credential.remove',
    'provider',
    requested_id,
    'Removed the provider credential'
  );
end;
$$;

create or replace function public.add_provider(
  actor_user_id uuid,
  provider_id text,
  provider_name text,
  base_url text,
  auth_scheme text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_id text := btrim(add_provider.provider_id);
  requested_name text := btrim(add_provider.provider_name);
  requested_base text := btrim(add_provider.base_url);
  requested_scheme text := btrim(add_provider.auth_scheme);
begin
  if actor_user_id is null or not exists (
    select 1 from public.platform_admins where platform_admins.user_id = actor_user_id
  ) then
    raise exception 'not_platform_admin';
  end if;

  if requested_id is null or requested_id !~ '^custom-[a-z0-9-]{1,56}$' then
    raise exception 'invalid_provider';
  end if;

  if requested_name is null or char_length(requested_name) > 80 then
    raise exception 'invalid_provider';
  end if;

  if requested_base is null
    or requested_base !~ '^https://[^[:space:]]+$'
    or char_length(requested_base) > 300
    or position('@' in requested_base) > 0 then
    raise exception 'invalid_base_url';
  end if;

  if requested_scheme not in ('bearer', 'x-api-key') then
    raise exception 'invalid_auth_scheme';
  end if;

  insert into public.providers (id, name, base_url, auth_scheme, kind)
  values (requested_id, requested_name, requested_base, requested_scheme, 'custom');
exception
  when unique_violation then
    raise exception 'duplicate_provider';
end;
$$;

revoke all on function public.replace_provider_credential(uuid, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.remove_provider_credential(uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.add_provider(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function public.replace_provider_credential(uuid, text, text, text, text, text, text) to service_role;
grant execute on function public.remove_provider_credential(uuid, text) to service_role;
grant execute on function public.add_provider(uuid, text, text, text, text) to service_role;
