alter table public.visual_styles
  add column brief text not null default '',
  add column look_line text not null default '',
  add column description text not null default '',
  add column rules jsonb not null default '{}'::jsonb,
  add constraint visual_styles_rules_keys check (
    jsonb_typeof(rules) = 'object'
    and (rules - 'lens' - 'movement' - 'light' - 'palette' - 'texture' - 'never') = '{}'::jsonb
  );

create table public.visual_style_references (
  id uuid primary key default gen_random_uuid(),
  style_id uuid not null references public.visual_styles(id),
  organization_id uuid not null references public.organizations(id),
  origin text not null check (origin in ('owner', 'generated')),
  kind text not null check (kind in ('image', 'clip', 'url')),
  role text not null check (role in ('style', 'light', 'camera')),
  take_note text not null default '',
  leave_note text not null default '',
  rights_confirmed boolean not null default false,
  source_url text,
  storage_path text,
  extract text,
  constraint visual_style_references_generated_shape check (
    origin = 'owner'
    or (
      origin = 'generated'
      and kind = 'image'
      and rights_confirmed = false
      and source_url is null
    )
  )
);

create index visual_style_references_style_id_idx
  on public.visual_style_references (style_id);

create index visual_style_references_organization_id_idx
  on public.visual_style_references (organization_id);

create unique index visual_style_references_one_generated_role
  on public.visual_style_references (style_id, role)
  where origin = 'generated';

alter table public.visual_style_references enable row level security;

revoke all on table public.visual_style_references from public, anon, authenticated;

grant select (
  id,
  style_id,
  organization_id,
  origin,
  kind,
  role,
  take_note,
  leave_note,
  rights_confirmed,
  source_url,
  extract
) on table public.visual_style_references to authenticated;

create policy visual_style_references_select_authenticated
on public.visual_style_references
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

alter table public.jobs drop constraint jobs_stage_check;

alter table public.jobs
  add constraint jobs_stage_check
  check (stage in (
    'rewrite', 'extract', 'sheet', 'still', 'motion',
    'video', 'voice', 'lipsync', 'ingest', 'merge', 'prompt', 'storyboard', 'style'
  ));

alter table public.jobs
  add column visual_style_id uuid null references public.visual_styles(id),
  add column style_part text null,
  add constraint jobs_style_part_check
    check (style_part is null or style_part in ('text', 'style', 'light', 'camera')),
  add constraint jobs_style_link_check
    check (
      (stage = 'style' and visual_style_id is not null and style_part is not null)
      or
      (stage is distinct from 'style' and visual_style_id is null and style_part is null)
    );

create index jobs_visual_style_id_idx on public.jobs (visual_style_id);

insert into storage.buckets (id, name, public)
values ('style-references', 'style-references', false)
on conflict (id) do update set public = false;

drop function public.add_visual_style(text, text);

