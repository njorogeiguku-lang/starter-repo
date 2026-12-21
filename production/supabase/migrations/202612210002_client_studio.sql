alter table public.client_shares
  add column if not exists meeting_url text;

create table if not exists public.studio_videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  description text not null check (char_length(description) between 1 and 220),
  video_url text not null check (video_url ~ '^https://'),
  created_at timestamptz not null default now()
);
create index if not exists studio_videos_workspace_created_idx on public.studio_videos(workspace_id, created_at desc);
alter table public.studio_videos enable row level security;
grant select, insert, delete on public.studio_videos to authenticated;
drop policy if exists studio_videos_member_read on public.studio_videos;
drop policy if exists studio_videos_editor_insert on public.studio_videos;
drop policy if exists studio_videos_editor_delete on public.studio_videos;
create policy studio_videos_member_read on public.studio_videos
  for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy studio_videos_editor_insert on public.studio_videos
  for insert to authenticated with check (created_by = (select auth.uid()) and (select public.can_edit_workspace(workspace_id)));
create policy studio_videos_editor_delete on public.studio_videos
  for delete to authenticated using ((select public.can_edit_workspace(workspace_id)));

create table if not exists public.ad_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('meta', 'google', 'tiktok', 'linkedin')),
  service text not null check (char_length(service) between 1 and 120),
  audience text not null check (char_length(audience) between 1 and 160),
  daily_budget text not null default '' check (char_length(daily_budget) <= 40),
  headline text not null check (char_length(headline) between 1 and 65),
  body text not null check (char_length(body) between 1 and 1200),
  created_at timestamptz not null default now()
);
create index if not exists ad_drafts_workspace_created_idx on public.ad_drafts(workspace_id, created_at desc);
alter table public.ad_drafts enable row level security;
grant select, insert, delete on public.ad_drafts to authenticated;
drop policy if exists ad_drafts_member_read on public.ad_drafts;
drop policy if exists ad_drafts_editor_insert on public.ad_drafts;
drop policy if exists ad_drafts_editor_delete on public.ad_drafts;
create policy ad_drafts_member_read on public.ad_drafts
  for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy ad_drafts_editor_insert on public.ad_drafts
  for insert to authenticated with check (created_by = (select auth.uid()) and (select public.can_edit_workspace(workspace_id)));
create policy ad_drafts_editor_delete on public.ad_drafts
  for delete to authenticated using ((select public.can_edit_workspace(workspace_id)));

comment on table public.studio_videos is 'Workspace-scoped public service showcase links; only HTTPS YouTube and Vimeo links are accepted by the app.';
comment on table public.ad_drafts is 'Workspace-scoped advertising copy drafts; publishing is handled in the selected advertising platform.';
