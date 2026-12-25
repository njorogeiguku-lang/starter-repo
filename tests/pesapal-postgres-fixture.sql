do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end
$$;

create table public.store_orders (
  id uuid primary key,
  workspace_id uuid not null,
  order_number text not null unique,
  status text not null,
  currency text not null,
  total_minor bigint not null,
  payment_provider text not null default 'pending'
    constraint store_orders_payment_provider_check check (payment_provider in ('pending','paystack')),
  provider_reference text unique,
  affiliate_id uuid,
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create table public.products (
  id uuid primary key,
  workspace_id uuid not null,
  is_published boolean not null default true,
  inventory_count integer,
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create table public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  quantity integer not null
);
create table public.affiliates (
  id uuid primary key,
  workspace_id uuid not null,
  commission_bps integer not null,
  is_active boolean not null
);
create table public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  affiliate_id uuid not null,
  amount_minor bigint not null,
  currency text not null,
  status text not null,
  updated_at timestamptz not null default now(),
  unique (order_id, affiliate_id)
);
create table public.referral_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  affiliate_id uuid not null,
  event_type text not null,
  order_id uuid
);
grant select, insert, update, delete on all tables in schema public to service_role;
