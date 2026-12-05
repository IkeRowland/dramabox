create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  asset_id uuid references public.assets (id) on delete cascade,
  prompt_pack_id uuid references public.prompt_packs (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint favorites_one_target check (
    (asset_id is not null and prompt_pack_id is null)
    or (asset_id is null and prompt_pack_id is not null)
  )
);

create unique index favorites_organization_asset_id
  on public.favorites (organization_id, asset_id);

create unique index favorites_organization_prompt_pack_id
  on public.favorites (organization_id, prompt_pack_id);

create index favorites_asset_id_idx on public.favorites (asset_id);

create index favorites_prompt_pack_id_idx on public.favorites (prompt_pack_id);

alter table public.favorites enable row level security;

revoke all on table public.favorites from public, anon, authenticated;

grant select, insert, delete on table public.favorites to authenticated;

create policy favorites_select_member
on public.favorites
for select
to authenticated
using (organization_id in (select private.caller_organization_ids()));

create policy favorites_insert_member
on public.favorites
for insert
to authenticated
with check (
  organization_id in (select private.caller_organization_ids())
  and (
    (
      asset_id is not null
      and prompt_pack_id is null
      and exists (
        select 1
        from public.assets
        where assets.id = favorites.asset_id
          and assets.organization_id = favorites.organization_id
          and assets.deleted_at is null
      )
    )
    or (
      prompt_pack_id is not null
      and asset_id is null
      and exists (
        select 1
        from public.prompt_packs
        where prompt_packs.id = favorites.prompt_pack_id
          and prompt_packs.organization_id = favorites.organization_id
      )
    )
  )
);

create policy favorites_delete_member
on public.favorites
for delete
to authenticated
using (organization_id in (select private.caller_organization_ids()));

-- A copied prompt pack keeps the source name inside the same organization.
drop index if exists public.prompt_packs_organization_name;
