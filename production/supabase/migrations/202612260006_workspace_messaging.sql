-- Workspace-scoped direct messaging between signed-in VEXUSN workspace members.
create table if not exists public.workspace_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  participant_user_ids uuid[] not null,
  subject text not null default '' check (char_length(subject) <= 120),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (cardinality(participant_user_ids) between 2 and 20),
  check (created_by = any(participant_user_ids))
);
create index if not exists workspace_conversations_workspace_recent_idx
  on public.workspace_conversations (workspace_id, last_message_at desc);
create table if not exists public.workspace_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.workspace_conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists workspace_messages_conversation_created_idx
  on public.workspace_messages (conversation_id, created_at asc);
alter table public.workspace_conversations enable row level security;
alter table public.workspace_messages enable row level security;
grant select, insert, update on public.workspace_conversations to authenticated;
grant select, insert on public.workspace_messages to authenticated;
create policy workspace_conversations_participant_read on public.workspace_conversations
  for select to authenticated using (
    (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
  );
create policy workspace_conversations_participant_create on public.workspace_conversations
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
  );
create policy workspace_conversations_participant_update on public.workspace_conversations
  for update to authenticated using (
    (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
  ) with check (
    (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
  );
create policy workspace_messages_participant_read on public.workspace_messages
  for select to authenticated using (
    sender_user_id = (select auth.uid())
    or exists (
      select 1 from public.workspace_conversations c
      where c.id = conversation_id
        and c.workspace_id = workspace_id
        and (select public.is_workspace_member(c.workspace_id))
        and (select auth.uid()) = any(c.participant_user_ids)
    )
  );
create policy workspace_messages_participant_send on public.workspace_messages
  for insert to authenticated with check (
    sender_user_id = (select auth.uid())
    and exists (
      select 1 from public.workspace_conversations c
      where c.id = conversation_id
        and c.workspace_id = workspace_id
        and (select public.is_workspace_member(c.workspace_id))
        and (select auth.uid()) = any(c.participant_user_ids)
    )
  );
comment on table public.workspace_conversations is
  'Private direct conversations between signed-in members of a VEXUSN workspace.';
comment on table public.workspace_messages is
  'Messages visible only to authenticated participants in a workspace conversation.';
