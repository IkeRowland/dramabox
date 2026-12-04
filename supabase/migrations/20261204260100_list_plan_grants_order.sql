create or replace function public.list_organization_plan_grants(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_platform_admin() then
    raise exception 'not_platform_admin';
  end if;

  if not exists (
    select 1 from public.organizations where organizations.id = target_organization_id
  ) then
    raise exception 'no_organization';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', organization_plan_grants.id,
        'planInterval', organization_plan_grants.plan_interval,
        'term', organization_plan_grants.term,
        'quantity', organization_plan_grants.quantity,
        'endsAt', organization_plan_grants.ends_at,
        'withdrawnAt', organization_plan_grants.withdrawn_at,
        'reason', organization_plan_grants.reason,
        'createdAt', organization_plan_grants.created_at,
        'open', (
          organization_plan_grants.withdrawn_at is null
          and (
            organization_plan_grants.ends_at is null
            or organization_plan_grants.ends_at > now()
          )
        )
      )
      order by organization_plan_grants.created_at desc
    )
    from public.organization_plan_grants
    where organization_plan_grants.organization_id = target_organization_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_organization_plan_grants(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_organization_plan_grants(uuid) to authenticated;
