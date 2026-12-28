-- ==============================================================================
-- MONARCH Intelligence — Migration 0004: Orders, Order Items & Refunds
-- ==============================================================================

-- 1. orders (single-touch attribution; merchandise separated from delivery & VAT)
CREATE TABLE public.orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number text NOT NULL UNIQUE,
    customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
    marketing_channel_id uuid NOT NULL REFERENCES public.marketing_channels(id) ON DELETE RESTRICT,
    campaign_id uuid NULL REFERENCES public.marketing_campaigns(id) ON DELETE RESTRICT,
    ordered_at timestamptz NOT NULL,
    order_date_wat date NOT NULL,
    status text NOT NULL CHECK (status IN ('fulfilled', 'delivered', 'partially_refunded', 'refunded')),
    currency_code char(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
    gross_merchandise_vat_incl numeric(14,2) NOT NULL CHECK (gross_merchandise_vat_incl > 0),
    discount_vat_incl numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_vat_incl >= 0),
    gross_merchandise_ex_vat numeric(14,2) NOT NULL CHECK (gross_merchandise_ex_vat > 0),
    discount_ex_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_ex_vat >= 0),
    net_merchandise_ex_vat numeric(14,2) NOT NULL CHECK (net_merchandise_ex_vat >= 0),
    merchandise_vat_amount numeric(14,2) NOT NULL CHECK (merchandise_vat_amount >= 0),
    delivery_fee_charged numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee_charged >= 0),
    delivery_fee_ex_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee_ex_vat >= 0),
    delivery_vat_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_vat_amount >= 0),
    payment_gateway_fee numeric(14,2) NOT NULL CHECK (payment_gateway_fee >= 0),
    shipping_state text NOT NULL,
    is_first_customer_order boolean NOT NULL,
    CONSTRAINT chk_order_discount_le_gross CHECK (
        discount_vat_incl <= gross_merchandise_vat_incl
        AND discount_ex_vat <= gross_merchandise_ex_vat
    ),
    CONSTRAINT chk_order_net_equation CHECK (
        net_merchandise_ex_vat = gross_merchandise_ex_vat - discount_ex_vat
        AND net_merchandise_ex_vat + merchandise_vat_amount = gross_merchandise_vat_incl - discount_vat_incl
    ),
    CONSTRAINT chk_order_delivery_vat CHECK (
        delivery_fee_ex_vat + delivery_vat_amount = delivery_fee_charged
    )
);

-- 2. order_items (snapshots historical Moving Weighted Average unit cost at sale)
CREATE TABLE public.order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_retail_vat_incl numeric(14,2) NOT NULL CHECK (unit_retail_vat_incl > 0),
    line_gross_ex_vat numeric(14,2) NOT NULL CHECK (line_gross_ex_vat > 0),
    line_discount_ex_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (line_discount_ex_vat >= 0),
    line_net_ex_vat numeric(14,2) NOT NULL CHECK (line_net_ex_vat >= 0),
    line_vat_amount numeric(14,2) NOT NULL CHECK (line_vat_amount >= 0),
    unit_cost_snapshot numeric(14,4) NOT NULL CHECK (unit_cost_snapshot >= 0),
    line_cogs_total numeric(14,2) NOT NULL CHECK (line_cogs_total >= 0),
    CONSTRAINT chk_order_item_net_equation CHECK (
        line_discount_ex_vat <= line_gross_ex_vat
        AND line_net_ex_vat = line_gross_ex_vat - line_discount_ex_vat
    )
);

-- 3. refunds (recognized on refund_date_wat for financial reporting; linked to order_id)
CREATE TABLE public.refunds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_number text NOT NULL UNIQUE,
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
    refunded_at timestamptz NOT NULL,
    refund_date_wat date NOT NULL,
    refund_scope text NOT NULL CHECK (refund_scope IN ('full', 'partial')),
    primary_disposition text NOT NULL CHECK (
        primary_disposition IN ('restocked', 'damaged_non_restock', 'goodwill_partial', 'mixed')
    ),
    merchandise_refund_ex_vat numeric(14,2) NOT NULL CHECK (merchandise_refund_ex_vat >= 0),
    merchandise_vat_reversed numeric(14,2) NOT NULL CHECK (merchandise_vat_reversed >= 0),
    delivery_fee_refund_vat_incl numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee_refund_vat_incl >= 0),
    delivery_fee_refund_ex_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee_refund_ex_vat >= 0),
    delivery_vat_reversed numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_vat_reversed >= 0),
    payment_fee_reversed numeric(14,2) NOT NULL DEFAULT 0 CHECK (payment_fee_reversed >= 0),
    reason_code text NOT NULL CHECK (
        reason_code IN ('size_fit', 'style_preference', 'defective_damaged', 'delivery_delay', 'goodwill_adjustment')
    ),
    notes text NULL,
    CONSTRAINT chk_refund_delivery_vat CHECK (
        delivery_fee_refund_ex_vat + delivery_vat_reversed = delivery_fee_refund_vat_incl
    )
);

