create function public.delete_visual_style(style_id uuid)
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

  select visual_styles.id, visual_styles.organization_id, visual_styles.retired_at
    into target_id, target_org, target_retired
  from public.visual_styles
  where visual_styles.id = delete_visual_style.style_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;

  if exists (
    select 1 from public.projects
    where projects.visual_style_id = target_id
  ) then
    raise exception 'style_in_use';
  end if;

  if exists (
    select 1
    from public.jobs
    join public.ledger_entries on ledger_entries.job_id = jobs.id
    where jobs.visual_style_id = target_id
  ) then
    raise exception 'style_in_use';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller_org::text, 0));

  delete from public.jobs
  where jobs.visual_style_id = target_id;

  delete from public.visual_style_references
  where visual_style_references.style_id = target_id;

  delete from public.visual_styles
  where visual_styles.id = target_id;

  if target_retired is not null then
    return;
  end if;

  alter table public.visual_styles drop constraint visual_styles_active_position;

  with ranked as (
    select visual_styles.id, row_number() over (order by visual_styles.position) as rn
    from public.visual_styles
    where visual_styles.organization_id = caller_org
      and visual_styles.retired_at is null
  )
  update public.visual_styles as style
  set position = -ranked.rn
  from ranked
  where style.id = ranked.id;

  update public.visual_styles
  set position = -position
  where visual_styles.organization_id = caller_org
    and visual_styles.retired_at is null
    and visual_styles.position < 0;

  alter table public.visual_styles
    add constraint visual_styles_active_position
    check (
      (retired_at is null and position is not null and position > 0)
      or
      (retired_at is not null and position is null)
    );
end;
$$;

revoke all on function public.delete_visual_style(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_visual_style(uuid) to authenticated;

delete from public.visual_style_references
where style_id in (
  select visual_styles.id
  from public.visual_styles
  where visual_styles.retired_at is not null
    and not exists (
      select 1 from public.projects
      where projects.visual_style_id = visual_styles.id
    )
    and not exists (
      select 1 from public.jobs
      where jobs.visual_style_id = visual_styles.id
    )
);

delete from public.visual_styles
where visual_styles.retired_at is not null
  and not exists (
    select 1 from public.projects
    where projects.visual_style_id = visual_styles.id
  )
  and not exists (
    select 1 from public.jobs
    where jobs.visual_style_id = visual_styles.id
  );
