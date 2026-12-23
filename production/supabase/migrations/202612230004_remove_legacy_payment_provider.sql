-- Prepare provider-neutral tracking fields without deleting historical billing data.
-- Payments remain disabled until the Pesapal sandbox lifecycle is implemented and verified.
-- Existing provider-specific columns and constraints are intentionally preserved for auditability.

alter table public.billing_checkouts
  add column if not exists provider_name text,
  add column if not exists provider_order_tracking_id text,
  add column if not exists provider_reference text;

alter table public.billing_subscriptions
  add column if not exists provider_name text,
  add column if not exists provider_order_tracking_id text,
  add column if not exists provider_reference text;

comment on column public.billing_checkouts.provider_name is 'Payment provider for new checkouts; remains null until a verified provider integration is enabled.';
comment on column public.billing_checkouts.provider_order_tracking_id is 'Provider-issued order tracking identifier, populated only after verified sandbox/production integration.';
comment on column public.billing_subscriptions.provider_name is 'Payment provider associated with a subscription or prepaid entitlement; historical rows are not relabelled.';
comment on column public.billing_subscriptions.provider_order_tracking_id is 'Provider-issued order tracking identifier, populated only after verified integration.';
