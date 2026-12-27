
-- Guest customer chats: each unguessable share link is one isolated conversation.
create table if not exists public.customer_chat_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  customer_name text not null default '' check (char_length(customer_name) <= 80),
  status text not null default 'open' check (status in ('open','closed','revoked')),
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists customer_chat_links_workspace_recent_idx
  on public.customer_chat_links(workspace_id, created_at desc);
create table if not exists public.customer_chat_messages (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.customer_chat_links(id) on delete cascade,
  sender_type text not null check (sender_type in ('business','customer')),
  sender_name text not null check (char_length(sender_name) between 1 and 80),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists customer_chat_messages_link_created_idx
  on public.customer_chat_messages(link_id, created_at asc);
alter table public.customer_chat_links enable row level security;
alter table public.customer_chat_messages enable row level security;
revoke all on public.customer_chat_links, public.customer_chat_messages from public, anon, authenticated;
-- These tables are intentionally accessed only by the server's privileged key.
comment on table public.customer_chat_links is
  'Private one-customer guest chat links. Access only through the VEXUSN server.';
comment on table public.customer_chat_messages is
  'Guest chat messages. Access only through the VEXUSN server.';
