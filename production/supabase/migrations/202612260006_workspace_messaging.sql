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
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.vexusn_participants_belong_to_workspace(
  p_workspace_id uuid,
  p_user_ids uuid[]
)
returns boolean
language plpgsql
security definer
set search_path = public, auth
stable
as $$
declare
  member_count integer;
begin
  if (select auth.uid()) is null
     or not ((select auth.uid()) = any(p_user_ids))
     or not (select public.is_workspace_member(p_workspace_id)) then
    return false;
  end if;
  select count(*) into member_count
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id
    and wm.user_id = any(p_user_ids);
  return member_count = cardinality(p_user_ids);
end;
$$;
revoke all on function private.vexusn_participants_belong_to_workspace(uuid, uuid[]) from public, anon;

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
    and (select private.vexusn_participants_belong_to_workspace(
          workspace_conversations.workspace_id, workspace_conversations.participant_user_ids
        ))
  );
create policy workspace_conversations_participant_update on public.workspace_conversations
  for update to authenticated using (
    (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
  ) with check (
    (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
    and (select private.vexusn_participants_belong_to_workspace(
          workspace_conversations.workspace_id, workspace_conversations.participant_user_ids
        ))
  );
create policy workspace_messages_participant_read on public.workspace_messages
  for select to authenticated using (
    exists (
      select 1 from public.workspace_conversations c
      where c.id = public.workspace_messages.conversation_id
        and c.workspace_id = public.workspace_messages.workspace_id
        and (select public.is_workspace_member(c.workspace_id))
        and (select auth.uid()) = any(c.participant_user_ids)
    )
  );
create policy workspace_messages_participant_send on public.workspace_messages
  for insert to authenticated with check (
    sender_user_id = (select auth.uid())
    and exists (
      select 1 from public.workspace_conversations c
      where c.id = public.workspace_messages.conversation_id
        and c.workspace_id = public.workspace_messages.workspace_id
        and (select public.is_workspace_member(c.workspace_id))
        and (select auth.uid()) = any(c.participant_user_ids)
    )
  );
comment on table public.workspace_conversations is
  'Private direct conversations between signed-in members of a VEXUSN workspace.';
comment on table public.workspace_messages is
  'Messages visible only to authenticated participants in a workspace conversation.';

-- Narrow directory lookups to the caller's own workspace; no global user search.
create or replace function public.list_vexusn_workspace_members(p_workspace_id uuid)
returns table(user_id uuid, email text)
language sql
security definer
set search_path = public, auth
stable
as $$
  select wm.user_id, au.email::text
  from public.workspace_members wm
  join auth.users au on au.id = wm.user_id
  where wm.workspace_id = p_workspace_id
    and exists (select 1 from public.workspace_members own
                where own.workspace_id = p_workspace_id and own.user_id = (select auth.uid()))
  order by lower(au.email)
  limit 100;
$$;
revoke all on function public.list_vexusn_workspace_members(uuid) from public, anon;
grant execute on function public.list_vexusn_workspace_members(uuid) to authenticated;

grant execute on function private.vexusn_participants_belong_to_workspace(uuid, uuid[]) to authenticated;
