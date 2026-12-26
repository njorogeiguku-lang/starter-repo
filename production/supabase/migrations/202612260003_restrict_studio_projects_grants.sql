-- Restrict Studio draft table access to signed-in users; RLS further scopes each operation.
-- Remove inherited default privileges and grant only the operations protected by RLS.
revoke all on table public.studio_projects from anon, authenticated;
grant select, insert, update, delete on table public.studio_projects to authenticated;
