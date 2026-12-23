-- VEXUSN Pesapal sandbox payment attempts and atomic payment-state processing.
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

alter table public.store_payment_attempts enable row level security;
revoke all on public.store_payment_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.store_payment_attempts to service_role;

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
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'pending', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','pending');
  elsif p_status_code = 2 then
    if v_attempt.status in ('completed','reversed','review') then
      return jsonb_build_object('status',v_attempt.status);
    end if;
    update public.store_payment_attempts
      set tracking_id = p_tracking_id, status = 'failed', updated_at = now()
      where id = v_attempt.id;
    return jsonb_build_object('status','failed');
  elsif p_status_code = 1 then
    if v_attempt.status = 'completed' then
      return jsonb_build_object('status','completed','duplicate',true);
    end if;
    if v_attempt.status = 'reversed' or v_order.status in ('cancelled','refunded') then
      update public.store_payment_attempts
        set tracking_id = p_tracking_id, status = 'review',
            confirmation_code = p_confirmation_code, payment_method = p_payment_method, updated_at = now()
        where id = v_attempt.id;
      return jsonb_build_object('status','review','reason','order_not_payable');
    end if;

    perform p.id
    from public.products p
    join public.store_order_items i
      on i.product_id = p.id and i.workspace_id = p.workspace_id
    where i.order_id = v_order.id
    order by p.id
    for update of p;

    if exists (
      select 1
      from public.store_order_items i
      join public.products p
        on p.id = i.product_id and p.workspace_id = i.workspace_id
      where i.order_id = v_order.id
        and p.inventory_count is not null
        and p.inventory_count < i.quantity
    ) then
      update public.store_payment_attempts
        set tracking_id = p_tracking_id, status = 'review',
            confirmation_code = p_confirmation_code, payment_method = p_payment_method, updated_at = now()
        where id = v_attempt.id;
      return jsonb_build_object('status','review','reason','insufficient_stock_after_payment');
    end if;

    update public.products p
      set inventory_count = p.inventory_count - i.quantity, updated_at = now()
    from public.store_order_items i
    where i.order_id = v_order.id
      and i.product_id = p.id and i.workspace_id = p.workspace_id
      and p.inventory_count is not null;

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
    if v_attempt.status = 'completed' then
      update public.products p
        set inventory_count = p.inventory_count + i.quantity, updated_at = now()
      from public.store_order_items i
      where i.order_id = v_order.id
        and i.product_id = p.id and i.workspace_id = p.workspace_id
        and p.inventory_count is not null;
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

revoke all on function public.apply_vexusn_pesapal_status(uuid,text,integer,numeric,text,text,text)
  from public, anon, authenticated;
grant execute on function public.apply_vexusn_pesapal_status(uuid,text,integer,numeric,text,text,text)
  to service_role;
