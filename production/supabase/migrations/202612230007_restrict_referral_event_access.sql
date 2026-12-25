-- Referral events are written by the authenticated server-side referral handler only.
-- RLS already has no client policies; remove table privileges as defense in depth.
revoke all on table public.referral_events from anon, authenticated;
grant select, insert, update, delete on table public.referral_events to service_role;

comment on table public.referral_events is
  'Server-only referral analytics events. RLS enabled with no client policies; service_role access only.';
