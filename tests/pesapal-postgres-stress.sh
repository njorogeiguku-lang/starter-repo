#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must point to the disposable CI Postgres service}"

mapfile -t order_ids < <(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select id from public.store_orders where order_number like 'STRESS-%' order by id")
if [ "${#order_ids[@]}" -ne 120 ]; then
  echo "Expected 120 stress orders, found ${#order_ids[@]}" >&2
  exit 1
fi

pids=()
for order_id in "${order_ids[@]}"; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select public.try_reserve_test_order('${order_id}')" >/dev/null &
  pids+=("$!")
  if [ "${#pids[@]}" -ge 20 ]; then
    for pid in "${pids[@]}"; do wait "$pid"; done
    pids=()
  fi
done
for pid in "${pids[@]}"; do wait "$pid"; done

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
do $$
declare
  v_stock integer;
  v_reserved integer;
begin
  select inventory_count into v_stock
    from public.products where id='55555555-5555-4555-8555-555555555556';
  select count(*) into v_reserved
    from public.store_stock_reservations r
    join public.store_orders o on o.id = r.order_id
    where o.order_number like 'STRESS-%' and r.status = 'active';
  if v_stock <> 0 then raise exception 'Expected stock 0 after competition; got %', v_stock; end if;
  if v_reserved <> 100 then raise exception 'Expected exactly 100 reservations; got %', v_reserved; end if;
  if exists (
    select 1 from public.products
    where id='55555555-5555-4555-8555-555555555556' and inventory_count < 0
  ) then raise exception 'Stock became negative under concurrent reservations'; end if;
end
$$;
SQL
echo "Concurrent reservation stress passed: 120 orders competed for 100 units; exactly 100 reservations succeeded."
