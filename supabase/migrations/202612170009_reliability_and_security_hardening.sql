-- ==============================================================================
-- MONARCH Intelligence — Migration 0009: Reliability & Security Hardening
-- ==============================================================================
-- Fixes:
-- 1. Inventory valuation RPC returns exact numeric strings (::text) rather than
--    JSON numbers, preventing IEEE-754 float coercion over PostgREST.
-- 2. Renames get_sales_by_state.cohort_refunds_ex_vat -> period_refunds_ex_vat
--    to match its refund_date_wat transaction-date SQL semantics.
-- 3. Adds read-only count RPCs (get_sales_orders_count, get_variant_movements_count)
--    so out-of-range pagination offsets preserve accurate totalCount.
-- 4. Hardens all SQL functions with explicit SET search_path = public, revokes
--    PUBLIC execute, grants read-only reporting RPCs strictly to
--    anon/authenticated/service_role, and restricts reconcile_monarch_ledger() &
--    validation triggers from anon/authenticated callers.

-- ------------------------------------------------------------------------------
-- 1. Recreate get_inventory_valuation_as_of (::text precision) & dependent
--    get_variant_period_metrics
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_variant_period_metrics(date, date);
DROP FUNCTION IF EXISTS public.get_inventory_valuation_as_of(date);

CREATE FUNCTION public.get_inventory_valuation_as_of(p_as_of_date date)
RETURNS TABLE(
    variant_id uuid,
    on_hand_qty integer,
    moving_avg_cost text,
    inventory_value text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    SELECT DISTINCT ON (im.variant_id)
        im.variant_id,
        im.qty_after AS on_hand_qty,
        im.moving_avg_cost_after::text AS moving_avg_cost,
        im.inventory_value_after::text AS inventory_value
    FROM public.inventory_movements im
    WHERE im.occurred_date_wat <= p_as_of_date
    ORDER BY im.variant_id, im.occurred_date_wat DESC, im.id DESC;
$$;

CREATE FUNCTION public.get_variant_period_metrics(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    variant_id uuid,
    sku text,
    product_id uuid,
    sku_prefix text,
    product_name text,
    collection_name text,
    season_tag text,
    category_slug text,
    category_name text,
    category_sort_order smallint,
    return_alert_threshold text,
    size text,
    color text,
    retail_price_vat_incl text,
    reorder_point integer,
    units_sold integer,
    gross_sales_ex_vat text,
    discounts_ex_vat text,
    net_sales_before_refunds_ex_vat text,
    gross_cogs text,
    units_restocked integer,
    units_damaged_non_restock integer,
    goodwill_refund_count integer,
    refunds_ex_vat text,
    cogs_reversed text,
    on_hand_qty_as_of_end integer,
    moving_avg_cost_as_of_end text,
    inventory_value_as_of_end text,
    trailing_30d_units_sold integer,
    trailing_60d_units_sold integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    WITH sales_in_period AS (
        SELECT
            oi.variant_id,
            SUM(oi.quantity)::integer AS units_sold,
            SUM(oi.line_gross_ex_vat)::numeric(14,2) AS gross_sales,
            SUM(oi.line_discount_ex_vat)::numeric(14,2) AS discounts,
            SUM(oi.line_net_ex_vat)::numeric(14,2) AS net_sales,
            SUM(oi.line_cogs_total)::numeric(14,2) AS gross_cogs
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY oi.variant_id
    ),
    refunds_in_period AS (
        SELECT
            ri.variant_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.quantity_refunded ELSE 0 END), 0)::integer AS units_restocked,
            COALESCE(SUM(CASE WHEN ri.disposition = 'damaged_non_restock' THEN ri.quantity_refunded ELSE 0 END), 0)::integer AS units_damaged,
            COUNT(*) FILTER (WHERE ri.disposition = 'goodwill_partial')::integer AS goodwill_cnt,
            COALESCE(SUM(ri.line_refund_ex_vat), 0)::numeric(14,2) AS refunds_ex_vat,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.variant_id
    ),
    inv_as_of AS (
        SELECT * FROM public.get_inventory_valuation_as_of(p_end_date)
    ),
    trailing_vel AS (
        SELECT
            oi.variant_id,
            COALESCE(SUM(CASE WHEN o.order_date_wat >= (p_end_date - 29) THEN oi.quantity ELSE 0 END), 0)::integer AS u30,
            COALESCE(SUM(CASE WHEN o.order_date_wat >= (p_end_date - 59) THEN oi.quantity ELSE 0 END), 0)::integer AS u60
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN (p_end_date - 59) AND p_end_date
        GROUP BY oi.variant_id
    )
    SELECT
        pv.id AS variant_id,
        pv.sku,
        p.id AS product_id,
        p.sku_prefix,
        p.name AS product_name,
        p.collection_name,
        p.season_tag,
        pc.slug AS category_slug,
        pc.name AS category_name,
        pc.sort_order AS category_sort_order,
        pc.return_alert_threshold::text,
        pv.size,
        pv.color,
        pv.retail_price_vat_incl::text,
        pv.reorder_point,
        COALESCE(sp.units_sold, 0)::integer AS units_sold,
        COALESCE(sp.gross_sales, 0.00)::text AS gross_sales_ex_vat,
        COALESCE(sp.discounts, 0.00)::text AS discounts_ex_vat,
        COALESCE(sp.net_sales, 0.00)::text AS net_sales_before_refunds_ex_vat,
        COALESCE(sp.gross_cogs, 0.00)::text AS gross_cogs,
        COALESCE(rp.units_restocked, 0)::integer AS units_restocked,
        COALESCE(rp.units_damaged, 0)::integer AS units_damaged_non_restock,
        COALESCE(rp.goodwill_cnt, 0)::integer AS goodwill_refund_count,
        COALESCE(rp.refunds_ex_vat, 0.00)::text AS refunds_ex_vat,
        COALESCE(rp.cogs_rev, 0.00)::text AS cogs_reversed,
        COALESCE(ia.on_hand_qty, 0)::integer AS on_hand_qty_as_of_end,
        COALESCE(ia.moving_avg_cost, '0.0000') AS moving_avg_cost_as_of_end,
        COALESCE(ia.inventory_value, '0.00') AS inventory_value_as_of_end,
        COALESCE(tv.u30, 0)::integer AS trailing_30d_units_sold,
        COALESCE(tv.u60, 0)::integer AS trailing_60d_units_sold
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.product_categories pc ON pc.id = p.category_id
    LEFT JOIN sales_in_period sp ON sp.variant_id = pv.id
    LEFT JOIN refunds_in_period rp ON rp.variant_id = pv.id
    LEFT JOIN inv_as_of ia ON ia.variant_id = pv.id
    LEFT JOIN trailing_vel tv ON tv.variant_id = pv.id
    ORDER BY pc.sort_order ASC, pv.sku ASC;
