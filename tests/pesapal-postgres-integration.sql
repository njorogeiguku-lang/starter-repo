\set ON_ERROR_STOP on
insert into public.affiliates (id, workspace_id, commission_bps, is_active)
values ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',1000,true);
insert into public.products (id, workspace_id, inventory_count)
values ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111',5);

insert into public.store_orders (id,workspace_id,order_number,status,currency,total_minor,affiliate_id)
values ('44444444-4444-4444-8444-444444444401','11111111-1111-4111-8111-111111111111','TEST-PAID-1','pending','KES',10000,'22222222-2222-4222-8222-222222222222');
insert into public.store_order_items (workspace_id,order_id,product_id,quantity)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444401','33333333-3333-4333-8333-333333333333',2);
insert into public.store_payment_attempts (workspace_id,order_id,merchant_reference,expected_amount_minor,currency,status)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444401','TEST-PAID-1',10000,'KES','submitted');

do $$
declare v jsonb; n integer;
begin
  v := public.reserve_vexusn_store_order_stock('44444444-4444-4444-8444-444444444401');
  if v->>'status' <> 'reserved' then raise exception 'Expected reservation, got %', v; end if;
  if (select inventory_count from public.products where id='33333333-3333-4333-8333-333333333333') <> 3 then raise exception 'Reservation did not decrement stock'; end if;
  v := public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','TEST-PAID-1',0,100,'KES',null,null);
  if v->>'status' <> 'pending' then raise exception 'Expected pending status, got %', v; end if;
  v := public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','TEST-PAID-1',1,100,'KES','CONFIRM-1','M-Pesa');
  if v->>'status' <> 'completed' then raise exception 'Expected completed status, got %', v; end if;
  v := public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','TEST-PAID-1',1,100,'KES','CONFIRM-1','M-Pesa');
  if v->>'status' <> 'completed' then raise exception 'Duplicate completion was not idempotent'; end if;
  select inventory_count into n from public.products where id='33333333-3333-4333-8333-333333333333';
  if n <> 3 then raise exception 'Duplicate callback changed stock: %', n; end if;
  if (select count(*) from public.affiliate_commissions where order_id='44444444-4444-4444-8444-444444444401') <> 1 then raise exception 'Affiliate commission duplicated'; end if;
  v := public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','TEST-PAID-1',3,100,'KES','CONFIRM-1','M-Pesa');
  if v->>'status' <> 'reversed' then raise exception 'Expected reversal, got %', v; end if;
  if (select inventory_count from public.products where id='33333333-3333-4333-8333-333333333333') <> 5 then raise exception 'Reversal did not restore stock'; end if;
  if (select status from public.store_orders where id='44444444-4444-4444-8444-444444444401') <> 'refunded' then raise exception 'Reversal did not update order'; end if;
  if (select status from public.affiliate_commissions where order_id='44444444-4444-4444-8444-444444444401') <> 'reversed' then raise exception 'Reversal did not reverse commission'; end if;
end
$$;

insert into public.store_orders (id,workspace_id,order_number,status,currency,total_minor)
values ('44444444-4444-4444-8444-444444444402','11111111-1111-4111-8111-111111111111','TEST-FAILED-2','pending','KES',10000);
insert into public.store_order_items (workspace_id,order_id,product_id,quantity)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444402','33333333-3333-4333-8333-333333333333',2);
insert into public.store_payment_attempts (workspace_id,order_id,merchant_reference,expected_amount_minor,currency,status)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444402','TEST-FAILED-2',10000,'KES','submitted');
select public.reserve_vexusn_store_order_stock('44444444-4444-4444-8444-444444444402');
select public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','TEST-FAILED-2',2,100,'KES',null,null);
do $$
begin
  if (select inventory_count from public.products where id='33333333-3333-4333-8333-333333333333') <> 5 then raise exception 'Failed payment did not release stock'; end if;
  if (select status from public.store_payment_attempts where merchant_reference='TEST-FAILED-2') <> 'failed' then raise exception 'Failed payment status not persisted'; end if;
