-- Remove legacy card-trial and provider-specific billing fields.
-- Payment checkout remains disabled until the Pesapal sandbox lifecycle is implemented and verified.

alter table public.billing_checkouts
  add column if not exists provider_name text not null default 'pesapal',
  add column if not exists provider_order_tracking_id text,
  add column if not exists provider_reference text;

alter table public.billing_checkouts
  drop column if exists plan_code,
  drop column if exists verification_amount,
  drop column if exists authorization_ciphertext,
  drop column if exists customer_code,
  drop column if exists payment_mode;

alter table public.billing_subscriptions
  add column if not exists provider_name text not null default 'pesapal',
  add column if not exists provider_order_tracking_id text,
  add column if not exists provider_reference text;

alter table public.billing_subscriptions
  drop column if exists provider_subscription_code,
  drop column if exists provider_email_token_ciphertext;

alter table public.billing_subscriptions
  drop constraint if exists billing_subscriptions_payment_method_check;

alter table public.billing_subscriptions
  add constraint billing_subscriptions_payment_method_check
  check (payment_method in ('card', 'bank', 'mpesa'));

comment on column public.billing_checkouts.provider_name is 'Payment provider selected for the checkout; Pesapal is the planned provider.';
comment on column public.billing_checkouts.provider_order_tracking_id is 'Provider-issued order tracking identifier, populated only after verified sandbox/production integration.';
comment on column public.billing_subscriptions.provider_name is 'Payment provider associated with this subscription or prepaid entitlement.';
