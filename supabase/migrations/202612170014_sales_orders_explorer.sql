-- ==============================================================================
-- MONARCH Intelligence — Migration 0014: Sales Order Explorer Filtering & Sorting
-- ==============================================================================
-- Additive read-only RPC upgrade (zero table, schema, or seed changes):
-- 1. Replaces get_sales_orders_page and get_sales_orders_count (with backward-
--    compatible trailing DEFAULT NULL parameters) to support server-side
--    filtering by customer type (new/returning), shipping tier (free/paid), and
--    safe case-insensitive order-number / customer-code / state search.
-- 2. Supports deterministic SQL sorting (date, gross, post-refund net sales,
--    discounts, refunds) without loading the full order dataset into memory.
-- 3. Exposes customer_code, delivery_fee_charged, delivery_fee_refund_ex_vat,
--    and net_after_refunds_ex_vat alongside all existing fields.
--
-- Security: Both functions remain STABLE SECURITY INVOKER with SET search_path = '',
-- schema-qualified references, PUBLIC execute revoked, and EXECUTE granted solely
-- to anon, authenticated, and service_role.

DROP FUNCTION IF EXISTS public.get_sales_orders_page(date, date, text, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.get_sales_orders_page(date, date, text, text, text, integer, integer, text, text, text, text);
DROP FUNCTION IF EXISTS public.get_sales_orders_count(date, date, text, text, text);
DROP FUNCTION IF EXISTS public.get_sales_orders_count(date, date, text, text, text, text, text, text);

CREATE FUNCTION public.get_sales_orders_page(
    p_start_date date,
    p_end_date date,
    p_status text DEFAULT NULL,
    p_channel_slug text DEFAULT NULL,
    p_state text DEFAULT NULL,
    p_limit integer DEFAULT 25,
    p_offset integer DEFAULT 0,
    p_customer_type text DEFAULT NULL,
    p_shipping_type text DEFAULT NULL,
    p_search text DEFAULT NULL,
    p_sort_by text DEFAULT 'order_date_desc'
)
RETURNS TABLE(
    total_count bigint,
    order_id uuid,
    order_number text,
    order_date_wat date,
    status text,
    channel_slug text,
    channel_name text,
    shipping_state text,
    is_first_customer_order boolean,
    item_units integer,
    category_summary text,
    gross_merchandise_ex_vat text,
    discount_ex_vat text,
    net_merchandise_ex_vat text,
    delivery_fee_ex_vat text,
    payment_gateway_fee text,
    merchandise_vat_amount text,
    refund_total_ex_vat text,
    refund_dispositions text,
    customer_code text,
    delivery_fee_charged text,
    delivery_fee_refund_ex_vat text,
    net_after_refunds_ex_vat text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH params AS (
        SELECT
            NULLIF(BTRIM(p_status), '') AS status_filter,
            NULLIF(BTRIM(p_channel_slug), '') AS channel_filter,
            NULLIF(BTRIM(p_state), '') AS state_filter,
            NULLIF(BTRIM(p_customer_type), '') AS customer_filter,
            NULLIF(BTRIM(p_shipping_type), '') AS shipping_filter,
            CASE
                WHEN NULLIF(BTRIM(p_search), '') IS NULL THEN NULL
                ELSE '%' || REPLACE(REPLACE(REPLACE(BTRIM(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
            END AS search_pattern,
            COALESCE(NULLIF(BTRIM(p_sort_by), ''), 'order_date_desc') AS sort_key
    ),
    filtered AS (
        SELECT
            o.id,
            o.order_number,
            c.customer_code,
            o.order_date_wat,
            o.ordered_at,
            o.status,
            mc.slug AS channel_slug,
            mc.name AS channel_name,
            o.shipping_state,
            o.is_first_customer_order,
            o.gross_merchandise_ex_vat,
            o.discount_ex_vat,
            o.net_merchandise_ex_vat,
            o.delivery_fee_charged,
            o.delivery_fee_ex_vat,
            o.payment_gateway_fee,
            o.merchandise_vat_amount
        FROM public.orders o
        JOIN public.customers c ON c.id = o.customer_id
        JOIN public.marketing_channels mc ON mc.id = o.marketing_channel_id
        CROSS JOIN params pm
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND (pm.status_filter IS NULL OR o.status = pm.status_filter)
          AND (pm.channel_filter IS NULL OR mc.slug = pm.channel_filter)
          AND (pm.state_filter IS NULL OR o.shipping_state = pm.state_filter)
          AND (
              pm.customer_filter IS NULL
              OR (pm.customer_filter = 'new' AND o.is_first_customer_order)
              OR (pm.customer_filter = 'returning' AND NOT o.is_first_customer_order)
          )
          AND (
              pm.shipping_filter IS NULL
              OR (pm.shipping_filter = 'free' AND o.delivery_fee_ex_vat = 0)
              OR (pm.shipping_filter = 'paid' AND o.delivery_fee_ex_vat > 0)
          )
          AND (
              pm.search_pattern IS NULL
              OR o.order_number ILIKE pm.search_pattern ESCAPE '\'
              OR c.customer_code ILIKE pm.search_pattern ESCAPE '\'
              OR o.shipping_state ILIKE pm.search_pattern ESCAPE '\'
          )
    ),
    filtered_refunds AS (
        SELECT
            r.order_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0.00)::numeric(14,2) AS refund_total,
            COALESCE(SUM(r.delivery_fee_refund_ex_vat), 0.00)::numeric(14,2) AS delivery_refund_total,
            STRING_AGG(DISTINCT r.primary_disposition, ', ' ORDER BY r.primary_disposition) AS dispositions
        FROM public.refunds r
        JOIN filtered f ON f.id = r.order_id
        GROUP BY r.order_id
    ),
    enriched AS (
        SELECT
            f.*,
            COALESCE(fr.refund_total, 0.00)::numeric(14,2) AS refund_total_num,
            COALESCE(fr.delivery_refund_total, 0.00)::numeric(14,2) AS delivery_refund_num,
            COALESCE(fr.dispositions, '') AS refund_dispositions,
            (f.net_merchandise_ex_vat - COALESCE(fr.refund_total, 0.00))::numeric(14,2) AS net_after_refunds_num
        FROM filtered f
        LEFT JOIN filtered_refunds fr ON fr.order_id = f.id
    ),
    counted AS (
        SELECT COUNT(*)::bigint AS total_count FROM filtered
    ),
    paged AS (
        SELECT e.*, pm.sort_key
        FROM enriched e
        CROSS JOIN params pm
        ORDER BY
            CASE WHEN pm.sort_key = 'order_date_desc' THEN e.ordered_at END DESC NULLS LAST,
            CASE WHEN pm.sort_key = 'order_date_asc' THEN e.ordered_at END ASC NULLS LAST,
            CASE WHEN pm.sort_key = 'gross_desc' THEN e.gross_merchandise_ex_vat END DESC NULLS LAST,
            CASE WHEN pm.sort_key = 'gross_asc' THEN e.gross_merchandise_ex_vat END ASC NULLS LAST,
            CASE WHEN pm.sort_key = 'net_sales_desc' THEN e.net_after_refunds_num END DESC NULLS LAST,
            CASE WHEN pm.sort_key = 'net_sales_asc' THEN e.net_after_refunds_num END ASC NULLS LAST,
            CASE WHEN pm.sort_key = 'refunds_desc' THEN e.refund_total_num END DESC NULLS LAST,
            CASE WHEN pm.sort_key = 'discounts_desc' THEN e.discount_ex_vat END DESC NULLS LAST,
            e.ordered_at DESC,
            e.id ASC
        LIMIT LEAST(GREATEST(p_limit, 1), 100)
        OFFSET GREATEST(p_offset, 0)
    ),
    item_agg AS (
        SELECT
            oi.order_id,
            SUM(oi.quantity)::integer AS item_units,
            STRING_AGG(DISTINCT pc.name, ', ' ORDER BY pc.name) AS category_summary
        FROM public.order_items oi
        JOIN paged pg ON pg.id = oi.order_id
        JOIN public.product_variants pv ON pv.id = oi.variant_id
        JOIN public.products p ON p.id = pv.product_id
        JOIN public.product_categories pc ON pc.id = p.category_id
        GROUP BY oi.order_id
    )
    SELECT
        c.total_count,
        pg.id AS order_id,
        pg.order_number,
        pg.order_date_wat,
        pg.status,
        pg.channel_slug,
        pg.channel_name,
        pg.shipping_state,
        pg.is_first_customer_order,
        COALESCE(ia.item_units, 0)::integer AS item_units,
        COALESCE(ia.category_summary, '') AS category_summary,
        pg.gross_merchandise_ex_vat::text,
        pg.discount_ex_vat::text,
        pg.net_merchandise_ex_vat::text,
        pg.delivery_fee_ex_vat::text,
        pg.payment_gateway_fee::text,
        pg.merchandise_vat_amount::text,
        pg.refund_total_num::text AS refund_total_ex_vat,
        pg.refund_dispositions,
        pg.customer_code,
        pg.delivery_fee_charged::text,
        pg.delivery_refund_num::text AS delivery_fee_refund_ex_vat,
        pg.net_after_refunds_num::text AS net_after_refunds_ex_vat
    FROM paged pg
    CROSS JOIN counted c
    LEFT JOIN item_agg ia ON ia.order_id = pg.id
    ORDER BY
        CASE WHEN pg.sort_key = 'order_date_desc' THEN pg.ordered_at END DESC NULLS LAST,
        CASE WHEN pg.sort_key = 'order_date_asc' THEN pg.ordered_at END ASC NULLS LAST,
        CASE WHEN pg.sort_key = 'gross_desc' THEN pg.gross_merchandise_ex_vat END DESC NULLS LAST,
        CASE WHEN pg.sort_key = 'gross_asc' THEN pg.gross_merchandise_ex_vat END ASC NULLS LAST,
        CASE WHEN pg.sort_key = 'net_sales_desc' THEN pg.net_after_refunds_num END DESC NULLS LAST,
        CASE WHEN pg.sort_key = 'net_sales_asc' THEN pg.net_after_refunds_num END ASC NULLS LAST,
        CASE WHEN pg.sort_key = 'refunds_desc' THEN pg.refund_total_num END DESC NULLS LAST,
        CASE WHEN pg.sort_key = 'discounts_desc' THEN pg.discount_ex_vat END DESC NULLS LAST,
        pg.ordered_at DESC,
        pg.id ASC;
$$;

CREATE FUNCTION public.get_sales_orders_count(
    p_start_date date,
    p_end_date date,
    p_status text DEFAULT NULL,
    p_channel_slug text DEFAULT NULL,
    p_state text DEFAULT NULL,
    p_customer_type text DEFAULT NULL,
    p_shipping_type text DEFAULT NULL,
    p_search text DEFAULT NULL
)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH params AS (
        SELECT
            NULLIF(BTRIM(p_status), '') AS status_filter,
            NULLIF(BTRIM(p_channel_slug), '') AS channel_filter,
            NULLIF(BTRIM(p_state), '') AS state_filter,
            NULLIF(BTRIM(p_customer_type), '') AS customer_filter,
            NULLIF(BTRIM(p_shipping_type), '') AS shipping_filter,
            CASE
                WHEN NULLIF(BTRIM(p_search), '') IS NULL THEN NULL
                ELSE '%' || REPLACE(REPLACE(REPLACE(BTRIM(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
            END AS search_pattern
    )
    SELECT COUNT(*)::bigint
    FROM public.orders o
    JOIN public.customers c ON c.id = o.customer_id
    JOIN public.marketing_channels mc ON mc.id = o.marketing_channel_id
    CROSS JOIN params pm
    WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
      AND (pm.status_filter IS NULL OR o.status = pm.status_filter)
      AND (pm.channel_filter IS NULL OR mc.slug = pm.channel_filter)
      AND (pm.state_filter IS NULL OR o.shipping_state = pm.state_filter)
      AND (
          pm.customer_filter IS NULL
          OR (pm.customer_filter = 'new' AND o.is_first_customer_order)
          OR (pm.customer_filter = 'returning' AND NOT o.is_first_customer_order)
      )
      AND (
          pm.shipping_filter IS NULL
          OR (pm.shipping_filter = 'free' AND o.delivery_fee_ex_vat = 0)
          OR (pm.shipping_filter = 'paid' AND o.delivery_fee_ex_vat > 0)
      )
      AND (
          pm.search_pattern IS NULL
          OR o.order_number ILIKE pm.search_pattern ESCAPE '\'
          OR c.customer_code ILIKE pm.search_pattern ESCAPE '\'
          OR o.shipping_state ILIKE pm.search_pattern ESCAPE '\'
      );
$$;

DO $$
DECLARE
    fn_sig text;
    migrated_fns text[] := ARRAY[
        'public.get_sales_orders_page(date, date, text, text, text, integer, integer, text, text, text, text)',
        'public.get_sales_orders_count(date, date, text, text, text, text, text, text)'
    ];
BEGIN
    FOREACH fn_sig IN ARRAY migrated_fns LOOP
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
END $$;

NOTIFY pgrst, 'reload schema';
