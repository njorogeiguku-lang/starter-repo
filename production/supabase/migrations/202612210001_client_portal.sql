-- Proposal shares are private bearer links. Only the server-side service role
-- can read them; clients reach them through the rate-limited VEXUSN API.
-- Documents are unique by id; add the matching composite key for workspace-safe references.
create unique index if not exists documents_workspace_id_unique on public.documents(workspace_id, id);
create table if not exists public.client_shares (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  document_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  client_name text not null check (char_length(client_name) between 1 and 200),
  client_email text not null default '' check (char_length(client_email) <= 320),
  client_phone text not null default '' check (char_length(client_phone) <= 40),
  active boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, document_id) references public.documents(workspace_id, id) on delete cascade
);
create index if not exists client_shares_workspace_idx on public.client_shares(workspace_id, created_at desc);

create table if not exists public.client_messages (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null,
  workspace_id uuid not null,
  sender text not null check (sender in ('agency', 'client')),
  sender_name text not null check (char_length(sender_name) between 1 and 200),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, share_id) references public.client_shares(workspace_id, id) on delete cascade
);
create index if not exists client_messages_share_created_idx on public.client_messages(share_id, created_at);

alter table public.client_shares enable row level security;
alter table public.client_messages enable row level security;
revoke all on public.client_shares, public.client_messages from public, anon, authenticated;
grant all on public.client_shares, public.client_messages to service_role;

