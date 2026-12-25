-- VEXUSN Pesapal sandbox payment ledger, stock reservations, and atomic settlement.
-- Apply only to an isolated staging database after review. Never apply directly to production from this change.

alter table public.store_orders
  drop constraint if exists store_orders_payment_provider_check;
alter table public.store_orders
  add constraint store_orders_payment_provider_check
  check (payment_provider in ('pending','paystack','pesapal'));

create table if not exists public.store_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  provider text not null default 'pesapal' check (provider = 'pesapal'),
  merchant_reference text not null unique check (char_length(merchant_reference) between 1 and 50),
  tracking_id uuid unique,
  expected_amount_minor bigint not null check (expected_amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  checkout_url text not null default '' check (char_length(checkout_url) <= 2048),
  status text not null default 'creating'
    check (status in ('creating','submitted','unknown','pending','completed','failed','reversed','review')),
  confirmation_code text,
  payment_method text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, order_id)
    references public.store_orders(workspace_id, id) on delete restrict,
  unique (order_id)
);
create index if not exists store_payment_attempts_workspace_created_idx
  on public.store_payment_attempts(workspace_id, created_at desc);
create index if not exists store_payment_attempts_status_updated_idx
  on public.store_payment_attempts(status, updated_at);

create table if not exists public.store_stock_reservations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  quantity integer not null check (quantity between 1 and 100),
  inventory_tracked boolean not null,
  status text not null default 'active'
    check (status in ('active','committed','released','expired','reversed')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, order_id)
    references public.store_orders(workspace_id, id) on delete restrict,
  foreign key (workspace_id, product_id)
    references public.products(workspace_id, id) on delete set null (product_id),
  unique (order_id, product_id)
);
create index if not exists store_stock_reservations_expiry_idx
  on public.store_stock_reservations(status, expires_at);
create index if not exists store_stock_reservations_order_idx
  on public.store_stock_reservations(order_id, status);

alter table public.store_payment_attempts enable row level security;
alter table public.store_stock_reservations enable row level security;
revoke all on public.store_payment_attempts from public, anon, authenticated;
revoke all on public.store_stock_reservations from public, anon, authenticated;
grant select, insert, update, delete on public.store_payment_attempts to service_role;
grant select, insert, update, delete on public.store_stock_reservations to service_role;

create or replace function public.release_vexusn_expired_stock_reservations()
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_candidate record;
  v_reservation record;
  v_released integer := 0;
begin
  for v_candidate in
    select id, order_id
    from public.store_stock_reservations
    where status = 'active' and expires_at <= now()
    order by order_id, product_id
  loop
    perform 1 from public.store_orders where id = v_candidate.order_id for update;
    select id, workspace_id, product_id, quantity, inventory_tracked
      into v_reservation
      from public.store_stock_reservations
      where id = v_candidate.id and status = 'active' and expires_at <= now()
      for update;
    if found then
      if v_reservation.inventory_tracked and v_reservation.product_id is not null then
        update public.products
          set inventory_count = inventory_count + v_reservation.quantity, updated_at = now()
          where id = v_reservation.product_id
            and workspace_id = v_reservation.workspace_id
            and inventory_count is not null;
      end if;
      update public.store_stock_reservations
        set status = 'expired', updated_at = now()
        where id = v_reservation.id;
      v_released := v_released + 1;
    end if;
  end loop;
  return v_released;
end;
$$;

