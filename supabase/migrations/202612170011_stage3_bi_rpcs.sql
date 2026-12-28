-- ==============================================================================
-- MONARCH Intelligence — Migration 0011: Stage 3 BI RPC Enhancements
-- ==============================================================================
-- Adds read-only SQL aggregation support for:
-- 1. New vs. returning customer period refund-date net sales and order-cohort
--    refunds inside get_sales_composition_daily(date, date).
-- 2. Marketing daily channel metrics time series via
--    get_marketing_daily_channel_metrics(date, date) for trend buckets and
--    previous-period / year-over-year comparisons.
-- 3. Order-cohort vs. period return distinction, first_stock_date_wat, and
--    trailing_90d_units_sold inside get_variant_period_metrics(date, date).
--
-- Security: All functions remain STABLE SECURITY INVOKER with empty search_path
-- (`SET search_path = ''`), strictly schema-qualified references, PUBLIC execute
-- revoked, and EXECUTE granted only to anon, authenticated, and service_role.

-- ------------------------------------------------------------------------------
-- 1. Extend get_sales_composition_daily with New vs Returning Refund Splits
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_sales_composition_daily(date, date);

CREATE FUNCTION public.get_sales_composition_daily(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    report_date date,
    free_shipping_orders integer,
    paid_shipping_orders integer,
    new_customer_orders integer,
    returning_customer_orders integer,
    new_customer_net_before_refunds_ex_vat text,
    returning_customer_net_before_refunds_ex_vat text,
    new_customer_period_refunds_ex_vat text,
    returning_customer_period_refunds_ex_vat text,
    order_cohort_refunds_ex_vat text,
    order_cohort_refunded_orders integer,
    new_customer_cohort_refunds_ex_vat text,
    returning_customer_cohort_refunds_ex_vat text,
    lagos_courier_expense text,
    interstate_courier_expense text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cohort_refunds_by_order AS (
        SELECT
            r.order_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS ref_ex_vat
        FROM public.refunds r
        GROUP BY r.order_id
    ),
    slices AS (
        -- Orders & order-cohort refunds anchored by o.order_date_wat
        SELECT
            o.order_date_wat AS dt,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged = 0)::integer AS free_ship,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged > 0)::integer AS paid_ship,
            COUNT(*) FILTER (WHERE o.is_first_customer_order = true)::integer AS new_orders,
            COUNT(*) FILTER (WHERE o.is_first_customer_order = false)::integer AS ret_orders,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = true THEN o.net_merchandise_ex_vat ELSE 0 END), 0)::numeric(14,2) AS new_net,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = false THEN o.net_merchandise_ex_vat ELSE 0 END), 0)::numeric(14,2) AS ret_net,
            0::numeric(14,2) AS new_period_ref,
            0::numeric(14,2) AS ret_period_ref,
            COALESCE(SUM(COALESCE(cr.ref_ex_vat, 0)), 0)::numeric(14,2) AS cohort_ref_amt,
            COUNT(*) FILTER (WHERE COALESCE(cr.ref_ex_vat, 0) > 0)::integer AS cohort_ref_cnt,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = true THEN COALESCE(cr.ref_ex_vat, 0) ELSE 0 END), 0)::numeric(14,2) AS new_cohort_ref,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = false THEN COALESCE(cr.ref_ex_vat, 0) ELSE 0 END), 0)::numeric(14,2) AS ret_cohort_ref,
            0::numeric(14,2) AS lagos_cour,
            0::numeric(14,2) AS inter_cour
        FROM public.orders o
        LEFT JOIN cohort_refunds_by_order cr ON cr.order_id = o.id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.order_date_wat

        UNION ALL

        -- Period refund transactions anchored by r.refund_date_wat, classified by original order flag
        SELECT
            r.refund_date_wat AS dt,
            0, 0, 0, 0,
            0::numeric(14,2), 0::numeric(14,2),
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = true THEN r.merchandise_refund_ex_vat ELSE 0 END), 0)::numeric(14,2) AS new_period_ref,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = false THEN r.merchandise_refund_ex_vat ELSE 0 END), 0)::numeric(14,2) AS ret_period_ref,
            0::numeric(14,2), 0, 0::numeric(14,2), 0::numeric(14,2),
            0::numeric(14,2), 0::numeric(14,2)
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY r.refund_date_wat

        UNION ALL

        -- Courier batch expenses by zone
        SELECT
            oe.expense_date AS dt,
            0, 0, 0, 0,
            0::numeric(14,2), 0::numeric(14,2),
            0::numeric(14,2), 0::numeric(14,2),
            0::numeric(14,2), 0, 0::numeric(14,2), 0::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.code = 'COURIER_LAGOS' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.code = 'COURIER_INTERSTATE' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2)
        FROM public.operating_expenses oe
        JOIN public.expense_categories ec ON ec.id = oe.expense_category_id
        WHERE oe.expense_date BETWEEN p_start_date AND p_end_date
          AND ec.pnl_group = 'fulfillment_courier'
        GROUP BY oe.expense_date
    )
    SELECT
        s.dt AS report_date,
        SUM(s.free_ship)::integer AS free_shipping_orders,
        SUM(s.paid_ship)::integer AS paid_shipping_orders,
        SUM(s.new_orders)::integer AS new_customer_orders,
        SUM(s.ret_orders)::integer AS returning_customer_orders,
        SUM(s.new_net)::text AS new_customer_net_before_refunds_ex_vat,
        SUM(s.ret_net)::text AS returning_customer_net_before_refunds_ex_vat,
        SUM(s.new_period_ref)::text AS new_customer_period_refunds_ex_vat,
        SUM(s.ret_period_ref)::text AS returning_customer_period_refunds_ex_vat,
        SUM(s.cohort_ref_amt)::text AS order_cohort_refunds_ex_vat,
        SUM(s.cohort_ref_cnt)::integer AS order_cohort_refunded_orders,
        SUM(s.new_cohort_ref)::text AS new_customer_cohort_refunds_ex_vat,
        SUM(s.ret_cohort_ref)::text AS returning_customer_cohort_refunds_ex_vat,
        SUM(s.lagos_cour)::text AS lagos_courier_expense,
        SUM(s.inter_cour)::text AS interstate_courier_expense
    FROM slices s
    GROUP BY s.dt
    ORDER BY s.dt ASC;