$$;

-- ------------------------------------------------------------------------------
-- 2. Recreate get_sales_by_state renaming cohort_refunds_ex_vat -> period_refunds_ex_vat
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_sales_by_state(date, date);

CREATE FUNCTION public.get_sales_by_state(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    shipping_state text,
    order_count integer,
    free_shipping_orders integer,
    paid_shipping_orders integer,
    gross_merchandise_ex_vat text,
    discounts_ex_vat text,
    period_refunds_ex_vat text,
    delivery_fee_charged_ex_vat text,
    delivery_fee_refunded_ex_vat text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    WITH order_state_agg AS (
        SELECT
            o.shipping_state,
            COUNT(*)::integer AS order_count,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged = 0)::integer AS free_shipping_orders,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged > 0)::integer AS paid_shipping_orders,
            COALESCE(SUM(o.gross_merchandise_ex_vat), 0)::numeric(14,2) AS gross_merch,
            COALESCE(SUM(o.discount_ex_vat), 0)::numeric(14,2) AS discounts,
            COALESCE(SUM(o.delivery_fee_ex_vat), 0)::numeric(14,2) AS deliv_charged
        FROM public.orders o
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.shipping_state
    ),
    refund_state_agg AS (
        SELECT
            o.shipping_state,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS refunds_merch,
            COALESCE(SUM(r.delivery_fee_refund_ex_vat), 0)::numeric(14,2) AS refunds_deliv
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.shipping_state
    )
    SELECT
        COALESCE(osa.shipping_state, rsa.shipping_state) AS shipping_state,
        COALESCE(osa.order_count, 0)::integer AS order_count,
        COALESCE(osa.free_shipping_orders, 0)::integer AS free_shipping_orders,
        COALESCE(osa.paid_shipping_orders, 0)::integer AS paid_shipping_orders,
        COALESCE(osa.gross_merch, 0)::text AS gross_merchandise_ex_vat,
        COALESCE(osa.discounts, 0)::text AS discounts_ex_vat,
        COALESCE(rsa.refunds_merch, 0)::text AS period_refunds_ex_vat,
        COALESCE(osa.deliv_charged, 0)::text AS delivery_fee_charged_ex_vat,
        COALESCE(rsa.refunds_deliv, 0)::text AS delivery_fee_refunded_ex_vat
    FROM order_state_agg osa
    FULL OUTER JOIN refund_state_agg rsa ON rsa.shipping_state = osa.shipping_state
    ORDER BY COALESCE(osa.gross_merch, 0) DESC, COALESCE(osa.shipping_state, rsa.shipping_state) ASC;