create or replace function public.reserve_vexusn_store_order_stock(p_order_id uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_count integer := 0;
  v_expires_at timestamptz := now() + interval '20 minutes';
begin
  if p_order_id is null then raise exception 'Order ID is required.'; end if;
  perform public.release_vexusn_expired_stock_reservations();
  select * into v_order from public.store_orders where id = p_order_id for update;
  if not found or v_order.status in ('paid','cancelled','refunded') then
    raise exception 'This order cannot reserve stock.';
  end if;

  if exists (select 1 from public.store_stock_reservations where order_id = p_order_id) then
    if exists (
      select 1 from public.store_stock_reservations
      where order_id = p_order_id and status = 'active' and expires_at > now()
    ) and not exists (
      select 1 from public.store_stock_reservations
      where order_id = p_order_id and status <> 'active'
    ) then
      return jsonb_build_object('status','already_reserved');
    end if;
    raise exception 'This order already has an expired or released reservation.';
  end if;

  for v_item in
    select product_id, quantity
    from public.store_order_items
    where order_id = p_order_id and workspace_id = v_order.workspace_id
    order by product_id
  loop
    if v_item.product_id is null then raise exception 'An order product is no longer available.'; end if;
    select * into v_product
      from public.products
      where id = v_item.product_id and workspace_id = v_order.workspace_id and is_published = true
      for update;
    if not found then raise exception 'An order product is no longer available.'; end if;
    if v_product.inventory_count is not null and v_product.inventory_count < v_item.quantity then
      raise exception 'Insufficient stock to reserve this order.';
    end if;
    if v_product.inventory_count is not null then
      update public.products
        set inventory_count = inventory_count - v_item.quantity, updated_at = now()
        where id = v_product.id and workspace_id = v_order.workspace_id;
    end if;
    insert into public.store_stock_reservations
      (workspace_id, order_id, product_id, quantity, inventory_tracked, status, expires_at)
    values
      (v_order.workspace_id, p_order_id, v_product.id, v_item.quantity,
       v_product.inventory_count is not null, 'active', v_expires_at);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then raise exception 'This order has no reservable items.'; end if;
  return jsonb_build_object('status','reserved','item_count',v_count,'expires_at',v_expires_at);
end;
$$;

create or replace function public.release_vexusn_store_order_stock(p_order_id uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_reservation record;
  v_released integer := 0;
begin
  if p_order_id is null then raise exception 'Order ID is required.'; end if;
  perform 1 from public.store_orders where id = p_order_id for update;
  if not found then raise exception 'Store order not found.'; end if;
  for v_reservation in
    select id, workspace_id, product_id, quantity, inventory_tracked
    from public.store_stock_reservations
    where order_id = p_order_id and status = 'active'
    order by product_id
    for update
  loop
    if v_reservation.inventory_tracked and v_reservation.product_id is not null then
      update public.products
        set inventory_count = inventory_count + v_reservation.quantity, updated_at = now()
        where id = v_reservation.product_id
          and workspace_id = v_reservation.workspace_id
          and inventory_count is not null;
    end if;
    update public.store_stock_reservations
      set status = 'released', updated_at = now()
      where id = v_reservation.id;
    v_released := v_released + 1;
  end loop;
  return jsonb_build_object('status','released','item_count',v_released);
end;
$$;

create or replace function public.apply_vexusn_pesapal_status(
  p_tracking_id uuid,
  p_merchant_reference text,
  p_status_code integer,
  p_amount numeric,
  p_currency text,
  p_confirmation_code text default null,
  p_payment_method text default null
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_attempt public.store_payment_attempts%rowtype;
  v_order public.store_orders%rowtype;
  v_bps integer;
  v_item_count integer;
  v_active_reservations integer;
  v_reservation record;
begin
  if p_tracking_id is null or p_merchant_reference is null
     or p_status_code is null or p_status_code not in (0,1,2,3) or p_amount is null
     or p_amount <= 0 or p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'Invalid Pesapal payment status payload.';
  end if;

  select * into v_attempt
  from public.store_payment_attempts
  where merchant_reference = p_merchant_reference
  for update;
  if not found then raise exception 'Payment attempt not found.'; end if;
  if v_attempt.tracking_id is not null and v_attempt.tracking_id <> p_tracking_id then
    raise exception 'Pesapal tracking ID does not match this attempt.';
  end if;
  if v_attempt.expected_amount_minor <> round(p_amount * 100)::bigint
     or v_attempt.currency <> p_currency then
    perform public.release_vexusn_store_order_stock(v_attempt.order_id);
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'review', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','review','reason','amount_or_currency_mismatch');
  end if;

  select * into v_order
  from public.store_orders
  where id = v_attempt.order_id and workspace_id = v_attempt.workspace_id
  for update;
  if not found then raise exception 'Store order not found.'; end if;

  if p_status_code = 0 then
    if v_attempt.status in ('completed','failed','reversed','review') then
      return jsonb_build_object('status',v_attempt.status);
    end if;
    if exists (
      select 1 from public.store_stock_reservations
      where order_id = v_order.id and status = 'active' and expires_at <= now()
    ) then
      perform public.release_vexusn_store_order_stock(v_order.id);
      update public.store_payment_attempts
        set tracking_id = p_tracking_id, status = 'review', updated_at = now()
        where id = v_attempt.id;
      return jsonb_build_object('status','review','reason','reservation_expired');
    end if;
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'pending', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','pending');
  elsif p_status_code = 2 then
    if v_attempt.status in ('completed','reversed','review') then
      return jsonb_build_object('status',v_attempt.status);
    end if;
    perform public.release_vexusn_store_order_stock(v_order.id);
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'failed', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','failed');
  elsif p_status_code = 1 then
    if v_attempt.status = 'completed' then
      return jsonb_build_object('status','completed','duplicate',true);
    end if;
    if v_attempt.status in ('reversed','review') or v_order.status in ('cancelled','refunded') then
      perform public.release_vexusn_store_order_stock(v_order.id);
      update public.store_payment_attempts
        set tracking_id = p_tracking_id, status = 'review',
            confirmation_code = p_confirmation_code, payment_method = p_payment_method, updated_at = now()
        where id = v_attempt.id;
      return jsonb_build_object('status','review','reason','order_not_payable');
    end if;

    select count(*) into v_item_count
      from public.store_order_items where order_id = v_order.id;
    select count(*) into v_active_reservations
      from public.store_stock_reservations
      where order_id = v_order.id and status = 'active' and expires_at > now();
    if v_item_count = 0 or v_active_reservations <> v_item_count or exists (
      select 1 from public.store_stock_reservations
      where order_id = v_order.id and status = 'active' and product_id is null
    ) then
      perform public.release_vexusn_store_order_stock(v_order.id);
      update public.store_payment_attempts
        set tracking_id = p_tracking_id, status = 'review',
            confirmation_code = p_confirmation_code, payment_method = p_payment_method, updated_at = now()
        where id = v_attempt.id;
      return jsonb_build_object('status','review','reason','missing_or_expired_reservation');
    end if;

    update public.store_stock_reservations
      set status = 'committed', updated_at = now()
      where order_id = v_order.id and status = 'active';

    update public.store_orders
      set status = 'paid', payment_provider = 'pesapal',
          provider_reference = p_tracking_id::text, updated_at = now()
      where id = v_order.id;

    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'completed',
          confirmation_code = p_confirmation_code, payment_method = p_payment_method, updated_at = now()
      where id = v_attempt.id;

    if v_order.affiliate_id is not null then
      select commission_bps into v_bps
      from public.affiliates
      where id = v_order.affiliate_id and workspace_id = v_order.workspace_id and is_active = true;
      if found then
        insert into public.affiliate_commissions
          (workspace_id, order_id, affiliate_id, amount_minor, currency, status)
        values
          (v_order.workspace_id, v_order.id, v_order.affiliate_id,
           floor(v_order.total_minor * v_bps / 10000.0)::bigint, v_order.currency, 'pending')
        on conflict (order_id, affiliate_id) do nothing;
        insert into public.referral_events (workspace_id, affiliate_id, event_type, order_id)
        values (v_order.workspace_id, v_order.affiliate_id, 'conversion', v_order.id);
      end if;
    end if;
    return jsonb_build_object('status','completed','order_id',v_order.id);
  elsif p_status_code = 3 then
    for v_reservation in
      select id, workspace_id, product_id, quantity, inventory_tracked
      from public.store_stock_reservations
      where order_id = v_order.id and status in ('active','committed')
      order by product_id
      for update
    loop
      if v_reservation.inventory_tracked and v_reservation.product_id is not null then
        update public.products
          set inventory_count = inventory_count + v_reservation.quantity, updated_at = now()
          where id = v_reservation.product_id
            and workspace_id = v_reservation.workspace_id
            and inventory_count is not null;
      end if;
      update public.store_stock_reservations
        set status = 'reversed', updated_at = now()
        where id = v_reservation.id;
    end loop;
    if v_attempt.status = 'completed' then
      update public.store_orders
        set status = 'refunded', updated_at = now()
        where id = v_order.id;
      update public.affiliate_commissions
        set status = 'reversed', updated_at = now()
        where order_id = v_order.id and status <> 'reversed';
    end if;
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'reversed', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','reversed');
  else
    raise exception 'Unsupported Pesapal status code.';
  end if;
end;
$$;

revoke all on function public.release_vexusn_expired_stock_reservations() from public, anon, authenticated;
revoke all on function public.reserve_vexusn_store_order_stock(uuid) from public, anon, authenticated;
revoke all on function public.release_vexusn_store_order_stock(uuid) from public, anon, authenticated;
revoke all on function public.apply_vexusn_pesapal_status(uuid,text,integer,numeric,text,text,text) from public, anon, authenticated;
grant execute on function public.release_vexusn_expired_stock_reservations() to service_role;
grant execute on function public.reserve_vexusn_store_order_stock(uuid) to service_role;
grant execute on function public.release_vexusn_store_order_stock(uuid) to service_role;
grant execute on function public.apply_vexusn_pesapal_status(uuid,text,integer,numeric,text,text,text) to service_role;