create function public.add_visual_style(
  name text,
  prompt_fragment text default '',
  brief text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(add_visual_style.name);
  requested_fragment text := btrim(coalesce(add_visual_style.prompt_fragment, ''));
  requested_brief text := btrim(coalesce(add_visual_style.brief, ''));
  next_position integer;
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_visual_style';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_org::text, 0));

  select coalesce(max(visual_styles.position), 0) + 1
    into next_position
  from public.visual_styles
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null;

  insert into public.visual_styles (
    organization_id,
    name,
    prompt_fragment,
    brief,
    look_line,
    description,
    rules,
    position,
    retired_at
  )
  values (
    caller_org,
    requested_name,
    requested_fragment,
    requested_brief,
    '',
    '',
    '{}'::jsonb,
    next_position,
    null
  )
  returning id into created_id;

  return created_id;
end;
$$;

revoke all on function public.add_visual_style(text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.add_visual_style(text, text, text) to authenticated;

drop function public.update_visual_style(uuid, text, text);

create function public.update_visual_style(
  style_id uuid,
  name text,
  prompt_fragment text,
  look_line text default null,
  description text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_name text := btrim(update_visual_style.name);
  requested_fragment text := btrim(coalesce(update_visual_style.prompt_fragment, ''));
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_visual_style';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = update_visual_style.style_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  update public.visual_styles
  set name = requested_name,
      prompt_fragment = requested_fragment,
      look_line = case
        when update_visual_style.look_line is null then visual_styles.look_line
        else btrim(update_visual_style.look_line)
      end,
      description = case
        when update_visual_style.description is null then visual_styles.description
        else btrim(update_visual_style.description)
      end
  where visual_styles.id = target_id;
end;
$$;

revoke all on function public.update_visual_style(uuid, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_visual_style(uuid, text, text, text, text) to authenticated;

create or replace function public.create_project(
  name text,
  aspect_ratio text,
  visual_style_id uuid,
  genre text default null,
  logline text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  requested_name text := btrim(create_project.name);
  requested_ratio text := create_project.aspect_ratio;
  requested_style_id uuid := create_project.visual_style_id;
  requested_genre text := nullif(btrim(coalesce(create_project.genre, '')), '');
  requested_logline text := nullif(btrim(coalesce(create_project.logline, '')), '');
  membership_count integer;
  caller_org uuid;
  resolved_style_id uuid;
  style_fragment text;
  created_project_id uuid;
  created_season_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if requested_name is null or requested_name = '' then
    raise exception 'blank_name';
  end if;

  if requested_ratio is distinct from '16:9' and requested_ratio is distinct from '9:16' then
    raise exception 'invalid_aspect_ratio';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  if requested_style_id is null then
    raise exception 'forbidden';
  end if;

  select visual_styles.id, visual_styles.prompt_fragment
    into resolved_style_id, style_fragment
  from public.visual_styles
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null
    and visual_styles.id = requested_style_id;

  if resolved_style_id is null then
    raise exception 'forbidden';
  end if;

  if style_fragment is null or btrim(style_fragment) = '' then
    raise exception 'style_not_ready';
  end if;

  insert into public.projects (
    organization_id,
    name,
    genre,
    logline,
    cover_path,
    aspect_ratio,
    visual_style_id,
    prompt_pack_id
  )
  values (
    caller_org,
    requested_name,
    requested_genre,
    requested_logline,
    null,
    requested_ratio,
    resolved_style_id,
    null
  )
  returning id into created_project_id;

  insert into public.seasons (project_id, organization_id, position, boundary)
  values (created_project_id, caller_org, 1, '')
  returning id into created_season_id;

  insert into public.episodes (season_id, organization_id, position, title)
  values (created_season_id, caller_org, 1, 'Episode 1');

  return created_project_id;
end;
$$;

revoke all on function public.create_project(text, text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(text, text, uuid, text, text) to authenticated;

create function public.add_visual_style_reference(
  style_id uuid,
  kind text,
  role text,
  take_note text,
  leave_note text,
  rights_confirmed boolean,
  source_url text,
  storage_path text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  requested_kind text := btrim(coalesce(add_visual_style_reference.kind, ''));
  requested_role text := btrim(coalesce(add_visual_style_reference.role, ''));
  requested_take text := btrim(coalesce(add_visual_style_reference.take_note, ''));
  requested_leave text := btrim(coalesce(add_visual_style_reference.leave_note, ''));
  requested_url text := nullif(btrim(coalesce(add_visual_style_reference.source_url, '')), '');
  requested_path text := nullif(btrim(coalesce(add_visual_style_reference.storage_path, '')), '');
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  if requested_kind not in ('image', 'clip', 'url')
     or requested_role not in ('style', 'light', 'camera') then
    raise exception 'invalid_reference';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = add_visual_style_reference.style_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  if requested_kind = 'url' then
    if requested_url is null or requested_url !~ '^https?://' then
      raise exception 'invalid_reference';
    end if;
    if requested_path is not null then
      raise exception 'invalid_reference';
    end if;
  else
    if requested_path is null
       or requested_path !~ ('^' || caller_org::text || '/' || target_id::text || '/owner/[A-Za-z0-9-]+$')
       or requested_url is not null then
      raise exception 'invalid_reference';
    end if;
  end if;

  insert into public.visual_style_references (
    style_id,
    organization_id,
    origin,
    kind,
    role,
    take_note,
    leave_note,
    rights_confirmed,
    source_url,
    storage_path,
    extract
  )
  values (
    target_id,
    caller_org,
    'owner',
    requested_kind,
    requested_role,
    requested_take,
    requested_leave,
    coalesce(add_visual_style_reference.rights_confirmed, false),
    requested_url,
    requested_path,
    null
  )
  returning id into created_id;

  return created_id;
end;
$$;

revoke all on function public.add_visual_style_reference(uuid, text, text, text, text, boolean, text, text) from public, anon, authenticated, service_role;
grant execute on function public.add_visual_style_reference(uuid, text, text, text, text, boolean, text, text) to authenticated;

create function public.set_visual_style_reference_extract(
  reference_id uuid,
  page_extract text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  caller_org uuid;
  caller_role text;
  membership_count integer;
  target_id uuid;
  target_org uuid;
  target_kind text;
  target_origin text;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select
    visual_style_references.id,
    visual_style_references.organization_id,
    visual_style_references.kind,
    visual_style_references.origin
  into target_id, target_org, target_kind, target_origin
  from public.visual_style_references
  where visual_style_references.id = set_visual_style_reference_extract.reference_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_origin is distinct from 'owner' or target_kind is distinct from 'url' then
    raise exception 'invalid_reference';
  end if;

  update public.visual_style_references
  set extract = btrim(coalesce(set_visual_style_reference_extract.page_extract, ''))
  where visual_style_references.id = target_id;
end;
$$;

revoke all on function public.set_visual_style_reference_extract(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_visual_style_reference_extract(uuid, text) to authenticated;

create function public.enqueue_style_develop(style_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  caller_role text;
  target_id uuid;
  target_org uuid;
  target_retired timestamptz;
  routed_id text;
  catalog_endpoint text;
  catalog_amount numeric(12, 6);
  catalog_price numeric(12, 4);
  image_endpoint text;
  image_amount numeric(12, 6);
  image_price numeric(12, 4);
  draft_count integer;
  available_credits numeric(12, 4);
  created_job_id uuid;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id, memberships.role
    into caller_org, caller_role
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  if caller_role is distinct from 'owner' then
    raise exception 'not_owner';
  end if;

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = enqueue_style_develop.style_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if target_retired is not null then
    raise exception 'style_retired';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.visual_style_id = target_id
      and jobs.stage = 'style'
      and jobs.status in ('queued', 'running')
  ) then
    raise exception 'style_running';
  end if;

  if exists (
    select 1
    from public.jobs
    where jobs.visual_style_id = target_id
      and jobs.stage = 'style'
      and jobs.status = 'recoverable'
  ) then
    raise exception 'recoverable';
  end if;

  select task_routes.model_id into routed_id
  from public.task_routes
  where task_routes.stage = 'rewrite'
    and task_routes.tier = 'draft';

  if routed_id is not null then
    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.id = routed_id
      and model_catalog.modality = 'chat'
      and model_catalog.retired_at is null;
  else
    select count(*) into draft_count
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if draft_count <> 1 then
      raise exception 'below_cost';
    end if;

    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into catalog_endpoint, catalog_amount, catalog_price
    from public.model_catalog
    where model_catalog.modality = 'chat'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;
  end if;

  if catalog_endpoint is null
     or catalog_price is null
     or catalog_price <= 0
     or (catalog_amount is not null and catalog_price <= catalog_amount) then
    raise exception 'below_cost';
  end if;

  routed_id := null;
  select task_routes.model_id into routed_id
  from public.task_routes
  where task_routes.stage = 'still'
    and task_routes.tier = 'draft';

  if routed_id is not null then
    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into image_endpoint, image_amount, image_price
    from public.model_catalog
    where model_catalog.id = routed_id
      and model_catalog.modality = 'image'
      and model_catalog.retired_at is null;
  else
    select count(*) into draft_count
    from public.model_catalog
    where model_catalog.modality = 'image'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;

    if draft_count <> 1 then
      raise exception 'below_cost';
    end if;

    select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
      into image_endpoint, image_amount, image_price
    from public.model_catalog
    where model_catalog.modality = 'image'
      and model_catalog.tier = 'draft'
      and model_catalog.retired_at is null;
  end if;

  if image_endpoint is null
     or image_price is null
     or image_price <= 0
     or (image_amount is not null and image_price <= image_amount) then
    raise exception 'below_cost';
  end if;

  perform 1
  from public.organizations
  where organizations.id = caller_org
  for update;

  perform 1
  from public.ledger_entries
  where ledger_entries.organization_id = caller_org
  for update;

  select coalesce(sum(
    case
      when ledger_entries.kind in ('grant', 'purchase') then ledger_entries.credits
      when ledger_entries.kind = 'debit' then -ledger_entries.credits
      when ledger_entries.kind = 'void' then ledger_entries.credits
      else 0
    end
  ), 0) into available_credits
  from public.ledger_entries
  where ledger_entries.organization_id = caller_org
    and ledger_entries.balance_kind = 'sandbox';

  if available_credits < catalog_price + (3 * image_price) then
    raise exception 'balance_insufficient';
  end if;

  insert into public.jobs (
    organization_id,
    episode_id,
    shot_id,
    stage,
    status,
    amount_usd,
    credit_charge,
    balance_kind,
    muapi_endpoint,
    muapi_request_id,
    output_path,
    provider_billed,
    failure_code,
    failure_reason,
    extract_kind,
    asset_id,
    visual_style_id,
    style_part
  )
  values (
    caller_org,
    null,
    null,
    'style',
    'queued',
    null,
    catalog_price,
    'sandbox',
    catalog_endpoint,
    null,
    null,
    false,
    null,
    null,
    null,
    null,
    target_id,
    'text'
  )
  returning id into created_job_id;

  perform public.ledger_hold(caller_org, created_job_id, catalog_price, 'sandbox');

  return created_job_id;
end;
$$;

revoke all on function public.enqueue_style_develop(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_style_develop(uuid) to authenticated;

create function public.apply_style_develop(
  job_id uuid,
  status text,
  amount_usd numeric,
  provider_billed boolean,
  failure_code text,
  failure_reason text,
  void_debit boolean,
  output_text text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_job_id uuid;
  target_org uuid;
  target_stage text;
  target_status text;
  target_charge numeric;
  target_style_id uuid;
  target_part text;
  style_org uuid;
  normalized text;
  line text;
  lines text[];
  matched text[];
  current_label text := '';
  chunks jsonb := '{}'::jsonb;
  parsed_look text;
  parsed_description text;
  parsed_prompt text;
  parsed_lens text;
  parsed_movement text;
  parsed_light text;
  parsed_palette text;
  parsed_texture text;
  parsed_never text;
  routed_id text;
  image_endpoint text;
  image_amount numeric(12, 6);
  image_price numeric(12, 4);
  draft_count integer;
  picture_part text;
  picture_job_id uuid;
  picture_path text;
  picture_ids uuid[] := array[]::uuid[];
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  if apply_style_develop.status not in (
    'queued', 'running', 'succeeded', 'failed', 'blocked', 'recoverable'
  ) then
    raise exception 'invalid_status';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  select
    jobs.id,
    jobs.organization_id,
    jobs.stage,
    jobs.status,
    jobs.credit_charge,
    jobs.visual_style_id,
    jobs.style_part
  into
    target_job_id,
    target_org,
    target_stage,
    target_status,
    target_charge,
    target_style_id,
    target_part
  from public.jobs
  where jobs.id = apply_style_develop.job_id
  for update;

  if target_job_id is null
     or target_org is distinct from caller_org
     or target_stage is distinct from 'style'
     or target_style_id is null
     or target_part is null
     or target_status not in ('queued', 'running', 'recoverable') then
    raise exception 'job_not_found';
  end if;

  select visual_styles.organization_id into style_org
  from public.visual_styles
  where visual_styles.id = target_style_id
  for update;

  if style_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if apply_style_develop.status = 'succeeded'
     and (
       apply_style_develop.provider_billed is distinct from true
       or apply_style_develop.amount_usd is null
       or target_charge <= apply_style_develop.amount_usd
     ) then
    raise exception 'below_cost';
  end if;

  if apply_style_develop.status = 'succeeded' and target_part = 'text' then
    normalized := replace(replace(coalesce(apply_style_develop.output_text, ''), E'\r\n', E'\n'), E'\r', E'\n');
    lines := regexp_split_to_array(normalized, E'\n');
    foreach line in array lines loop
      matched := regexp_match(line, '^(Look|Description|Lens|Movement|Light|Palette|Texture|Never|Prompt):(.*)$');
      if matched is not null then
        current_label := matched[1];
        if chunks ? current_label then
          chunks := jsonb_set(
            chunks,
            array[current_label],
            to_jsonb(btrim(coalesce(chunks->>current_label, '') || E'\n' || btrim(matched[2])))
          );
        else
          chunks := jsonb_set(chunks, array[current_label], to_jsonb(btrim(matched[2])));
        end if;
      elsif current_label <> '' then
        chunks := jsonb_set(
          chunks,
          array[current_label],
          to_jsonb(btrim(coalesce(chunks->>current_label, '') || E'\n' || line))
        );
      end if;
    end loop;

    parsed_look := btrim(coalesce(chunks->>'Look', ''));
    parsed_description := btrim(coalesce(chunks->>'Description', ''));
    parsed_prompt := btrim(coalesce(chunks->>'Prompt', ''));
    parsed_lens := btrim(coalesce(chunks->>'Lens', ''));
    parsed_movement := btrim(coalesce(chunks->>'Movement', ''));
    parsed_light := btrim(coalesce(chunks->>'Light', ''));
    parsed_palette := btrim(coalesce(chunks->>'Palette', ''));
    parsed_texture := btrim(coalesce(chunks->>'Texture', ''));
    parsed_never := btrim(coalesce(chunks->>'Never', ''));

    if parsed_look = '' or parsed_description = '' or parsed_prompt = '' then
      raise exception 'blank_prompt';
    end if;

    routed_id := null;
    select task_routes.model_id into routed_id
    from public.task_routes
    where task_routes.stage = 'still'
      and task_routes.tier = 'draft';

    if routed_id is not null then
      select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
        into image_endpoint, image_amount, image_price
      from public.model_catalog
      where model_catalog.id = routed_id
        and model_catalog.modality = 'image'
        and model_catalog.retired_at is null;
    else
      select count(*) into draft_count
      from public.model_catalog
      where model_catalog.modality = 'image'
        and model_catalog.tier = 'draft'
        and model_catalog.retired_at is null;

      if draft_count <> 1 then
        raise exception 'below_cost';
      end if;

      select model_catalog.endpoint, model_catalog.latest_amount_usd, model_catalog.credit_price
        into image_endpoint, image_amount, image_price
      from public.model_catalog
      where model_catalog.modality = 'image'
        and model_catalog.tier = 'draft'
        and model_catalog.retired_at is null;
    end if;

    if image_endpoint is null
       or image_price is null
       or image_price <= 0
       or (image_amount is not null and image_price <= image_amount) then
      raise exception 'below_cost';
    end if;

    update public.visual_styles
    set look_line = parsed_look,
        description = parsed_description,
        prompt_fragment = parsed_prompt,
        rules = jsonb_build_object(
          'lens', parsed_lens,
          'movement', parsed_movement,
          'light', parsed_light,
          'palette', parsed_palette,
          'texture', parsed_texture,
          'never', parsed_never
        )
    where visual_styles.id = target_style_id;

    foreach picture_part in array array['style', 'light', 'camera'] loop
      insert into public.jobs (
        organization_id,
        episode_id,
        shot_id,
        stage,
        status,
        amount_usd,
        credit_charge,
        balance_kind,
        muapi_endpoint,
        muapi_request_id,
        output_path,
        provider_billed,
        failure_code,
        failure_reason,
        extract_kind,
        asset_id,
        visual_style_id,
        style_part
      )
      values (
        caller_org,
        null,
        null,
        'style',
        'blocked',
        null,
        image_price,
        'sandbox',
        image_endpoint,
        null,
        null,
        false,
        null,
        null,
        null,
        null,
        target_style_id,
        picture_part
      )
      returning id into picture_job_id;

      perform public.ledger_hold(caller_org, picture_job_id, image_price, 'sandbox');
      picture_ids := picture_ids || picture_job_id;
    end loop;

    update public.jobs
    set status = 'queued',
        updated_at = now()
    where jobs.id = any(picture_ids);
  elsif apply_style_develop.status = 'succeeded' and target_part in ('style', 'light', 'camera') then
    picture_path := caller_org::text || '/' || target_style_id::text || '/generated/' || target_part;

    insert into public.visual_style_references (
      style_id,
      organization_id,
      origin,
      kind,
      role,
      take_note,
      leave_note,
      rights_confirmed,
      source_url,
      storage_path,
      extract
    )
    values (
      target_style_id,
      caller_org,
      'generated',
      'image',
      target_part,
      '',
      '',
      false,
      null,
      picture_path,
      null
    )
    on conflict (style_id, role) where origin = 'generated'
    do update set storage_path = excluded.storage_path;
  end if;

  update public.jobs
  set
    status = apply_style_develop.status,
    amount_usd = apply_style_develop.amount_usd,
    provider_billed = apply_style_develop.provider_billed,
    failure_code = apply_style_develop.failure_code,
    failure_reason = apply_style_develop.failure_reason,
    updated_at = now()
  where jobs.id = target_job_id;

  if apply_style_develop.void_debit then
    perform public.ledger_void(target_job_id);
  end if;

  return target_job_id;
end;
$$;

revoke all on function public.apply_style_develop(uuid, text, numeric, boolean, text, text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.apply_style_develop(uuid, text, numeric, boolean, text, text, boolean, text) to authenticated;
