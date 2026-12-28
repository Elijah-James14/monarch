-- ==============================================================================
-- MONARCH Intelligence — Migration 0007: Indexes, Functions, Triggers & RLS
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Referential & Attribution Consistency Trigger
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_validate_order_campaign_channel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_campaign_channel_id uuid;
BEGIN
    IF NEW.campaign_id IS NOT NULL THEN
        SELECT mc.channel_id INTO v_campaign_channel_id
          FROM public.marketing_campaigns mc
         WHERE mc.id = NEW.campaign_id;

        IF v_campaign_channel_id IS NULL THEN
            RAISE EXCEPTION 'Invalid campaign_id % on order', NEW.campaign_id;
        END IF;

        IF v_campaign_channel_id <> NEW.marketing_channel_id THEN
            RAISE EXCEPTION 'Order campaign_id (%) belongs to channel (%) rather than order marketing_channel_id (%)',
                NEW.campaign_id, v_campaign_channel_id, NEW.marketing_channel_id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_order_campaign_channel
    BEFORE INSERT OR UPDATE ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_validate_order_campaign_channel();

-- ------------------------------------------------------------------------------
-- 2. Indexes (aligned with DATABASE-SCHEMA.md Section 4)
-- ------------------------------------------------------------------------------
CREATE INDEX idx_orders_order_date_wat ON public.orders (order_date_wat);
CREATE INDEX idx_orders_channel_date ON public.orders (marketing_channel_id, order_date_wat);
CREATE INDEX idx_orders_campaign_date ON public.orders (campaign_id, order_date_wat) WHERE campaign_id IS NOT NULL;
CREATE INDEX idx_orders_customer_date ON public.orders (customer_id, order_date_wat);

CREATE INDEX idx_order_items_order_id ON public.order_items (order_id);
CREATE INDEX idx_order_items_variant_id ON public.order_items (variant_id);

CREATE INDEX idx_refunds_refund_date_wat ON public.refunds (refund_date_wat);
CREATE INDEX idx_refunds_order_id ON public.refunds (order_id);

CREATE INDEX idx_refund_items_refund_id ON public.refund_items (refund_id);
CREATE INDEX idx_refund_items_order_item_id ON public.refund_items (order_item_id);
CREATE INDEX idx_refund_items_variant_id ON public.refund_items (variant_id);

CREATE INDEX idx_inventory_movements_variant_date_id
    ON public.inventory_movements (variant_id, occurred_date_wat DESC, id DESC);
CREATE INDEX idx_inventory_movements_variant_occurred
    ON public.inventory_movements (variant_id, occurred_at DESC);
CREATE INDEX idx_inventory_movements_occurred_date
    ON public.inventory_movements (occurred_date_wat);

CREATE INDEX idx_inventory_receipt_items_receipt_id ON public.inventory_receipt_items (receipt_id);
CREATE INDEX idx_inventory_receipt_items_variant_id ON public.inventory_receipt_items (variant_id);

CREATE UNIQUE INDEX uq_marketing_spend_daily_key
    ON public.marketing_spend_daily (
        channel_id,
        COALESCE(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid),
        spend_date
    );
CREATE INDEX idx_marketing_spend_date_channel ON public.marketing_spend_daily (spend_date, channel_id);

CREATE INDEX idx_operating_expenses_date_cat ON public.operating_expenses (expense_date, expense_category_id);
CREATE INDEX idx_non_operating_entries_date_type ON public.non_operating_entries (entry_date, entry_type);

CREATE INDEX idx_ai_messages_session_created ON public.ai_messages (session_id, created_at);
CREATE INDEX idx_ai_tool_calls_message_seq ON public.ai_tool_calls (message_id, sequence_no);

-- ------------------------------------------------------------------------------
-- 3. Database Functions
-- ------------------------------------------------------------------------------

