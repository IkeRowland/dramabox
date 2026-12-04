-- Evaluate auth.uid() once in the billing settings policy.

drop policy billing_settings_select_member on public.billing_settings;

create policy billing_settings_select_member
on public.billing_settings
for select
to authenticated
using (
  public.is_platform_admin()
  or exists (
    select 1
    from public.memberships
    where memberships.user_id = (select auth.uid())
  )
);
