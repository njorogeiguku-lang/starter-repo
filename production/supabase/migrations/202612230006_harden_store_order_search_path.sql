-- The function already schema-qualifies its application tables and auth helper.
-- An empty search_path prevents shadow-object resolution in SECURITY DEFINER context.
alter function public.create_vexusn_store_order(uuid, jsonb, text, text, uuid, uuid)
  set search_path = '';

comment on function public.create_vexusn_store_order(uuid, jsonb, text, text, uuid, uuid) is
  'Authenticated workspace-member order creation. SECURITY DEFINER with empty search_path; validates auth.uid() membership and server-reloads product prices and stock.';
