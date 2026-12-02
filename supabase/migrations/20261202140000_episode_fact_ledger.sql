create table public.facts (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.episodes(id),
  organization_id uuid not null references public.organizations(id),
  kind text not null check (kind in ('motive', 'wardrobe', 'prop', 'event')),
  subject text not null,
  statement text not null,
  still_true boolean not null default true,
  source_episode_id uuid not null references public.episodes(id)
);

create index facts_episode_still_true on public.facts (episode_id, still_true);

create index facts_organization_id_idx on public.facts (organization_id);

create index facts_source_episode_id_idx on public.facts (source_episode_id);

alter table public.facts enable row level security;

revoke all on table public.facts from public, anon, authenticated;

grant select on table public.facts to authenticated;

create policy facts_select_authenticated
on public.facts
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create function public.save_episode_fact(
  episode_id uuid,
  fact_id uuid,
  kind text,
  subject text,
  statement text,
  still_true boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
  trimmed_subject text;
  trimmed_statement text;
  stored_id uuid;
  stored_episode_id uuid;
  stored_kind text;
  stored_subject text;
  stored_statement text;
  stored_still_true boolean;
  stored_source_episode_id uuid;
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

  select episodes.id, episodes.organization_id, episodes.script_locked_at
    into target_id, target_org, locked_at
  from public.episodes
  where episodes.id = save_episode_fact.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  trimmed_subject := btrim(save_episode_fact.subject);
  trimmed_statement := btrim(save_episode_fact.statement);

  if trimmed_subject is null
     or trimmed_subject = ''
     or trimmed_statement is null
     or trimmed_statement = ''
     or save_episode_fact.kind is null
     or save_episode_fact.kind not in ('motive', 'wardrobe', 'prop', 'event')
     or save_episode_fact.still_true is null then
    raise exception 'invalid_fact';
  end if;

  if save_episode_fact.fact_id is null then
    insert into public.facts (
      episode_id,
      organization_id,
      kind,
      subject,
      statement,
      still_true,
      source_episode_id
    ) values (
      target_id,
      caller_org,
      save_episode_fact.kind,
      trimmed_subject,
      trimmed_statement,
      save_episode_fact.still_true,
      target_id
    )
    returning
      facts.id,
      facts.episode_id,
      facts.kind,
      facts.subject,
      facts.statement,
      facts.still_true,
      facts.source_episode_id
    into
      stored_id,
      stored_episode_id,
      stored_kind,
      stored_subject,
      stored_statement,
      stored_still_true,
      stored_source_episode_id;
  else
    update public.facts
    set
      kind = save_episode_fact.kind,
      subject = trimmed_subject,
      statement = trimmed_statement,
      still_true = save_episode_fact.still_true
    where facts.id = save_episode_fact.fact_id
      and facts.episode_id = target_id
      and facts.organization_id = caller_org
    returning
      facts.id,
      facts.episode_id,
      facts.kind,
      facts.subject,
      facts.statement,
      facts.still_true,
      facts.source_episode_id
    into
      stored_id,
      stored_episode_id,
      stored_kind,
      stored_subject,
      stored_statement,
      stored_still_true,
      stored_source_episode_id;

    if not found then
      raise exception 'fact_not_found';
    end if;
  end if;

  return jsonb_build_object(
    'id', stored_id,
    'episodeId', stored_episode_id,
    'kind', stored_kind,
    'subject', stored_subject,
    'statement', stored_statement,
    'stillTrue', stored_still_true,
    'sourceEpisodeId', stored_source_episode_id
  );
end;
$$;

revoke all on function public.save_episode_fact(uuid, uuid, text, text, text, boolean) from public, anon, authenticated, service_role;

grant execute on function public.save_episode_fact(uuid, uuid, text, text, text, boolean) to authenticated;
