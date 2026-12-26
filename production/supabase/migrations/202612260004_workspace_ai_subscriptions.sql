-- Server-managed AI subscription entitlements.
-- Client roles cannot create or modify plan assignments; only the server's privileged key can.
create table if not exists public.workspace_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  plan text not null default 'starter'
    check (plan in ('starter', 'plus', 'professional', 'enterprise')),
  status text not null default 'inactive'
    check (status in ('active', 'inactive', 'past_due', 'canceled')),
  provider text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_subscriptions_status_period_idx
  on public.workspace_subscriptions (status, current_period_end);

alter table public.workspace_subscriptions enable row level security;
revoke all on table public.workspace_subscriptions from anon, authenticated;
