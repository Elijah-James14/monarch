-- ==============================================================================
-- MONARCH Intelligence — Migration 0013: Marketing Cohort & Lifecycle Support
-- ==============================================================================
-- Additive read-only RPC upgrade (zero table, schema, or seed changes):
-- 1. Exposes campaign_start_date and campaign_end_date from public.marketing_campaigns
--    so historical campaign lifecycle can be evaluated deterministically from schema
--    dates without projecting dataset-close status backward.
-- 2. Separates Period-Ledger refunds/reversals (refund_date_wat) from Order-Cohort
--    refunds/reversals (o.order_date_wat IN [p_start_date, p_end_date] with
--    r.refund_date_wat <= cutoff_date, defaulting to public.dataset_metadata.as_of_date)
--    across both get_marketing_period_metrics and get_marketing_daily_channel_metrics.
--
-- Security: Both functions remain STABLE SECURITY INVOKER with SET search_path = '',
-- schema-qualified references, PUBLIC execute revoked, and EXECUTE granted solely
-- to anon, authenticated, and service_role.

DROP FUNCTION IF EXISTS public.get_marketing_period_metrics(date, date);
DROP FUNCTION IF EXISTS public.get_marketing_period_metrics(date, date, date);

CREATE FUNCTION public.get_marketing_period_metrics(
    p_start_date date,
    p_end_date date,
    p_cutoff_date date DEFAULT NULL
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
    attributed_payment_fees text,
    campaign_start_date date,
    campaign_end_date date,
    cohort_refunds_ex_vat text,
    cohort_cogs_reversed text,
    cohort_payment_fees text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cutoff_bounds AS (
        SELECT COALESCE(
            p_cutoff_date,
            (SELECT dm.as_of_date FROM public.dataset_metadata dm WHERE dm.id = 1)
        ) AS cutoff_date
    ),
    spend_agg AS (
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
        SELECT
            oi.order_id,
            COALESCE(SUM(oi.line_cogs_total), 0)::numeric(14,2) AS order_cogs
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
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
    period_refund_cogs AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.refund_id
    ),
    period_refund_agg AS (
        SELECT
            o.marketing_channel_id AS channel_id,
            o.campaign_id,
            SUM(r.merchandise_refund_ex_vat)::numeric(14,2) AS refunds_ex_vat,
            SUM(COALESCE(prc.cogs_rev, 0))::numeric(14,2) AS cogs_rev,
            SUM(r.payment_fee_reversed)::numeric(14,2) AS fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN period_refund_cogs prc ON prc.refund_id = r.id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY o.marketing_channel_id, o.campaign_id
    ),
    cohort_refund_cogs AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        JOIN public.orders o ON o.id = r.order_id
        CROSS JOIN cutoff_bounds cb
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND r.refund_date_wat <= cb.cutoff_date
        GROUP BY ri.refund_id
    ),
    cohort_refund_agg AS (
        SELECT
            o.marketing_channel_id AS channel_id,
            o.campaign_id,
            SUM(r.merchandise_refund_ex_vat)::numeric(14,2) AS cohort_refunds_ex_vat,
            SUM(COALESCE(crc.cogs_rev, 0))::numeric(14,2) AS cohort_cogs_rev,
            SUM(r.payment_fee_reversed)::numeric(14,2) AS cohort_fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN cohort_refund_cogs crc ON crc.refund_id = r.id
        CROSS JOIN cutoff_bounds cb
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND r.refund_date_wat <= cb.cutoff_date
        GROUP BY o.marketing_channel_id, o.campaign_id
    ),
    keys AS (
        SELECT channel_id, campaign_id FROM spend_agg
        UNION
        SELECT channel_id, campaign_id FROM order_agg
        UNION
        SELECT channel_id, campaign_id FROM period_refund_agg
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
        COALESCE(pra.refunds_ex_vat, 0.00)::text AS attributed_refunds_ex_vat,
        COALESCE(oa.gross_cogs, 0.00)::text AS attributed_gross_cogs,
        COALESCE(pra.cogs_rev, 0.00)::text AS attributed_cogs_reversed,
        (COALESCE(oa.gw_fees, 0.00) - COALESCE(pra.fee_rev, 0.00))::text AS attributed_payment_fees,
        cmp.start_date AS campaign_start_date,
        cmp.end_date AS campaign_end_date,
        COALESCE(cra.cohort_refunds_ex_vat, 0.00)::text AS cohort_refunds_ex_vat,
        COALESCE(cra.cohort_cogs_rev, 0.00)::text AS cohort_cogs_reversed,
        (COALESCE(oa.gw_fees, 0.00) - COALESCE(cra.cohort_fee_rev, 0.00))::text AS cohort_payment_fees
    FROM keys k
    JOIN public.marketing_channels mc ON mc.id = k.channel_id
    LEFT JOIN public.marketing_campaigns cmp ON cmp.id = k.campaign_id
    LEFT JOIN spend_agg sa
      ON sa.channel_id = k.channel_id AND sa.campaign_id IS NOT DISTINCT FROM k.campaign_id
    LEFT JOIN order_agg oa
      ON oa.channel_id = k.channel_id AND oa.campaign_id IS NOT DISTINCT FROM k.campaign_id
    LEFT JOIN period_refund_agg pra
      ON pra.channel_id = k.channel_id AND pra.campaign_id IS NOT DISTINCT FROM k.campaign_id
    LEFT JOIN cohort_refund_agg cra
      ON cra.channel_id = k.channel_id AND cra.campaign_id IS NOT DISTINCT FROM k.campaign_id
    ORDER BY mc.is_paid_channel DESC, mc.slug ASC, cmp.start_date ASC NULLS FIRST;
$$;

DROP FUNCTION IF EXISTS public.get_marketing_daily_channel_metrics(date, date);
DROP FUNCTION IF EXISTS public.get_marketing_daily_channel_metrics(date, date, date);

CREATE FUNCTION public.get_marketing_daily_channel_metrics(
    p_start_date date,
    p_end_date date,
    p_cutoff_date date DEFAULT NULL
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
    attributed_payment_fees text,
    cohort_refunds_ex_vat text,
    cohort_cogs_reversed text,
    cohort_payment_fees text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cutoff_bounds AS (
        SELECT COALESCE(
            p_cutoff_date,
            (SELECT dm.as_of_date FROM public.dataset_metadata dm WHERE dm.id = 1)
        ) AS cutoff_date
    ),
    spend_daily AS (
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
    period_refund_cogs AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY ri.refund_id
    ),
    period_refund_daily AS (
        SELECT
            r.refund_date_wat AS dt,
            o.marketing_channel_id AS channel_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS refunds_ex_vat,
            COALESCE(SUM(COALESCE(prc.cogs_rev, 0)), 0)::numeric(14,2) AS cogs_rev,
            COALESCE(SUM(r.payment_fee_reversed), 0)::numeric(14,2) AS fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN period_refund_cogs prc ON prc.refund_id = r.id
        WHERE r.refund_date_wat BETWEEN p_start_date AND p_end_date
        GROUP BY r.refund_date_wat, o.marketing_channel_id
    ),
    cohort_refund_cogs AS (
        SELECT
            ri.refund_id,
            COALESCE(SUM(CASE WHEN ri.disposition = 'restocked' THEN ri.cogs_reversed_amount ELSE 0 END), 0)::numeric(14,2) AS cogs_rev
        FROM public.refund_items ri
        JOIN public.refunds r ON r.id = ri.refund_id
        JOIN public.orders o ON o.id = r.order_id
        CROSS JOIN cutoff_bounds cb
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND r.refund_date_wat <= cb.cutoff_date
        GROUP BY ri.refund_id
    ),
    cohort_refund_daily AS (
        SELECT
            o.order_date_wat AS dt,
            o.marketing_channel_id AS channel_id,
            COALESCE(SUM(r.merchandise_refund_ex_vat), 0)::numeric(14,2) AS cohort_refunds_ex_vat,
            COALESCE(SUM(COALESCE(crc.cogs_rev, 0)), 0)::numeric(14,2) AS cohort_cogs_rev,
            COALESCE(SUM(r.payment_fee_reversed), 0)::numeric(14,2) AS cohort_fee_rev
        FROM public.refunds r
        JOIN public.orders o ON o.id = r.order_id
        LEFT JOIN cohort_refund_cogs crc ON crc.refund_id = r.id
        CROSS JOIN cutoff_bounds cb
        WHERE o.order_date_wat BETWEEN p_start_date AND p_end_date
          AND r.refund_date_wat <= cb.cutoff_date
        GROUP BY o.order_date_wat, o.marketing_channel_id
    ),
    keys AS (
        SELECT dt, channel_id FROM spend_daily
        UNION
        SELECT dt, channel_id FROM order_daily
        UNION
        SELECT dt, channel_id FROM period_refund_daily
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
        COALESCE(prd.refunds_ex_vat, 0.00)::text AS attributed_refunds_ex_vat,
        COALESCE(od.gross_cogs, 0.00)::text AS attributed_gross_cogs,
        COALESCE(prd.cogs_rev, 0.00)::text AS attributed_cogs_reversed,
        (COALESCE(od.gw_fees, 0.00) - COALESCE(prd.fee_rev, 0.00))::text AS attributed_payment_fees,
        COALESCE(crd.cohort_refunds_ex_vat, 0.00)::text AS cohort_refunds_ex_vat,
        COALESCE(crd.cohort_cogs_rev, 0.00)::text AS cohort_cogs_reversed,
        (COALESCE(od.gw_fees, 0.00) - COALESCE(crd.cohort_fee_rev, 0.00))::text AS cohort_payment_fees
    FROM keys k
    JOIN public.marketing_channels mc ON mc.id = k.channel_id
    LEFT JOIN spend_daily sd ON sd.dt = k.dt AND sd.channel_id = k.channel_id
    LEFT JOIN order_daily od ON od.dt = k.dt AND od.channel_id = k.channel_id
    LEFT JOIN period_refund_daily prd ON prd.dt = k.dt AND prd.channel_id = k.channel_id
    LEFT JOIN cohort_refund_daily crd ON crd.dt = k.dt AND crd.channel_id = k.channel_id
    ORDER BY k.dt ASC, mc.slug ASC;
$$;

DO $$
DECLARE
    fn_sig text;
    migrated_fns text[] := ARRAY[
        'public.get_marketing_period_metrics(date, date, date)',
        'public.get_marketing_daily_channel_metrics(date, date, date)'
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
