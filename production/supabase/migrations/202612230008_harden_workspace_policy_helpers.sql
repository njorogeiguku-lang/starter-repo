-- Keep privileged membership lookups outside the exposed PostgREST schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace
      and m.user_id = (select auth.uid())
  );
$function$;

create or replace function private.can_edit_workspace(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  );
$function$;

create or replace function private.can_admin_workspace(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  );
$function$;

revoke all on function private.is_workspace_member(uuid) from public, anon;
revoke all on function private.can_edit_workspace(uuid) from public, anon;
revoke all on function private.can_admin_workspace(uuid) from public, anon;
grant execute on function private.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function private.can_edit_workspace(uuid) to authenticated, service_role;
grant execute on function private.can_admin_workspace(uuid) to authenticated, service_role;

-- Exposed wrappers are invoker functions only; privileged table reads occur in private helpers.
create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.is_workspace_member(target_workspace);
$function$;

create or replace function public.can_edit_workspace(target_workspace uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.can_edit_workspace(target_workspace);
$function$;

create or replace function public.can_admin_workspace(target_workspace uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.can_admin_workspace(target_workspace);
$function$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
revoke all on function public.can_edit_workspace(uuid) from public, anon;
revoke all on function public.can_admin_workspace(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function public.can_edit_workspace(uuid) to authenticated, service_role;
grant execute on function public.can_admin_workspace(uuid) to authenticated, service_role;
