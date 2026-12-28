-- ==============================================================================
-- MONARCH Intelligence — Migration 0012: Stage 4 Damaged Cost Memo RPC Support
-- ==============================================================================
-- Extends get_variant_period_metrics(date, date) to surface non-additive
-- unrecovered COGS memos (`damaged_cost_memo`) for both period refund-date
-- activity and order-cohort returns without duplicating COGS or write-offs.
--
-- Security: STABLE SECURITY INVOKER with empty search_path (`SET search_path = ''`),
-- strictly schema-qualified references, PUBLIC execute revoked, and EXECUTE
-- granted solely to anon, authenticated, and service_role.

DROP FUNCTION IF EXISTS public.get_variant_period_metrics(date, date);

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
    period_damaged_cost_memo text,
    cohort_units_restocked integer,
    cohort_units_damaged_non_restock integer,
    cohort_goodwill_refund_count integer,
    cohort_refunds_ex_vat text,
    cohort_damaged_cost_memo text,
    on_hand_qty_as_of_end integer,
    moving_avg_cost_as_of_end text,
    inventory_value_as_of_end text,
    first_stock_date_wat date,
    trailing_30d_units_sold integer,
    trailing_60d_units_sold integer,
    trailing_90d_units_sold integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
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
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev,
            COALESCE(SUM(CASE WHEN ri.disposition = 'damaged_non_restock' THEN ri.damaged_cost_memo ELSE 0 END), 0)::numeric(14,2) AS period_damaged_memo
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.variant_id
    ),
    cohort_refunds_in_period AS (
        SELECT
            ri.variant_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.quantity_refunded ELSE 0 END), 0)::integer AS cohort_units_restocked,
            COALESCE(SUM(CASE WHEN ri.disposition = 'damaged_non_restock' THEN ri.quantity_refunded ELSE 0 END), 0)::integer AS cohort_units_damaged,
            COUNT(*) FILTER (WHERE ri.disposition = 'goodwill_partial')::integer AS cohort_goodwill_cnt,
            COALESCE(SUM(ri.line_refund_ex_vat), 0)::numeric(14,2) AS cohort_refunds_ex_vat,
            COALESCE(SUM(CASE WHEN ri.disposition = 'damaged_non_restock' THEN ri.damaged_cost_memo ELSE 0 END), 0)::numeric(14,2) AS cohort_damaged_memo
        FROM public.refund_items ri
        JOIN public.order_items oi ON oi.id = ri.order_item_id
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.variant_id
    ),
    inv_as_of AS (
        SELECT * FROM public.get_inventory_valuation_as_of(p_end_date)
    ),
    first_movement AS (
        SELECT
            im.variant_id,
            MIN(im.occurred_date_wat) AS first_stock_date_wat
        FROM public.inventory_movements im
        WHERE im.occurred_date_wat <= p_end_date
        GROUP BY im.variant_id
    ),
    trailing_vel AS (
        SELECT
            oi.variant_id,
            COALESCE(SUM(CASE WHEN o.order_date_wat >= (p_end_date - 29) THEN oi.quantity ELSE 0 END), 0)::integer AS u30,
            COALESCE(SUM(CASE WHEN o.order_date_wat >= (p_end_date - 59) THEN oi.quantity ELSE 0 END), 0)::integer AS u60,
            COALESCE(SUM(oi.quantity), 0)::integer AS u90
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN (p_end_date - 89) AND p_end_date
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
        COALESCE(rp.period_damaged_memo, 0.00)::text AS period_damaged_cost_memo,
        COALESCE(crp.cohort_units_restocked, 0)::integer AS cohort_units_restocked,
        COALESCE(crp.cohort_units_damaged, 0)::integer AS cohort_units_damaged_non_restock,
        COALESCE(crp.cohort_goodwill_cnt, 0)::integer AS cohort_goodwill_refund_count,
        COALESCE(crp.cohort_refunds_ex_vat, 0.00)::text AS cohort_refunds_ex_vat,
        COALESCE(crp.cohort_damaged_memo, 0.00)::text AS cohort_damaged_cost_memo,
        COALESCE(ia.on_hand_qty, 0)::integer AS on_hand_qty_as_of_end,
        COALESCE(ia.moving_avg_cost, '0.0000') AS moving_avg_cost_as_of_end,
        COALESCE(ia.inventory_value, '0.00') AS inventory_value_as_of_end,
        COALESCE(fm.first_stock_date_wat, p_end_date) AS first_stock_date_wat,
        COALESCE(tv.u30, 0)::integer AS trailing_30d_units_sold,
        COALESCE(tv.u60, 0)::integer AS trailing_60d_units_sold,
        COALESCE(tv.u90, 0)::integer AS trailing_90d_units_sold
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.product_categories pc ON pc.id = p.category_id
    LEFT JOIN sales_in_period sp ON sp.variant_id = pv.id
    LEFT JOIN refunds_in_period rp ON rp.variant_id = pv.id
    LEFT JOIN cohort_refunds_in_period crp ON crp.variant_id = pv.id
    LEFT JOIN inv_as_of ia ON ia.variant_id = pv.id
    LEFT JOIN first_movement fm ON fm.variant_id = pv.id
    LEFT JOIN trailing_vel tv ON tv.variant_id = pv.id
    ORDER BY pc.sort_order ASC, pv.sku ASC;
$$;

DO $$
BEGIN
    REVOKE ALL ON FUNCTION public.get_variant_period_metrics(date, date) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        GRANT EXECUTE ON FUNCTION public.get_variant_period_metrics(date, date) TO anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION public.get_variant_period_metrics(date, date) TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.get_variant_period_metrics(date, date) TO service_role;
    END IF;
END $$;
