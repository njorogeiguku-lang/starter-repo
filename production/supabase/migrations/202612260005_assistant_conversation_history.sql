-- Durable, private assistant conversation history for each VEXUSN workspace member.
create table if not exists public.assistant_conversations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  messages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(messages) = 'array' and jsonb_array_length(messages) <= 80),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index if not exists assistant_conversations_workspace_updated_idx
  on public.assistant_conversations (workspace_id, updated_at desc);

alter table public.assistant_conversations enable row level security;
grant select, insert, update, delete on public.assistant_conversations to authenticated;

create policy assistant_conversations_owner_read on public.assistant_conversations
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_workspace_member(workspace_id)));

create policy assistant_conversations_owner_insert on public.assistant_conversations
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_workspace_member(workspace_id)));

create policy assistant_conversations_owner_update on public.assistant_conversations
  for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select public.is_workspace_member(workspace_id)));

create policy assistant_conversations_owner_delete on public.assistant_conversations
  for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.is_workspace_member(workspace_id)));

comment on table public.assistant_conversations is
  'Private assistant history, visible only to its owning user within their workspace.';
