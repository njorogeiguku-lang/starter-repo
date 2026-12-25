-- VEXUSN commerce foundation: tenant-scoped stores, products, orders and affiliate attribution.
-- Payment credentials and order/commission writes remain server-only.

create table if not exists public.storefronts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,47}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  logo_url text not null default '' check (char_length(logo_url) <= 2048),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 10000),
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 8),
  price_minor bigint not null check (price_minor > 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  inventory_count integer check (inventory_count is null or inventory_count >= 0),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, slug)
);
create index if not exists products_storefront_idx on public.products(workspace_id, is_published, created_at desc);

create table if not exists public.affiliates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  referral_code text not null unique check (referral_code ~ '^[A-Za-z0-9_-]{6,40}$'),
  commission_bps integer not null default 1000 check (commission_bps between 0 and 5000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, user_id)
);
create index if not exists affiliates_user_idx on public.affiliates(user_id);

-- Referral events are written and queried only by the trusted server.
create table if not exists public.referral_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  affiliate_id uuid not null,
  event_type text not null default 'click' check (event_type in ('click', 'conversion')),
  order_id uuid,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, affiliate_id) references public.affiliates(workspace_id, id) on delete cascade
);
create index if not exists referral_events_affiliate_idx on public.referral_events(affiliate_id, created_at desc);

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  buyer_id uuid references auth.users(id) on delete set null,
  affiliate_id uuid,
  order_number text not null unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled', 'refunded')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  payment_provider text not null default 'pending' check (payment_provider in ('pending', 'paystack')),
  provider_reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, affiliate_id) references public.affiliates(workspace_id, id) on delete set null (affiliate_id)
);
create index if not exists store_orders_seller_idx on public.store_orders(workspace_id, created_at desc);
create index if not exists store_orders_buyer_idx on public.store_orders(buyer_id, created_at desc);

create table if not exists public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  product_name text not null check (char_length(product_name) between 1 and 160),
  unit_price_minor bigint not null check (unit_price_minor > 0),
  quantity integer not null check (quantity between 1 and 100),
  line_total_minor bigint not null check (line_total_minor > 0),
  foreign key (workspace_id, order_id) references public.store_orders(workspace_id, id) on delete cascade,
  foreign key (workspace_id, product_id) references public.products(workspace_id, id) on delete set null (product_id)
);
create index if not exists store_order_items_order_idx on public.store_order_items(order_id);

create table if not exists public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  affiliate_id uuid not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'reversed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, order_id) references public.store_orders(workspace_id, id) on delete cascade,
  foreign key (workspace_id, affiliate_id) references public.affiliates(workspace_id, id) on delete restrict,
  unique (order_id, affiliate_id)
);
create index if not exists affiliate_commissions_affiliate_idx on public.affiliate_commissions(affiliate_id, created_at desc);

alter table public.storefronts enable row level security;
alter table public.products enable row level security;
alter table public.affiliates enable row level security;
alter table public.referral_events enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;
alter table public.affiliate_commissions enable row level security;

grant select on public.storefronts, public.products to anon, authenticated;
grant insert, update, delete on public.storefronts, public.products to authenticated;
grant select on public.affiliates, public.store_orders, public.store_order_items, public.affiliate_commissions to authenticated;

create policy storefronts_public_read on public.storefronts
  for select to anon using (is_active);
create policy storefronts_member_read on public.storefronts
  for select to authenticated using (is_active or (select public.is_workspace_member(workspace_id)));
create policy storefronts_editor_write on public.storefronts
  for all to authenticated using ((select public.can_edit_workspace(workspace_id)))
  with check ((select public.can_edit_workspace(workspace_id)));

create policy products_public_read on public.products
  for select to anon using (
    is_published and exists (
      select 1 from public.storefronts s
      where s.workspace_id = products.workspace_id and s.is_active
    )
  );
create policy products_member_read on public.products
  for select to authenticated using (
    (select public.is_workspace_member(workspace_id)) or
    (is_published and exists (
      select 1 from public.storefronts s
      where s.workspace_id = products.workspace_id and s.is_active
    ))
  );
create policy products_editor_write on public.products
  for all to authenticated using ((select public.can_edit_workspace(workspace_id)))
  with check ((select public.can_edit_workspace(workspace_id)));

create policy affiliates_self_or_admin_read on public.affiliates
  for select to authenticated using (
    user_id = (select auth.uid()) or (select public.can_admin_workspace(workspace_id))
  );

create policy store_orders_buyer_or_seller_read on public.store_orders
  for select to authenticated using (
    buyer_id = (select auth.uid()) or (select public.is_workspace_member(workspace_id))
  );
create policy store_order_items_buyer_or_seller_read on public.store_order_items
  for select to authenticated using (
    exists (
      select 1 from public.store_orders o
      where o.id = store_order_items.order_id
        and (o.buyer_id = (select auth.uid()) or (select public.is_workspace_member(o.workspace_id)))
    )
  );
create policy affiliate_commissions_self_or_admin_read on public.affiliate_commissions
  for select to authenticated using (
    exists (
      select 1 from public.affiliates a
      where a.id = affiliate_commissions.affiliate_id
        and (a.user_id = (select auth.uid()) or (select public.can_admin_workspace(affiliate_commissions.workspace_id)))
    )
  );

comment on table public.storefronts is 'Public store identity; only workspace editors can change it.';
comment on table public.products is 'Store catalog with tenant-scoped writes and published-only public reads.';
comment on table public.referral_events is 'Server-managed affiliate click and conversion events; no client policies are granted.';
comment on table public.store_orders is 'Server-managed orders. Client roles can read only buyer-owned or seller-workspace orders.';
comment on table public.affiliate_commissions is 'Server-managed commission ledger; client roles have read-only access.';