-- Atomic PostgreSQL sliding-window rate limiter (server-only via service_role)
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
    p_scope_type text,
    p_identifier_hash text,
    p_window_start timestamptz,
    p_max_requests integer
)
RETURNS TABLE(allowed boolean, current_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count integer;
BEGIN
    IF p_scope_type NOT IN ('ip', 'session') THEN
        RAISE EXCEPTION 'Invalid scope_type: %', p_scope_type;
    END IF;

    IF p_max_requests <= 0 THEN
        RETURN QUERY SELECT false, 0;
        RETURN;
    END IF;

    -- Ensure row exists atomically with count 0, then lock & increment if under cap
    INSERT INTO public.rate_limit_windows (scope_type, identifier_hash, window_start, request_count, updated_at)
    VALUES (p_scope_type, p_identifier_hash, p_window_start, 0, now())
    ON CONFLICT (scope_type, identifier_hash, window_start) DO NOTHING;

    SELECT rl.request_count
      INTO v_count
      FROM public.rate_limit_windows rl
     WHERE rl.scope_type = p_scope_type
       AND rl.identifier_hash = p_identifier_hash
       AND rl.window_start = p_window_start
       FOR UPDATE;

    IF v_count >= p_max_requests THEN
        RETURN QUERY SELECT false, v_count;
        RETURN;
    END IF;

    UPDATE public.rate_limit_windows rl
       SET request_count = rl.request_count + 1,
           updated_at = now()
     WHERE rl.scope_type = p_scope_type
       AND rl.identifier_hash = p_identifier_hash
       AND rl.window_start = p_window_start
     RETURNING rl.request_count INTO v_count;

    RETURN QUERY SELECT true, v_count;
END;
$$;

-- Historical point-in-time inventory valuation as of p_as_of_date
CREATE OR REPLACE FUNCTION public.get_inventory_valuation_as_of(p_as_of_date date)
RETURNS TABLE(
    variant_id uuid,
    on_hand_qty integer,
    moving_avg_cost numeric(14,4),
    inventory_value numeric(14,2)
)
LANGUAGE sql
STABLE
AS $$
    SELECT DISTINCT ON (im.variant_id)
        im.variant_id,
        im.qty_after AS on_hand_qty,
        im.moving_avg_cost_after AS moving_avg_cost,
        im.inventory_value_after AS inventory_value
    FROM public.inventory_movements im
    WHERE im.occurred_date_wat <= p_as_of_date
    ORDER BY im.variant_id, im.occurred_date_wat DESC, im.id DESC;
$$;

-- SQL-level reconciliation suite implementing DATABASE-SCHEMA.md Section 6
CREATE OR REPLACE FUNCTION public.reconcile_monarch_ledger()
RETURNS TABLE(check_name text, passed boolean, discrepancy_count bigint, details text)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_cnt bigint;
BEGIN
    -- 1. Inventory Quantity Parity
    SELECT COUNT(*) INTO v_cnt
    FROM public.product_variants pv
    LEFT JOIN (
        SELECT variant_id, COALESCE(SUM(qty_delta), 0) AS ledger_qty
        FROM public.inventory_movements
        GROUP BY variant_id
    ) m ON m.variant_id = pv.id
    WHERE pv.on_hand_qty <> COALESCE(m.ledger_qty, 0)
       OR pv.on_hand_qty < 0;
    RETURN QUERY SELECT 'inventory_quantity_parity', (v_cnt = 0), v_cnt,
        'Verifies SUM(inventory_movements.qty_delta) = product_variants.on_hand_qty >= 0';

    -- 2. Inventory Valuation Parity
    SELECT COUNT(*) INTO v_cnt
    FROM public.product_variants pv
    LEFT JOIN (
        SELECT variant_id, COALESCE(SUM(total_cost_delta), 0.00) AS ledger_val
        FROM public.inventory_movements
        GROUP BY variant_id
    ) m ON m.variant_id = pv.id
    WHERE pv.current_inventory_value <> COALESCE(m.ledger_val, 0.00)
       OR (pv.on_hand_qty = 0 AND pv.current_inventory_value <> 0.00);
    RETURN QUERY SELECT 'inventory_valuation_parity', (v_cnt = 0), v_cnt,
        'Verifies SUM(inventory_movements.total_cost_delta) = product_variants.current_inventory_value and 0 qty => 0.00';

    -- 3. Order Header vs Line-Item Parity
    SELECT COUNT(*) INTO v_cnt
    FROM public.orders o
    LEFT JOIN (
        SELECT
            order_id,
            COALESCE(SUM(line_gross_ex_vat), 0.00) AS sum_gross,
            COALESCE(SUM(line_discount_ex_vat), 0.00) AS sum_discount,
            COALESCE(SUM(line_net_ex_vat), 0.00) AS sum_net,
            COALESCE(SUM(line_vat_amount), 0.00) AS sum_vat
        FROM public.order_items
        GROUP BY order_id
    ) oi ON oi.order_id = o.id
    WHERE o.gross_merchandise_ex_vat <> COALESCE(oi.sum_gross, 0.00)
       OR o.discount_ex_vat <> COALESCE(oi.sum_discount, 0.00)
       OR o.net_merchandise_ex_vat <> COALESCE(oi.sum_net, 0.00)
       OR o.merchandise_vat_amount <> COALESCE(oi.sum_vat, 0.00);
    RETURN QUERY SELECT 'order_header_item_parity', (v_cnt = 0), v_cnt,
        'Verifies orders header totals equal SUM(order_items) ex-VAT, discount, net, and VAT';

    -- 4. Refund Header vs Refund-Item Parity
    SELECT COUNT(*) INTO v_cnt
    FROM public.refunds r
    LEFT JOIN (
        SELECT
            refund_id,
            COALESCE(SUM(line_refund_ex_vat), 0.00) AS sum_refund,
            COALESCE(SUM(line_vat_reversed), 0.00) AS sum_vat
        FROM public.refund_items
        GROUP BY refund_id
    ) ri ON ri.refund_id = r.id
    WHERE r.merchandise_refund_ex_vat <> COALESCE(ri.sum_refund, 0.00)
       OR r.merchandise_vat_reversed <> COALESCE(ri.sum_vat, 0.00);
    RETURN QUERY SELECT 'refund_header_item_parity', (v_cnt = 0), v_cnt,
        'Verifies refunds header merchandise_refund_ex_vat & VAT match SUM(refund_items)';

    -- 5. Input VAT Recovery Rules Parity (Pre-2026 services non-recoverable & invoice validation)
    SELECT (
        (SELECT COUNT(*)
         FROM public.operating_expenses oe
         JOIN public.tax_profiles tp
           ON oe.expense_date >= tp.effective_from
          AND (tp.effective_to IS NULL OR oe.expense_date <= tp.effective_to)
         WHERE tp.is_active = true
           AND tp.input_vat_recoverable_services = false
           AND oe.recoverable_input_vat > 0)
        +
        (SELECT COUNT(*)
         FROM public.marketing_spend_daily msd
         JOIN public.tax_profiles tp
           ON msd.spend_date >= tp.effective_from
          AND (tp.effective_to IS NULL OR msd.spend_date <= tp.effective_to)
         WHERE tp.is_active = true
           AND tp.input_vat_recoverable_services = false
           AND msd.recoverable_input_vat > 0)
    ) INTO v_cnt;
    RETURN QUERY SELECT 'input_vat_regime_eligibility', (v_cnt = 0), v_cnt,
        'Verifies zero recoverable input VAT on pre-2026 operating expenses & marketing services';

    -- 6. No Over-Refunding or Damaged-Return Double-Counting
    SELECT (
        (SELECT COUNT(*)
         FROM public.order_items oi
         JOIN (
             SELECT order_item_id,
                    SUM(quantity_refunded) AS qty_ref,
                    SUM(line_refund_ex_vat) AS amt_ref
             FROM public.refund_items
             GROUP BY order_item_id
         ) ri ON ri.order_item_id = oi.id
         WHERE ri.qty_ref > oi.quantity OR ri.amt_ref > oi.line_net_ex_vat)
        +
        (SELECT COUNT(*)
         FROM public.refund_items ri
         JOIN public.inventory_movements im
           ON im.reference_type = 'refund_item' AND im.reference_id = ri.id
         WHERE ri.disposition = 'damaged_non_restock')
        +
        (SELECT COUNT(*)
         FROM public.refund_items ri
         JOIN public.operating_expenses oe
           ON oe.reference_id = ri.id
         WHERE ri.disposition = 'damaged_non_restock')
    ) INTO v_cnt;
    RETURN QUERY SELECT 'no_over_refunding_or_damaged_double_count', (v_cnt = 0), v_cnt,
        'Verifies zero over-refunding and zero duplicate movements/writeoffs for damaged returns';

    -- 7. Single-Touch Attribution Parity
    SELECT COUNT(*) INTO v_cnt
    FROM public.orders o
    LEFT JOIN public.marketing_campaigns mc ON mc.id = o.campaign_id
    WHERE o.marketing_channel_id IS NULL
       OR (o.campaign_id IS NOT NULL AND mc.channel_id <> o.marketing_channel_id);
    RETURN QUERY SELECT 'single_touch_attribution_parity', (v_cnt = 0), v_cnt,
        'Verifies every order has 1 valid channel and optional matching campaign';

    -- 8. Expense Non-Duplication & Warehouse Write-Off Parity
    SELECT (
        (SELECT COUNT(*)
         FROM public.operating_expenses oe
         JOIN public.expense_categories ec ON ec.id = oe.expense_category_id
         WHERE ec.pnl_group = 'inventory_writeoff'
           AND NOT EXISTS (
               SELECT 1
               FROM public.inventory_movements im
               WHERE im.movement_type = 'warehouse_writeoff'
                 AND im.reference_type = 'warehouse_writeoff'
                 AND im.reference_id = oe.id
                 AND ABS(im.total_cost_delta) = oe.amount_recognized
           ))
        +
        (SELECT COUNT(*)
         FROM public.inventory_movements im
         WHERE im.movement_type = 'warehouse_writeoff'
           AND NOT EXISTS (
               SELECT 1
               FROM public.operating_expenses oe
               JOIN public.expense_categories ec ON ec.id = oe.expense_category_id
               WHERE ec.pnl_group = 'inventory_writeoff'
                 AND oe.id = im.reference_id
           ))
    ) INTO v_cnt;
    RETURN QUERY SELECT 'warehouse_writeoff_parity', (v_cnt = 0), v_cnt,
        'Verifies warehouse_writeoff movements match operating_expenses (inventory_writeoff) 1:1';

    -- 9. Customer First-Order Parity
    SELECT ABS(
        (SELECT COUNT(*) FROM public.orders WHERE is_first_customer_order = true)
        -
        (SELECT COUNT(DISTINCT customer_id) FROM public.orders)
    ) INTO v_cnt;
    RETURN QUERY SELECT 'customer_first_order_parity', (v_cnt = 0), v_cnt,
        'Verifies each ordering customer has exactly one is_first_customer_order = true order';

    -- 10. Effective-Dated Tax Profile Coverage
    SELECT COUNT(*) INTO v_cnt
    FROM public.dataset_metadata dm
    WHERE NOT EXISTS (
        SELECT 1 FROM public.tax_profiles tp
        WHERE tp.is_active = true
          AND dm.earliest_date >= tp.effective_from
          AND (tp.effective_to IS NULL OR dm.earliest_date <= tp.effective_to)
    )
    OR NOT EXISTS (
        SELECT 1 FROM public.tax_profiles tp
        WHERE tp.is_active = true
          AND dm.as_of_date >= tp.effective_from
          AND (tp.effective_to IS NULL OR dm.as_of_date <= tp.effective_to)
    );
    RETURN QUERY SELECT 'tax_profile_coverage', (v_cnt = 0), v_cnt,
        'Verifies active tax_profiles cover earliest_date and as_of_date';
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Row Level Security (RLS) Policies & Role Permissions
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    tbl text;
    public_tables text[] := ARRAY[
        'dataset_metadata',
        'tax_profiles',
        'product_categories',
        'products',
        'product_variants',
        'inventory_receipts',
        'inventory_receipt_items',
        'inventory_movements',
        'marketing_channels',
        'marketing_campaigns',
        'marketing_spend_daily',
        'customers',
        'orders',
        'order_items',
        'refunds',
        'refund_items',
        'expense_categories',
        'operating_expenses',
        'non_operating_entries'
    ];
    private_tables text[] := ARRAY[
        'ai_sessions',
        'ai_messages',
        'ai_tool_calls',
        'rate_limit_windows'
    ];
BEGIN
    FOREACH tbl IN ARRAY public_tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
            EXECUTE format('GRANT SELECT ON public.%I TO anon', tbl);
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'allow_anon_read_' || tbl, tbl);
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon USING (true)', 'allow_anon_read_' || tbl, tbl);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', tbl);
            EXECUTE format('GRANT SELECT ON public.%I TO authenticated', tbl);
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'allow_auth_read_' || tbl, tbl);
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', 'allow_auth_read_' || tbl, tbl);
        END IF;
    END LOOP;

    -- Private AI & rate-limit tables: zero public/anon/authenticated policies
    FOREACH tbl IN ARRAY private_tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', tbl);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', tbl);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT ALL ON public.%I TO service_role', tbl);
        END IF;
    END LOOP;

    -- Restrict sliding-window rate-limit RPC exclusively to service_role
    REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(text, text, timestamptz, integer) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(text, text, timestamptz, integer) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(text, text, timestamptz, integer) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(text, text, timestamptz, integer) TO service_role;
    END IF;
END $$;