$$;

-- ------------------------------------------------------------------------------
-- 3. Add Read-Only Count RPCs for Accurate Out-of-Range Pagination Metadata
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.get_sales_orders_count(
    p_start_date date,
    p_end_date date,
    p_status text DEFAULT NULL,
    p_channel_slug text DEFAULT NULL,
    p_state text DEFAULT NULL
)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    SELECT COUNT(*)::bigint
    FROM public.orders o
    JOIN public.marketing_channels mc ON mc.id = o.marketing_channel_id
    WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
      AND (p_status IS NULL OR o.status = p_status)
      AND (p_channel_slug IS NULL OR mc.slug = p_channel_slug)
      AND (p_state IS NULL OR o.shipping_state = p_state);
$$;

CREATE FUNCTION public.get_variant_movements_count(p_variant_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    SELECT COUNT(*)::bigint
    FROM public.inventory_movements im
    WHERE im.variant_id = p_variant_id;
$$;

-- ------------------------------------------------------------------------------
-- 4. Pin search_path & Apply Explicit Privilege Boundaries Across All Public
--    Functions
-- ------------------------------------------------------------------------------
ALTER FUNCTION public.get_daily_pnl_series(date, date) SET search_path = public;
ALTER FUNCTION public.get_sales_composition_daily(date, date) SET search_path = public;
ALTER FUNCTION public.get_sales_orders_page(date, date, text, text, text, integer, integer) SET search_path = public;
ALTER FUNCTION public.get_variant_movements(uuid, integer, integer) SET search_path = public;
ALTER FUNCTION public.get_marketing_period_metrics(date, date) SET search_path = public;

ALTER FUNCTION public.reconcile_monarch_ledger() SET search_path = public;
ALTER FUNCTION public.fn_validate_order_campaign_channel() SET search_path = public;
ALTER FUNCTION public.fn_validate_refund_dates() SET search_path = public;
ALTER FUNCTION public.fn_validate_refund_item_integrity() SET search_path = public;
ALTER FUNCTION public.fn_validate_tax_profile_overlap() SET search_path = public;

DO $$
DECLARE
    fn_sig text;
    public_reporting_fns text[] := ARRAY[
        'public.get_inventory_valuation_as_of(date)',
        'public.get_daily_pnl_series(date, date)',
        'public.get_sales_composition_daily(date, date)',
        'public.get_sales_by_state(date, date)',
        'public.get_sales_orders_page(date, date, text, text, text, integer, integer)',
        'public.get_sales_orders_count(date, date, text, text, text)',
        'public.get_variant_period_metrics(date, date)',
        'public.get_variant_movements(uuid, integer, integer)',
        'public.get_variant_movements_count(uuid)',
        'public.get_marketing_period_metrics(date, date)'
    ];
    internal_fns text[] := ARRAY[
        'public.reconcile_monarch_ledger()',
        'public.fn_validate_order_campaign_channel()',
        'public.fn_validate_refund_dates()',
        'public.fn_validate_refund_item_integrity()',
        'public.fn_validate_tax_profile_overlap()'
    ];
BEGIN
    FOREACH fn_sig IN ARRAY public_reporting_fns LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn_sig);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', fn_sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn_sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
        END IF;
    END LOOP;

    FOREACH fn_sig IN ARRAY internal_fns LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn_sig);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', fn_sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', fn_sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
        END IF;
    END LOOP;
END $$;
