-- ==============================================================================
-- MONARCH Intelligence — Migration 0008: Read-Only Deterministic Reporting RPCs
-- ==============================================================================
-- Purpose: Provide pre-grouped NUMERIC::text SQL aggregation functions so
-- Next.js server services using the anon key avoid PostgREST's 1,000-row cap
-- and never coerce PostgreSQL NUMERIC columns into IEEE-754 JS numbers.
-- All authoritative subtotals, margins, ROAS, Days of Cover, alerts, and tax
-- calculations remain strictly in TypeScript (src/lib/finance/* using decimal.js).

-- ------------------------------------------------------------------------------
-- 1. Daily Ledger Facts (canonical single-source P&L + VAT Memo inputs)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_daily_pnl_series(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    report_date date,
    order_count integer,
    order_item_count integer,
    refund_count integer,
    gross_merchandise_ex_vat text,
    discounts_ex_vat text,
    merchandise_refunds_ex_vat text,
    gross_cogs text,
    cogs_reversed_restocked text,
    delivery_fee_ex_vat text,
    delivery_fee_refund_ex_vat text,
    payment_gateway_fee text,
    payment_fee_reversed text,
    opex_marketing text,
    opex_fulfillment text,
    opex_payroll text,
    opex_rent text,
    opex_software text,
    opex_writeoff text,
    other_non_operating_income text,
    finance_costs text,
    output_vat_collected text,
    output_vat_reversed text,
    recoverable_input_vat_inventory text,
    recoverable_input_vat_expenses text,
    non_recoverable_vat_costs text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH daily_slices AS (
        -- Orders header (counts, delivery, payment gateway fee, output VAT)
        SELECT
            o.order_date_wat AS dt,
            COUNT(*)::integer AS order_count,
            0::integer AS order_item_count,
            0::integer AS refund_count,
            0::numeric(14,2) AS gross_merch,
            0::numeric(14,2) AS discounts,
            0::numeric(14,2) AS merch_refunds,
            0::numeric(14,2) AS gross_cogs,
            0::numeric(14,2) AS cogs_rev,
            COALESCE(SUM(o.delivery_fee_ex_vat), 0)::numeric(14,2) AS deliv_ex_vat,
            0::numeric(14,2) AS deliv_ref_ex_vat,
            COALESCE(SUM(o.payment_gateway_fee), 0)::numeric(14,2) AS gw_fee,
            0::numeric(14,2) AS gw_fee_rev,
            0::numeric(14,2) AS opex_mkt,
            0::numeric(14,2) AS opex_ful,
            0::numeric(14,2) AS opex_pay,
            0::numeric(14,2) AS opex_rent,
            0::numeric(14,2) AS opex_sw,
            0::numeric(14,2) AS opex_wo,
            0::numeric(14,2) AS other_inc,
            0::numeric(14,2) AS fin_cost,
            COALESCE(SUM(o.merchandise_vat_amount + o.delivery_vat_amount), 0)::numeric(14,2) AS out_vat,
            0::numeric(14,2) AS rev_vat,
            0::numeric(14,2) AS rec_vat_inv,
            0::numeric(14,2) AS rec_vat_exp,
            0::numeric(14,2) AS non_rec_vat
        FROM public.orders o
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.order_date_wat

        UNION ALL

        -- Order items (merchandise gross, discount, historical COGS)
        SELECT
            o.order_date_wat AS dt,
            0, COUNT(*)::integer, 0,
            COALESCE(SUM(oi.line_gross_ex_vat), 0)::numeric(14,2),
            COALESCE(SUM(oi.line_discount_ex_vat), 0)::numeric(14,2),
            0,
            COALESCE(SUM(oi.line_cogs_total), 0)::numeric(14,2),
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.order_date_wat

        UNION ALL

        -- Refunds header (by refund_date_wat: refund count, delivery refund, fee reversal, VAT reversed)
        SELECT
            r.refund_date_wat AS dt,
            0, 0, COUNT(*)::integer,
            0, 0, 0, 0, 0, 0,
            COALESCE(SUM(r.delivery_fee_refund_ex_vat), 0)::numeric(14,2),
            0,
            COALESCE(SUM(r.payment_fee_reversed), 0)::numeric(14,2),
            0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(r.merchandise_vat_reversed + r.delivery_vat_reversed), 0)::numeric(14,2),
            0, 0, 0
        FROM public.refunds r
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY r.refund_date_wat

        UNION ALL

        -- Refund items (by refund_date_wat: merchandise refunds & restocked COGS reversals only)
        SELECT
            r.refund_date_wat AS dt,
            0, 0, 0,
            0, 0,
            COALESCE(SUM(ri.line_refund_ex_vat), 0)::numeric(14,2),
            0,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2),
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY r.refund_date_wat

        UNION ALL

        -- Marketing spend daily (canonical marketing opex + service VAT)
        SELECT
            msd.spend_date AS dt,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(msd.spend_amount), 0)::numeric(14,2),
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(msd.recoverable_input_vat), 0)::numeric(14,2),
            COALESCE(SUM(msd.non_recoverable_vat_included), 0)::numeric(14,2)
        FROM public.marketing_spend_daily msd
        WHERE msd.spend_date BETWEEN p_start_date AND p_end_date
        GROUP BY msd.spend_date

        UNION ALL

        -- Operating expenses (fulfillment, payroll, rent, software, warehouse writeoffs + VAT)
        SELECT
            oe.expense_date AS dt,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(CASE WHEN ec.pnl_group = 'fulfillment_courier' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.pnl_group = 'payroll_operations' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.pnl_group = 'rent_utilities' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.pnl_group = 'software_platform' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN ec.pnl_group = 'inventory_writeoff' THEN oe.amount_recognized ELSE 0 END), 0)::numeric(14,2),
            0, 0, 0, 0, 0,
            COALESCE(SUM(oe.recoverable_input_vat), 0)::numeric(14,2),
            COALESCE(SUM(oe.non_recoverable_vat_included), 0)::numeric(14,2)
        FROM public.operating_expenses oe
        JOIN public.expense_categories ec ON ec.id = oe.expense_category_id
        WHERE oe.expense_date BETWEEN p_start_date AND p_end_date
        GROUP BY oe.expense_date

        UNION ALL

        -- Inventory receipt items (recoverable & non-recoverable input VAT on inventory)
        SELECT
            ir.received_date_wat AS dt,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(iri.recoverable_input_vat), 0)::numeric(14,2),
            0,
            COALESCE(SUM(iri.non_recoverable_vat_included), 0)::numeric(14,2)
        FROM public.inventory_receipt_items iri
        JOIN public.inventory_receipts ir ON ir.id = iri.receipt_id
        WHERE ir.received_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ir.received_date_wat

        UNION ALL

        -- Non-operating entries
        SELECT
            noe.entry_date AS dt,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            COALESCE(SUM(CASE WHEN noe.entry_type = 'other_income' THEN noe.amount ELSE 0 END), 0)::numeric(14,2),
            COALESCE(SUM(CASE WHEN noe.entry_type = 'finance_cost' THEN noe.amount ELSE 0 END), 0)::numeric(14,2),
            0, 0, 0, 0, 0
        FROM public.non_operating_entries noe
        WHERE noe.entry_date BETWEEN p_start_date AND p_end_date
        GROUP BY noe.entry_date
    )
    SELECT
        ds.dt AS report_date,
        SUM(ds.order_count)::integer AS order_count,
        SUM(ds.order_item_count)::integer AS order_item_count,
        SUM(ds.refund_count)::integer AS refund_count,
        SUM(ds.gross_merch)::text AS gross_merchandise_ex_vat,
        SUM(ds.discounts)::text AS discounts_ex_vat,
        SUM(ds.merch_refunds)::text AS merchandise_refunds_ex_vat,
        SUM(ds.gross_cogs)::text AS gross_cogs,
        SUM(ds.cogs_rev)::text AS cogs_reversed_restocked,
        SUM(ds.deliv_ex_vat)::text AS delivery_fee_ex_vat,
        SUM(ds.deliv_ref_ex_vat)::text AS delivery_fee_refund_ex_vat,
        SUM(ds.gw_fee)::text AS payment_gateway_fee,
        SUM(ds.gw_fee_rev)::text AS payment_fee_reversed,
        SUM(ds.opex_mkt)::text AS opex_marketing,
        SUM(ds.opex_ful)::text AS opex_fulfillment,
        SUM(ds.opex_pay)::text AS opex_payroll,
        SUM(ds.opex_rent)::text AS opex_rent,
        SUM(ds.opex_sw)::text AS opex_software,
        SUM(ds.opex_wo)::text AS opex_writeoff,
        SUM(ds.other_inc)::text AS other_non_operating_income,
        SUM(ds.fin_cost)::text AS finance_costs,
        SUM(ds.out_vat)::text AS output_vat_collected,
        SUM(ds.rev_vat)::text AS output_vat_reversed,
        SUM(ds.rec_vat_inv)::text AS recoverable_input_vat_inventory,
        SUM(ds.rec_vat_exp)::text AS recoverable_input_vat_expenses,
        SUM(ds.non_rec_vat)::text AS non_recoverable_vat_costs
    FROM daily_slices ds
    GROUP BY ds.dt
    ORDER BY ds.dt ASC;
$$;

-- ------------------------------------------------------------------------------
-- 2. Daily Sales Composition, Order-Cohort Refunds & Lagos/Interstate Courier
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sales_composition_daily(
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
    order_cohort_refunds_ex_vat text,
    order_cohort_refunded_orders integer,
    lagos_courier_expense text,
    interstate_courier_expense text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH cohort_refunds_by_order AS (
        SELECT
            r.order_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS ref_ex_vat
        FROM public.refunds r
        GROUP BY r.order_id
    ),
    slices AS (
        SELECT
            o.order_date_wat AS dt,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged = 0)::integer AS free_ship,
            COUNT(*) FILTER (WHERE o.delivery_fee_charged > 0)::integer AS paid_ship,
            COUNT(*) FILTER (WHERE o.is_first_customer_order = true)::integer AS new_orders,
            COUNT(*) FILTER (WHERE o.is_first_customer_order = false)::integer AS ret_orders,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = true THEN o.net_merchandise_ex_vat ELSE 0 END), 0)::numeric(14,2) AS new_net,
            COALESCE(SUM(CASE WHEN o.is_first_customer_order = false THEN o.net_merchandise_ex_vat ELSE 0 END), 0)::numeric(14,2) AS ret_net,
            COALESCE(SUM(COALESCE(cr.ref_ex_vat, 0)), 0)::numeric(14,2) AS cohort_ref_amt,
            COUNT(*) FILTER (WHERE COALESCE(cr.ref_ex_vat, 0) > 0)::integer AS cohort_ref_cnt,
            0::numeric(14,2) AS lagos_cour,
            0::numeric(14,2) AS inter_cour
        FROM public.orders o
        LEFT JOIN cohort_refunds_by_order cr ON cr.order_id = o.id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.order_date_wat

        UNION ALL

        SELECT
            oe.expense_date AS dt,
            0, 0, 0, 0, 0, 0, 0, 0,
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
        SUM(s.cohort_ref_amt)::text AS order_cohort_refunds_ex_vat,
        SUM(s.cohort_ref_cnt)::integer AS order_cohort_refunded_orders,
        SUM(s.lagos_cour)::text AS lagos_courier_expense,
        SUM(s.inter_cour)::text AS interstate_courier_expense
    FROM slices s
    GROUP BY s.dt
    ORDER BY s.dt ASC;
$$;

-- ------------------------------------------------------------------------------
-- 3. Nigerian State Breakdown (orders, sales, delivery recovery)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sales_by_state(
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
    cohort_refunds_ex_vat text,
    delivery_fee_charged_ex_vat text,
    delivery_fee_refunded_ex_vat text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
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
        COALESCE(rsa.refunds_merch, 0)::text AS cohort_refunds_ex_vat,
        COALESCE(osa.deliv_charged, 0)::text AS delivery_fee_charged_ex_vat,
        COALESCE(rsa.refunds_deliv, 0)::text AS delivery_fee_refunded_ex_vat
    FROM order_state_agg osa
    FULL OUTER JOIN refund_state_agg rsa ON rsa.shipping_state = osa.shipping_state
    ORDER BY COALESCE(osa.gross_merch, 0) DESC;
$$;

-- ------------------------------------------------------------------------------
-- 4. Paginated Orders & Refunds Drill-Down
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sales_orders_page(
    p_start_date date,
    p_end_date date,
    p_status text DEFAULT NULL,
    p_channel_slug text DEFAULT NULL,
    p_state text DEFAULT NULL,
    p_limit integer DEFAULT 25,
    p_offset integer DEFAULT 0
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
    refund_dispositions text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH filtered AS (
        SELECT
            o.id,
            o.order_number,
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
            o.delivery_fee_ex_vat,
            o.payment_gateway_fee,
            o.merchandise_vat_amount
        FROM public.orders o
        JOIN public.marketing_channels mc ON mc.id = o.marketing_channel_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND (p_status IS NULL OR o.status = p_status)
          AND (p_channel_slug IS NULL OR mc.slug = p_channel_slug)
          AND (p_state IS NULL OR o.shipping_state = p_state)
    ),
    counted AS (
        SELECT COUNT(*) AS total_count FROM filtered
    ),
    paged AS (
        SELECT *
        FROM filtered
        ORDER BY ordered_at DESC, id ASC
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
    ),
    refund_agg AS (
        SELECT
            r.order_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS refund_total,
            STRING_AGG(DISTINCT r.primary_disposition, ', ' ORDER BY r.primary_disposition) AS dispositions
        FROM public.refunds r
        JOIN paged pg ON pg.id = r.order_id
        GROUP BY r.order_id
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
        COALESCE(ra.refund_total, 0.00)::text AS refund_total_ex_vat,
        COALESCE(ra.dispositions, '') AS refund_dispositions
    FROM paged pg
    CROSS JOIN counted c
    LEFT JOIN item_agg ia ON ia.order_id = pg.id
    LEFT JOIN refund_agg ra ON ra.order_id = pg.id
    ORDER BY pg.ordered_at DESC, pg.id ASC;
$$;

-- ------------------------------------------------------------------------------
-- 5. Variant-Level Period Performance, Point-in-Time Inventory & Velocity
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_variant_period_metrics(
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
        COALESCE(ia.moving_avg_cost, 0.0000)::text AS moving_avg_cost_as_of_end,
        COALESCE(ia.inventory_value, 0.00)::text AS inventory_value_as_of_end,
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
-- 6. Chronological Inventory Movements for SKU Ledger Drawer
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_variant_movements(
    p_variant_id uuid,
    p_limit integer DEFAULT 100,
    p_offset integer DEFAULT 0
)
RETURNS TABLE(
    total_count bigint,
    movement_id bigint,
    movement_type text,
    qty_delta integer,
    qty_after integer,
    unit_cost_applied text,
    total_cost_delta text,
    inventory_value_after text,
    moving_avg_cost_after text,
    reference_type text,
    reference_id uuid,
    occurred_at timestamptz,
    occurred_date_wat date,
    notes text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH counted AS (
        SELECT COUNT(*) AS total_count
        FROM public.inventory_movements
        WHERE variant_id = p_variant_id
    )
    SELECT
        c.total_count,
        im.id AS movement_id,
        im.movement_type,
        im.qty_delta,
        im.qty_after,
        im.unit_cost_applied::text,
        im.total_cost_delta::text,
        im.inventory_value_after::text,
        im.moving_avg_cost_after::text,
        im.reference_type,
        im.reference_id,
        im.occurred_at,
        im.occurred_date_wat,
        im.notes
    FROM public.inventory_movements im
    CROSS JOIN counted c
    WHERE im.variant_id = p_variant_id
    ORDER BY im.occurred_date_wat DESC, im.id DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 200)
    OFFSET GREATEST(p_offset, 0);
$$;

-- ------------------------------------------------------------------------------
-- 7. Marketing Performance by Channel & Campaign (Single-Touch Attribution)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_marketing_period_metrics(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE(
    channel_id uuid,
    channel_slug text,
    channel_name text,
    is_paid_channel boolean,
    campaign_id uuid,
    campaign_code text,
    campaign_name text,
    campaign_objective text,
    campaign_status text,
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
AS $$
    WITH spend_agg AS (
        SELECT
            msd.channel_id,
            msd.campaign_id,
            SUM(msd.spend_amount)::numeric(14,2) AS spend_amount,
            SUM(msd.impressions)::bigint AS impressions,
            SUM(msd.clicks)::bigint AS clicks
        FROM public.marketing_spend_daily msd
        WHERE msd.spend_date BETWEEN p_start_date AND p_end_date
        GROUP BY msd.channel_id, msd.campaign_id
    ),
    order_cogs_by_order AS (
        SELECT oi.order_id, SUM(oi.line_cogs_total)::numeric(14,2) AS order_cogs
        FROM public.order_items oi
        GROUP BY oi.order_id
    ),
    order_agg AS (
        SELECT
            o.marketing_channel_id AS channel_id,
            o.campaign_id,
            COUNT(*)::integer AS attributed_orders,
            SUM(o.gross_merchandise_ex_vat)::numeric(14,2) AS gross_sales,
            SUM(o.discount_ex_vat)::numeric(14,2) AS discounts,
            SUM(o.net_merchandise_ex_vat)::numeric(14,2) AS net_before_ref,
            SUM(COALESCE(oc.order_cogs, 0))::numeric(14,2) AS gross_cogs,
            SUM(o.payment_gateway_fee)::numeric(14,2) AS gw_fees
        FROM public.orders o
        LEFT JOIN order_cogs_by_order oc ON oc.order_id = o.id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.marketing_channel_id, o.campaign_id
    ),
    refund_cogs_by_refund AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        GROUP BY ri.refund_id
    ),
    refund_agg AS (
        SELECT
            o.marketing_channel_id AS channel_id,
            o.campaign_id,
            SUM(r.merchandise_refund_ex_vat)::numeric(14,2) AS refunds_ex_vat,
            SUM(COALESCE(rc.cogs_rev, 0))::numeric(14,2) AS cogs_rev,
            SUM(r.payment_fee_reversed)::numeric(14,2) AS fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN refund_cogs_by_refund rc ON rc.refund_id = r.id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.marketing_channel_id, o.campaign_id
    ),
    keys AS (
        SELECT channel_id, campaign_id FROM spend_agg
        UNION
        SELECT channel_id, campaign_id FROM order_agg
        UNION
        SELECT channel_id, campaign_id FROM refund_agg
    )
    SELECT
        mc.id AS channel_id,
        mc.slug AS channel_slug,
        mc.name AS channel_name,
        mc.is_paid_channel,
        cmp.id AS campaign_id,
        cmp.campaign_code,
        cmp.name AS campaign_name,
        cmp.objective AS campaign_objective,
        cmp.status AS campaign_status,
        COALESCE(sa.spend_amount, 0.00)::text AS spend_amount,
        COALESCE(sa.impressions, 0)::bigint AS impressions,
        COALESCE(sa.clicks, 0)::bigint AS clicks,
        COALESCE(oa.attributed_orders, 0)::integer AS attributed_orders,
        COALESCE(oa.gross_sales, 0.00)::text AS attributed_gross_sales_ex_vat,
        COALESCE(oa.discounts, 0.00)::text AS attributed_discounts_ex_vat,
        COALESCE(oa.net_before_ref, 0.00)::text AS attributed_net_before_refunds_ex_vat,
        COALESCE(ra.refunds_ex_vat, 0.00)::text AS attributed_refunds_ex_vat,
        COALESCE(oa.gross_cogs, 0.00)::text AS attributed_gross_cogs,
        COALESCE(ra.cogs_rev, 0.00)::text AS attributed_cogs_reversed,
        (COALESCE(oa.gw_fees, 0.00) - COALESCE(ra.fee_rev, 0.00))::text AS attributed_payment_fees
    FROM keys k
    JOIN public.marketing_channels mc ON mc.id = k.channel_id
    LEFT JOIN public.marketing_campaigns cmp ON cmp.id = k.campaign_id
    LEFT JOIN spend_agg sa
      ON sa.channel_id = k.channel_id AND sa.campaign_id IS NOT DISTINCT FROM k.campaign_id
    LEFT JOIN order_agg oa
      ON oa.channel_id = k.channel_id AND oa.campaign_id IS NOT DISTINCT FROM k.campaign_id
    LEFT JOIN refund_agg ra
      ON ra.channel_id = k.channel_id AND ra.campaign_id IS NOT DISTINCT FROM k.campaign_id
    ORDER BY mc.is_paid_channel DESC, mc.slug ASC, cmp.start_date ASC NULLS FIRST;
$$;

-- Grant read-only execute access to anon & authenticated roles for reporting RPCs
DO $$
DECLARE
    fn_sig text;
    fn_sigs text[] := ARRAY[
        'public.get_inventory_valuation_as_of(date)',
        'public.get_daily_pnl_series(date, date)',
        'public.get_sales_composition_daily(date, date)',
        'public.get_sales_by_state(date, date)',
        'public.get_sales_orders_page(date, date, text, text, text, integer, integer)',
        'public.get_variant_period_metrics(date, date)',
        'public.get_variant_movements(uuid, integer, integer)',
        'public.get_marketing_period_metrics(date, date)'
    ];
BEGIN
    FOREACH fn_sig IN ARRAY fn_sigs LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', fn_sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn_sig);
        END IF;
    END LOOP;
END $$;
