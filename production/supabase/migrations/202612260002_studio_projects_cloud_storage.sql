-- Workspace-scoped cloud storage for AI Workspace Studio drafts.
create table if not exists public.studio_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  mode text not null check (mode in ('builder','campaign','affiliate','agents')),
  prompt text not null check (char_length(prompt) between 1 and 6000),
  output text not null check (char_length(output) between 1 and 24000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists studio_projects_workspace_updated_idx
  on public.studio_projects (workspace_id, updated_at desc);

alter table public.studio_projects enable row level security;

grant select, insert, update, delete on public.studio_projects to authenticated;

create policy studio_projects_member_read on public.studio_projects
  for select to authenticated
  using ((select public.is_workspace_member(workspace_id)));

create policy studio_projects_editor_insert on public.studio_projects
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select public.can_edit_workspace(workspace_id))
  );

create policy studio_projects_editor_update on public.studio_projects
  for update to authenticated
  using ((select public.can_edit_workspace(workspace_id)))
  with check ((select public.can_edit_workspace(workspace_id)));

create policy studio_projects_editor_delete on public.studio_projects
  for delete to authenticated
  using ((select public.can_edit_workspace(workspace_id)));
