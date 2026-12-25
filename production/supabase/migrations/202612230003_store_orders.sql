-- VEXUSN seller order management and atomic manual order creation.
alter table public.store_orders
  add column if not exists buyer_label text not null default '' check (char_length(buyer_label) <= 100),
  add column if not exists buyer_contact text not null default '' check (char_length(buyer_contact) <= 160),
  add column if not exists checkout_request_id uuid;

create unique index if not exists store_orders_checkout_request_unique
  on public.store_orders(checkout_request_id) where checkout_request_id is not null;

alter table public.store_orders drop constraint if exists store_orders_status_check;
alter table public.store_orders add constraint store_orders_status_check
  check (status in ('pending','accepted','paid','cancelled','refunded'));

grant update (status, updated_at) on public.store_orders to authenticated;
drop policy if exists store_orders_seller_update on public.store_orders;
create policy store_orders_seller_update on public.store_orders
  for update to authenticated
  using ((select public.can_edit_workspace(workspace_id)) and status in ('pending','accepted'))
  with check ((select public.can_edit_workspace(workspace_id)) and status in ('accepted','cancelled'));

create or replace function public.create_vexusn_store_order(
  p_workspace_id uuid,
  p_items jsonb,
  p_buyer_label text default '',
  p_buyer_contact text default '',
  p_checkout_request_id uuid default null,
  p_affiliate_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item record;
  v_product public.products%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_currency text := null;
  v_subtotal bigint := 0;
  v_count integer := 0;
  v_existing public.store_orders%rowtype;
begin
  if p_workspace_id is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then
    raise exception 'Invalid order items.';
  end if;
  if p_checkout_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_checkout_request_id::text, 0));
    select * into v_existing from public.store_orders where checkout_request_id = p_checkout_request_id;
    if found then
      if v_existing.workspace_id <> p_workspace_id then raise exception 'Checkout request does not match this store.'; end if;
      return jsonb_build_object('id',v_existing.id,'order_number',v_existing.order_number,'status',v_existing.status,'currency',v_existing.currency,'total_minor',v_existing.total_minor);
    end if;
  end if;
  if p_affiliate_id is not null and not exists (
    select 1 from public.affiliates where id = p_affiliate_id and workspace_id = p_workspace_id and is_active = true
  ) then raise exception 'Affiliate is not active for this store.'; end if;
  if coalesce(length(trim(p_buyer_label)),0) > 100
     or coalesce(length(trim(p_buyer_contact)),0) > 160 then
    raise exception 'Buyer details are too long.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
    group by product_id having count(*) > 1
  ) then raise exception 'Duplicate products are not allowed.'; end if;

  for v_item in
    select * from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  loop
    if v_item.product_id is null or v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 100 then
      raise exception 'Invalid product quantity.';
    end if;
    select * into v_product from public.products
      where id = v_item.product_id and workspace_id = p_workspace_id
        and is_published = true
      for share;
    if not found then raise exception 'A product is unavailable.'; end if;
    if v_product.inventory_count is not null and v_product.inventory_count < v_item.quantity then
      raise exception 'Insufficient stock for a product.';
    end if;
    if v_currency is null then v_currency := v_product.currency;
    elsif v_currency <> v_product.currency then raise exception 'All products must use the same currency.'; end if;
    v_subtotal := v_subtotal + (v_product.price_minor * v_item.quantity);
    v_count := v_count + 1;
  end loop;

  if v_count < 1 or v_subtotal < 1 then raise exception 'Order total is invalid.'; end if;
  v_order_number := 'VX-' || to_char(clock_timestamp(),'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.store_orders (
    workspace_id, order_number, status, currency, subtotal_minor, total_minor,
    payment_provider, buyer_label, buyer_contact, checkout_request_id, affiliate_id
  ) values (
    p_workspace_id, v_order_number, 'pending', v_currency, v_subtotal, v_subtotal,
    'pending', trim(coalesce(p_buyer_label,'')), trim(coalesce(p_buyer_contact,'')), p_checkout_request_id, p_affiliate_id
  ) returning id into v_order_id;

  for v_item in
    select * from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  loop
    select * into v_product from public.products
      where id = v_item.product_id and workspace_id = p_workspace_id and is_published = true;
    insert into public.store_order_items (
      workspace_id, order_id, product_id, product_name,
      unit_price_minor, quantity, line_total_minor
    ) values (
      p_workspace_id, v_order_id, v_product.id, v_product.name,
      v_product.price_minor, v_item.quantity, v_product.price_minor * v_item.quantity
    );
  end loop;
  return jsonb_build_object('id',v_order_id,'order_number',v_order_number,'status','pending','currency',v_currency,'total_minor',v_subtotal);
end;
$$;

revoke all on function public.create_vexusn_store_order(uuid,jsonb,text,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_vexusn_store_order(uuid,jsonb,text,text,uuid,uuid) to service_role;