end
$$;

insert into public.store_orders (id,workspace_id,order_number,status,currency,total_minor)
values ('44444444-4444-4444-8444-444444444403','11111111-1111-4111-8111-111111111111','TEST-EXPIRED-3','pending','KES',10000);
insert into public.store_order_items (workspace_id,order_id,product_id,quantity)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444403','33333333-3333-4333-8333-333333333333',1);
insert into public.store_payment_attempts (workspace_id,order_id,merchant_reference,expected_amount_minor,currency,status)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444403','TEST-EXPIRED-3',10000,'KES','submitted');
select public.reserve_vexusn_store_order_stock('44444444-4444-4444-8444-444444444403');
update public.store_stock_reservations set expires_at=now()-interval '1 second' where order_id='44444444-4444-4444-8444-444444444403';
select public.apply_vexusn_pesapal_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','TEST-EXPIRED-3',0,100,'KES',null,null);
do $$
begin
  if (select inventory_count from public.products where id='33333333-3333-4333-8333-333333333333') <> 5 then raise exception 'Expired reservation did not release stock'; end if;
  if (select status from public.store_payment_attempts where merchant_reference='TEST-EXPIRED-3') <> 'review' then raise exception 'Expired payment was not sent to review'; end if;
end
$$;

insert into public.products (id,workspace_id,inventory_count)
values ('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111',1);
insert into public.store_orders (id,workspace_id,order_number,status,currency,total_minor)
values ('44444444-4444-4444-8444-444444444404','11111111-1111-4111-8111-111111111111','TEST-OOS-4','pending','KES',10000);
insert into public.store_order_items (workspace_id,order_id,product_id,quantity)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444404','55555555-5555-4555-8555-555555555555',2);
do $$
begin
  begin
    perform public.reserve_vexusn_store_order_stock('44444444-4444-4444-8444-444444444404');
    raise exception 'Expected out-of-stock reservation to fail';
  exception when others then
    if sqlerrm = 'Expected out-of-stock reservation to fail' then raise; end if;
  end;
  if (select inventory_count from public.products where id='55555555-5555-4555-8555-555555555555') <> 1 then raise exception 'Failed reservation changed stock'; end if;
  if exists (select 1 from public.store_stock_reservations where order_id='44444444-4444-4444-8444-444444444404') then raise exception 'Failed reservation left partial rows'; end if;
end
$$;

do $$
begin
  if has_table_privilege('anon','public.store_payment_attempts','select') then raise exception 'anon can read payment attempts'; end if;
  if has_table_privilege('authenticated','public.store_stock_reservations','select') then raise exception 'authenticated can read stock reservations'; end if;
  if has_function_privilege('anon','public.apply_vexusn_pesapal_status(uuid,text,integer,numeric,text,text,text)','execute') then raise exception 'anon can execute settlement RPC'; end if;
end
$$;

insert into public.products (id,workspace_id,inventory_count)
values ('55555555-5555-4555-8555-555555555556','11111111-1111-4111-8111-111111111111',100);
insert into public.store_orders (id,workspace_id,order_number,status,currency,total_minor)
select gen_random_uuid(),'11111111-1111-4111-8111-111111111111',
       'STRESS-' || lpad(g::text,3,'0'),'pending','KES',100
from generate_series(1,120) as g;
insert into public.store_order_items (workspace_id,order_id,product_id,quantity)
select workspace_id,id,'55555555-5555-4555-8555-555555555556',1
from public.store_orders where order_number like 'STRESS-%';

create or replace function public.try_reserve_test_order(p_order_id uuid)
returns boolean
language plpgsql
as $$
begin
  perform public.reserve_vexusn_store_order_stock(p_order_id);
  return true;
exception when others then
  return false;
end;
$$;

-- The companion shell script calls try_reserve_test_order concurrently.
