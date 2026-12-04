create table public.script_revisions (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.episodes(id),
  organization_id uuid not null references public.organizations(id),
  locked_at timestamptz not null,
  body text not null,
  scene_numbers text[] not null
);

create index script_revisions_episode_id_idx on public.script_revisions (episode_id);
create index script_revisions_organization_id_idx on public.script_revisions (organization_id);

alter table public.episodes
  add column script_revision_id uuid null references public.script_revisions(id);

create index episodes_script_revision_id_idx on public.episodes (script_revision_id);

alter table public.jobs
  add column script_revision_id uuid null references public.script_revisions(id);

create index jobs_script_revision_id_idx on public.jobs (script_revision_id);

alter table public.script_revisions enable row level security;

revoke all on table public.script_revisions from public, anon, authenticated;
grant select on table public.script_revisions to authenticated;

create policy script_revisions_select_authenticated
on public.script_revisions
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create or replace function public.scene_headings(script_text text)
returns table (scene_number text, slug text, ordinality bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select
    matched[1],
    btrim(matched[2]),
    lines.ordinality
  from unnest(
    string_to_array(
      replace(replace(coalesce(script_text, ''), chr(13) || chr(10), chr(10)), chr(13), chr(10)),
      chr(10)
    )
  ) with ordinality as lines(line, ordinality)
  cross join lateral regexp_match(
    btrim(lines.line),
    '^## (S[0-9]+[A-Z]?) \| (.*)$'
  ) as matched
  where matched is not null;
$$;

revoke all on function public.scene_headings(text) from public, anon, authenticated, service_role;

create or replace function public.lock_episode_script(
  episode_id uuid,
  confirm_repeat boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  target_season uuid;
  target_position integer;
  target_script text;
  locked_at timestamptz;
  target_status text;
  previous_script text;
  flagged text;
  parsed_numbers text[];
  revision_id uuid;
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

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  select
    episodes.id,
    episodes.organization_id,
    episodes.season_id,
    episodes.position,
    episodes.script,
    episodes.script_locked_at,
    episodes.status
  into
    target_id,
    target_org,
    target_season,
    target_position,
    target_script,
    locked_at,
    target_status
  from public.episodes
  where episodes.id = lock_episode_script.episode_id
  for update;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if btrim(target_script) = '' then
    raise exception 'script_empty';
  end if;

  if locked_at is not null then
    return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
  end if;

  select episodes.script
    into previous_script
  from public.episodes
  where episodes.season_id = target_season
    and episodes.organization_id = caller_org
    and episodes.position < target_position
    and episodes.script_locked_at is not null
  order by episodes.position desc
  limit 1;

  if lock_episode_script.confirm_repeat is distinct from true and previous_script is not null then
    select current_lines.mechanism
      into flagged
    from (
      select
        btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) as mechanism,
        lines.ordinality
      from unnest(
        string_to_array(
          replace(replace(target_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) with ordinality as lines(line, ordinality)
      where starts_with(btrim(lines.line), 'Reversal: ')
        and btrim(substr(btrim(lines.line), char_length('Reversal: ') + 1)) <> ''
    ) as current_lines
    where current_lines.mechanism in (
      select btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1))
      from unnest(
        string_to_array(
          replace(replace(previous_script, chr(13) || chr(10), chr(10)), chr(13), chr(10)),
          chr(10)
        )
      ) as previous_lines(line)
      where starts_with(btrim(previous_lines.line), 'Reversal: ')
        and btrim(substr(btrim(previous_lines.line), char_length('Reversal: ') + 1)) <> ''
    )
    order by current_lines.ordinality
    limit 1;
  end if;

  if flagged is not null then
    raise exception using message = 'reversal_repeat' || chr(10) || flagged;
  end if;

  update public.episodes
  set
    script_locked_at = now(),
    status = 'locked'
  where episodes.id = target_id
  returning episodes.script_locked_at, episodes.status
  into locked_at, target_status;

  select coalesce(array_agg(headings.scene_number order by headings.ordinality), '{}'::text[])
    into parsed_numbers
  from public.scene_headings(target_script) as headings;

  insert into public.script_revisions (
    episode_id,
    organization_id,
    locked_at,
    body,
    scene_numbers
  )
  values (
    target_id,
    caller_org,
    locked_at,
    target_script,
    parsed_numbers
  )
  returning id into revision_id;

  update public.episodes
  set script_revision_id = revision_id
  where episodes.id = target_id;

  return jsonb_build_object('scriptLockedAt', locked_at, 'status', target_status);
end;
$function$;

revoke all on function public.lock_episode_script(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.lock_episode_script(uuid, boolean) to authenticated;
