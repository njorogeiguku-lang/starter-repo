-- VEXUSN uses Pesapal only for storefront payment processing.
-- Platform subscription billing remains disabled until a separate Pesapal flow is verified.
alter table public.store_orders
  drop constraint if exists store_orders_payment_provider_check;

alter table public.store_orders
  add constraint store_orders_payment_provider_check
  check (payment_provider in ('pending', 'pesapal'));

comment on column public.store_orders.payment_provider is
  'Storefront payment provider. Supported values are pending and pesapal; Paystack is retired.';
