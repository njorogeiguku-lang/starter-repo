-- Allow a signed-in user to enroll themselves in an active public storefront's affiliate programme.
-- The initial commission rate is fixed at 10% until workspace-owner controls are implemented.
grant insert on public.affiliates to authenticated;
create policy affiliates_self_enroll on public.affiliates
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and commission_bps = 1000
    and is_active = true
    and exists (
      select 1 from public.storefronts s
      where s.workspace_id = affiliates.workspace_id
        and s.is_active = true
    )
  );