$$;

-- ------------------------------------------------------------------------------
-- 2. Daily Marketing Channel Metrics Time Series
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_marketing_daily_channel_metrics(date, date);

CREATE FUNCTION public.get_marketing_daily_channel_metrics(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    report_date date,
    channel_id uuid,
    channel_slug text,
    channel_name text,
    is_paid_channel boolean,
    spend_amount text,
    impressions bigint,
    clicks bigint,
    attributed_orders integer,
    attributed_gross_sales_ex_vat text,
    attributed_discounts_ex_vat text,
    attributed_net_before_refunds_ex_vat text,
    attributed_refunds_ex_vat text,
    attributed_gross_cogs text,
    attributed_cogs_reversed text,
    attributed_payment_fees text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH spend_daily AS (
        SELECT
            msd.spend_date AS dt,
            msd.channel_id,
            COALESCE(SUM(msd.spend_amount), 0)::numeric(14,2) AS spend_amount,
            COALESCE(SUM(msd.impressions), 0)::bigint AS impressions,
            COALESCE(SUM(msd.clicks), 0)::bigint AS clicks
        FROM public.marketing_spend_daily msd
        WHERE msd.spend_date BETWEEN p_start_date AND p_end_date
        GROUP BY msd.spend_date, msd.channel_id
    ),
    order_cogs_by_order AS (
        SELECT
            oi.order_id,
            COALESCE(SUM(oi.line_cogs_total), 0)::numeric(14,2) AS order_cogs
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY oi.order_id
    ),
    order_daily AS (
        SELECT
            o.order_date_wat AS dt,
            o.marketing_channel_id AS channel_id,
            COUNT(*)::integer AS attributed_orders,
            COALESCE(SUM(o.gross_merchandise_ex_vat), 0)::numeric(14,2) AS gross_sales,
            COALESCE(SUM(o.discount_ex_vat), 0)::numeric(14,2) AS discounts,
            COALESCE(SUM(o.net_merchandise_ex_vat), 0)::numeric(14,2) AS net_before_ref,
            COALESCE(SUM(COALESCE(oc.order_cogs, 0)), 0)::numeric(14,2) AS gross_cogs,
            COALESCE(SUM(o.payment_gateway_fee), 0)::numeric(14,2) AS gw_fees
        FROM public.orders o
        LEFT JOIN order_cogs_by_order oc ON oc.order_id = o.id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.order_date_wat, o.marketing_channel_id
    ),
    refund_cogs_by_refund AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.refund_id
    ),
    refund_daily AS (
        SELECT
            r.refund_date_wat AS dt,
            o.marketing_channel_id AS channel_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS refunds_ex_vat,
            COALESCE(SUM(COALESCE(rc.cogs_rev, 0)), 0)::numeric(14,2) AS cogs_rev,
            COALESCE(SUM(r.payment_fee_reversed), 0)::numeric(14,2) AS fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN refund_cogs_by_refund rc ON rc.refund_id = r.id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY r.refund_date_wat, o.marketing_channel_id
    ),
    keys AS (
        SELECT dt, channel_id FROM spend_daily
        UNION
        SELECT dt, channel_id FROM order_daily
        UNION
        SELECT dt, channel_id FROM refund_daily
    )
    SELECT
        k.dt AS report_date,
        mc.id AS channel_id,
        mc.slug AS channel_slug,
        mc.name AS channel_name,
        mc.is_paid_channel,
        COALESCE(sd.spend_amount, 0.00)::text AS spend_amount,
        COALESCE(sd.impressions, 0)::bigint AS impressions,
        COALESCE(sd.clicks, 0)::bigint AS clicks,
        COALESCE(od.attributed_orders, 0)::integer AS attributed_orders,
        COALESCE(od.gross_sales, 0.00)::text AS attributed_gross_sales_ex_vat,
        COALESCE(od.discounts, 0.00)::text AS attributed_discounts_ex_vat,
        COALESCE(od.net_before_ref, 0.00)::text AS attributed_net_before_refunds_ex_vat,
        COALESCE(rd.refunds_ex_vat, 0.00)::text AS attributed_refunds_ex_vat,
        COALESCE(od.gross_cogs, 0.00)::text AS attributed_gross_cogs,
        COALESCE(rd.cogs_rev, 0.00)::text AS attributed_cogs_reversed,
        (COALESCE(od.gw_fees, 0.00) - COALESCE(rd.fee_rev, 0.00))::text AS attributed_payment_fees
    FROM keys k
    JOIN public.marketing_channels mc ON mc.id = k.channel_id
    LEFT JOIN spend_daily sd ON sd.dt = k.dt AND sd.channel_id = k.channel_id
    LEFT JOIN order_daily od ON od.dt = k.dt AND od.channel_id = k.channel_id
    LEFT JOIN refund_daily rd ON rd.dt = k.dt AND rd.channel_id = k.channel_id
    ORDER BY k.dt ASC, mc.slug ASC;
