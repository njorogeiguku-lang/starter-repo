-- VEXUSN Meetings: private server-mediated room metadata and WebRTC signalling.
create table if not exists public.vexusn_meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  scheduled_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled','live','ended')),
  invite_hash text not null unique check (invite_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index if not exists vexusn_meetings_workspace_recent_idx on public.vexusn_meetings(workspace_id, created_at desc);
create table if not exists public.vexusn_meeting_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.vexusn_meetings(id) on delete cascade,
  key_hash text not null check (key_hash ~ '^[a-f0-9]{64}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  role text not null default 'guest' check (role in ('host','guest')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at timestamptz
);
create index if not exists vexusn_meeting_participants_active_idx on public.vexusn_meeting_participants(meeting_id, joined_at) where left_at is null;
create table if not exists public.vexusn_meeting_signals (
  id bigserial primary key,
  meeting_id uuid not null references public.vexusn_meetings(id) on delete cascade,
  sender_id uuid not null references public.vexusn_meeting_participants(id) on delete cascade,
  recipient_id uuid references public.vexusn_meeting_participants(id) on delete cascade,
  event_type text not null check (event_type in ('offer','answer','ice','chat','leave')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists vexusn_meeting_signals_poll_idx on public.vexusn_meeting_signals(meeting_id, id);
alter table public.vexusn_meetings enable row level security;
alter table public.vexusn_meeting_participants enable row level security;
alter table public.vexusn_meeting_signals enable row level security;
revoke all on public.vexusn_meetings, public.vexusn_meeting_participants, public.vexusn_meeting_signals from public, anon, authenticated;
comment on table public.vexusn_meetings is 'Private VEXUSN meeting rooms; server-only access.';
comment on table public.vexusn_meeting_participants is 'Meeting participants with hashed ephemeral credentials; server-only access.';
comment on table public.vexusn_meeting_signals is 'Short-lived WebRTC signalling and in-meeting chat; server-only access.';
