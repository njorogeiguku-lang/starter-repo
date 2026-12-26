-- Store order creation changes workspace data and must require an editor role.
-- Reuse the same role policy as documents, workflows, products, and storefront writes.
CREATE OR REPLACE FUNCTION public.create_vexusn_store_order(
  p_workspace_id uuid,
  p_items jsonb,
  p_buyer_label text DEFAULT ''::text,
  p_buyer_contact text DEFAULT ''::text,
  p_checkout_request_id uuid DEFAULT NULL::uuid,
  p_affiliate_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_item record;
  v_product public.products%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_currency text := null;
  v_subtotal bigint := 0;
  v_count integer := 0;
  v_existing public.store_orders%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;

  IF p_workspace_id IS NULL OR NOT public.can_edit_workspace(p_workspace_id) THEN
    RAISE EXCEPTION 'You do not have permission to create orders for this workspace.';
  END IF;

  IF jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 1
     OR jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'Invalid order items.';
  END IF;

  IF p_checkout_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_checkout_request_id::text, 0));
    SELECT * INTO v_existing
    FROM public.store_orders
    WHERE checkout_request_id = p_checkout_request_id;

    IF FOUND THEN
      IF v_existing.workspace_id <> p_workspace_id THEN
        RAISE EXCEPTION 'Checkout request does not match this store.';
      END IF;
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'order_number', v_existing.order_number,
        'status', v_existing.status,
        'currency', v_existing.currency,
        'total_minor', v_existing.total_minor
      );
    END IF;
  END IF;

  IF p_affiliate_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.affiliates
    WHERE id = p_affiliate_id
      AND workspace_id = p_workspace_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Affiliate is not active for this store.';
  END IF;

  IF coalesce(length(trim(p_buyer_label)), 0) > 100
     OR coalesce(length(trim(p_buyer_contact)), 0) > 160 THEN
    RAISE EXCEPTION 'Buyer details are too long.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(product_id uuid, quantity integer)
    GROUP BY product_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate products are not allowed.';
  END IF;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items) AS x(product_id uuid, quantity integer)
  LOOP
    IF v_item.product_id IS NULL OR v_item.quantity IS NULL
       OR v_item.quantity < 1 OR v_item.quantity > 100 THEN
      RAISE EXCEPTION 'Invalid product quantity.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
      AND workspace_id = p_workspace_id
      AND is_published = true
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A product is unavailable.';
    END IF;

    IF v_product.inventory_count IS NOT NULL
       AND v_product.inventory_count < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for a product.';
    END IF;

    IF v_currency IS NULL THEN
      v_currency := v_product.currency;
    ELSIF v_currency <> v_product.currency THEN
      RAISE EXCEPTION 'All products must use the same currency.';
    END IF;

    v_subtotal := v_subtotal + (v_product.price_minor * v_item.quantity);
    v_count := v_count + 1;
  END LOOP;

  IF v_count < 1 OR v_subtotal < 1 THEN
    RAISE EXCEPTION 'Order total is invalid.';
  END IF;

  v_order_number := 'VX-' || to_char(clock_timestamp(), 'YYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.store_orders (
    workspace_id, order_number, status, currency, subtotal_minor, total_minor,
    payment_provider, buyer_label, buyer_contact, checkout_request_id, affiliate_id
  ) VALUES (
    p_workspace_id, v_order_number, 'pending', v_currency, v_subtotal, v_subtotal,
    'pending', trim(coalesce(p_buyer_label, '')), trim(coalesce(p_buyer_contact, '')),
    p_checkout_request_id, p_affiliate_id
  ) RETURNING id INTO v_order_id;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items) AS x(product_id uuid, quantity integer)
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
      AND workspace_id = p_workspace_id
      AND is_published = true;

    INSERT INTO public.store_order_items (
      workspace_id, order_id, product_id, product_name,
      unit_price_minor, quantity, line_total_minor
    ) VALUES (
      p_workspace_id, v_order_id, v_product.id, v_product.name,
      v_product.price_minor, v_item.quantity, v_product.price_minor * v_item.quantity
    );
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'status', 'pending',
    'currency', v_currency,
    'total_minor', v_subtotal
  );
END;
$function$;