$$;

-- ------------------------------------------------------------------------------
-- 3. Extend get_variant_period_metrics with Cohort Returns, First Stock Date,
--    and Trailing 90-Day Velocity
-- ------------------------------------------------------------------------------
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
    cohort_units_restocked integer,
    cohort_units_damaged_non_restock integer,
    cohort_goodwill_refund_count integer,
    cohort_refunds_ex_vat text,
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
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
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
            COALESCE(SUM(ri.line_refund_ex_vat), 0)::numeric(14,2) AS cohort_refunds_ex_vat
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
        COALESCE(crp.cohort_units_restocked, 0)::integer AS cohort_units_restocked,
        COALESCE(crp.cohort_units_damaged, 0)::integer AS cohort_units_damaged_non_restock,
        COALESCE(crp.cohort_goodwill_cnt, 0)::integer AS cohort_goodwill_refund_count,
        COALESCE(crp.cohort_refunds_ex_vat, 0.00)::text AS cohort_refunds_ex_vat,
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

-- ------------------------------------------------------------------------------
-- 4. Explicit Function Privileges (matching hardened baseline)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    fn_sig text;
    stage3_reporting_fns text[] := ARRAY[
        'public.get_sales_composition_daily(date, date)',
        'public.get_marketing_daily_channel_metrics(date, date)',
        'public.get_variant_period_metrics(date, date)'
    ];
BEGIN
    FOREACH fn_sig IN ARRAY stage3_reporting_fns LOOP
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
