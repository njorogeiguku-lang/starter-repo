-- Move the internal RLS guard out of the exposed public API schema.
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
grant execute on function private.vexusn_participants_belong_to_workspace(uuid, uuid[]) to authenticated;

drop policy if exists workspace_conversations_participant_create on public.workspace_conversations;
create policy workspace_conversations_participant_create on public.workspace_conversations
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and (select public.is_workspace_member(workspace_id))
    and (select auth.uid()) = any(participant_user_ids)
    and (select private.vexusn_participants_belong_to_workspace(
          workspace_conversations.workspace_id, workspace_conversations.participant_user_ids
        ))
  );

drop policy if exists workspace_conversations_participant_update on public.workspace_conversations;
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

drop function if exists public.vexusn_participants_belong_to_workspace(uuid, uuid[]);
