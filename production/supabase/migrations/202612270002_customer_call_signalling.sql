-- Ephemeral WebRTC signalling for one isolated guest customer chat.
create table if not exists public.customer_chat_call_signals (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.customer_chat_links(id) on delete cascade,
  call_id uuid not null,
  sender_type text not null check (sender_type in ('business','customer')),
  event_type text not null check (event_type in ('offer','answer','ice','hangup','reject')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (pg_column_size(payload) <= 24000)
);
create index if not exists customer_chat_call_signals_poll_idx
  on public.customer_chat_call_signals(link_id, call_id, id);
alter table public.customer_chat_call_signals enable row level security;
revoke all on public.customer_chat_call_signals from public, anon, authenticated;
comment on table public.customer_chat_call_signals is
  'Short-lived WebRTC signalling events. Access only through VEXUSN server; media is peer-to-peer and not stored.';