-- 4. refund_items (enforces exact disposition semantics and prevents COGS double-counting)
CREATE TABLE public.refund_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_id uuid NOT NULL REFERENCES public.refunds(id) ON DELETE CASCADE,
    order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE RESTRICT,
    variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
    disposition text NOT NULL CHECK (disposition IN ('restocked', 'damaged_non_restock', 'goodwill_partial')),
    quantity_refunded integer NOT NULL CHECK (quantity_refunded >= 0),
    line_refund_ex_vat numeric(14,2) NOT NULL CHECK (line_refund_ex_vat >= 0),
    line_vat_reversed numeric(14,2) NOT NULL CHECK (line_vat_reversed >= 0),
    unit_cost_snapshot numeric(14,4) NOT NULL CHECK (unit_cost_snapshot >= 0),
    cogs_reversed_amount numeric(14,2) NOT NULL CHECK (cogs_reversed_amount >= 0),
    damaged_cost_memo numeric(14,2) NOT NULL DEFAULT 0 CHECK (damaged_cost_memo >= 0),
    CONSTRAINT chk_refund_disposition_rules CHECK (
        (disposition = 'goodwill_partial' AND quantity_refunded = 0 AND cogs_reversed_amount = 0 AND damaged_cost_memo = 0)
        OR (disposition = 'restocked' AND quantity_refunded > 0 AND cogs_reversed_amount >= 0 AND damaged_cost_memo = 0)
        OR (disposition = 'damaged_non_restock' AND quantity_refunded > 0 AND cogs_reversed_amount = 0)
    )
);

-- Guardrail triggers: prevent refund before order date, mismatched order/variant, or over-refunding
CREATE OR REPLACE FUNCTION public.fn_validate_refund_dates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_date date;
    v_delivery_charged numeric(14,2);
    v_payment_fee numeric(14,2);
BEGIN
    SELECT o.order_date_wat, o.delivery_fee_charged, o.payment_gateway_fee
      INTO v_order_date, v_delivery_charged, v_payment_fee
      FROM public.orders o
     WHERE o.id = NEW.order_id;

    IF NEW.refund_date_wat < v_order_date THEN
        RAISE EXCEPTION 'Refund date (%) cannot precede order date (%) for order %',
            NEW.refund_date_wat, v_order_date, NEW.order_id;
    END IF;

    IF (
        SELECT COALESCE(SUM(r.delivery_fee_refund_vat_incl), 0)
          FROM public.refunds r
         WHERE r.order_id = NEW.order_id AND r.id <> NEW.id
    ) + NEW.delivery_fee_refund_vat_incl > v_delivery_charged THEN
        RAISE EXCEPTION 'Cumulative delivery fee refund exceeds delivery_fee_charged for order %', NEW.order_id;
    END IF;

    IF (
        SELECT COALESCE(SUM(r.payment_fee_reversed), 0)
          FROM public.refunds r
         WHERE r.order_id = NEW.order_id AND r.id <> NEW.id
    ) + NEW.payment_fee_reversed > v_payment_fee THEN
        RAISE EXCEPTION 'Cumulative payment fee reversal exceeds payment_gateway_fee for order %', NEW.order_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_refund_dates
    BEFORE INSERT OR UPDATE ON public.refunds
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_validate_refund_dates();

CREATE OR REPLACE FUNCTION public.fn_validate_refund_item_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_refund_order_id uuid;
    v_item_order_id uuid;
    v_item_variant_id uuid;
    v_item_qty integer;
    v_item_net numeric(14,2);
    v_item_vat numeric(14,2);
    v_item_cost numeric(14,4);
    v_cum_qty integer;
    v_cum_refund numeric(14,2);
    v_cum_vat numeric(14,2);
BEGIN
    SELECT r.order_id INTO v_refund_order_id FROM public.refunds r WHERE r.id = NEW.refund_id;
    SELECT oi.order_id, oi.variant_id, oi.quantity, oi.line_net_ex_vat, oi.line_vat_amount, oi.unit_cost_snapshot
      INTO v_item_order_id, v_item_variant_id, v_item_qty, v_item_net, v_item_vat, v_item_cost
      FROM public.order_items oi
     WHERE oi.id = NEW.order_item_id;

    IF v_refund_order_id <> v_item_order_id THEN
        RAISE EXCEPTION 'refund_item order_item_id (%) does not belong to refund order (%)',
            NEW.order_item_id, v_refund_order_id;
    END IF;

    IF NEW.variant_id <> v_item_variant_id THEN
        RAISE EXCEPTION 'refund_item variant_id (%) mismatches order_item variant_id (%)',
            NEW.variant_id, v_item_variant_id;
    END IF;

    IF NEW.unit_cost_snapshot <> v_item_cost THEN
        RAISE EXCEPTION 'refund_item must preserve original unit_cost_snapshot (%) rather than (%)',
            v_item_cost, NEW.unit_cost_snapshot;
    END IF;

    SELECT COALESCE(SUM(ri.quantity_refunded), 0),
           COALESCE(SUM(ri.line_refund_ex_vat), 0),
           COALESCE(SUM(ri.line_vat_reversed), 0)
      INTO v_cum_qty, v_cum_refund, v_cum_vat
      FROM public.refund_items ri
     WHERE ri.order_item_id = NEW.order_item_id
       AND ri.id <> NEW.id;

    IF v_cum_qty + NEW.quantity_refunded > v_item_qty THEN
        RAISE EXCEPTION 'Over-refund quantity detected on order_item %', NEW.order_item_id;
    END IF;

    IF v_cum_refund + NEW.line_refund_ex_vat > v_item_net
       OR v_cum_vat + NEW.line_vat_reversed > v_item_vat THEN
        RAISE EXCEPTION 'Over-refund amount/VAT detected on order_item %', NEW.order_item_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_refund_item_integrity
    BEFORE INSERT OR UPDATE ON public.refund_items
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_validate_refund_item_integrity();
