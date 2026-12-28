-- ==============================================================================
-- MONARCH Intelligence — Migration 0002: Catalog & Capitalized Inventory Ledger
-- ==============================================================================

-- 1. product_categories (7 men's fashion categories)
CREATE TABLE public.product_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    return_alert_threshold numeric(5,4) NOT NULL DEFAULT 0.1200 CHECK (return_alert_threshold >= 0 AND return_alert_threshold <= 1),
    sort_order smallint NOT NULL
);

-- 2. products
CREATE TABLE public.products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id uuid NOT NULL REFERENCES public.product_categories(id) ON DELETE RESTRICT,
    sku_prefix text NOT NULL UNIQUE,
    name text NOT NULL,
    collection_name text NOT NULL,
    season_tag text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. product_variants (SKU-level inventory state & Moving Weighted Average Cost)
CREATE TABLE public.product_variants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    sku text NOT NULL UNIQUE,
    size text NOT NULL,
    color text NOT NULL,
    retail_price_vat_incl numeric(14,2) NOT NULL CHECK (retail_price_vat_incl > 0),
    current_moving_avg_cost numeric(14,4) NOT NULL CHECK (current_moving_avg_cost >= 0),
    current_inventory_value numeric(14,2) NOT NULL CHECK (current_inventory_value >= 0),
    on_hand_qty integer NOT NULL CHECK (on_hand_qty >= 0),
    reorder_point integer NOT NULL CHECK (reorder_point >= 0),
    is_active boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_variant_zero_stock_zero_val CHECK (
        (on_hand_qty = 0 AND current_inventory_value = 0.00) OR (on_hand_qty > 0)
    )
);

-- 4. inventory_receipts (capitalized supplier batches — NEVER expensed on receipt)
CREATE TABLE public.inventory_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number text NOT NULL UNIQUE,
    supplier_name text NOT NULL,
    supplier_vat_registered boolean NOT NULL DEFAULT true,
    received_at timestamptz NOT NULL,
    received_date_wat date NOT NULL,
    notes text NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. inventory_receipt_items (separates recoverable input VAT from capitalized cost)
CREATE TABLE public.inventory_receipt_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_id uuid NOT NULL REFERENCES public.inventory_receipts(id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
    quantity_received integer NOT NULL CHECK (quantity_received > 0),
    gross_cost_paid numeric(14,2) NOT NULL CHECK (gross_cost_paid >= 0),
    recoverable_input_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0),
    non_recoverable_vat_included numeric(14,2) NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0),
    net_capitalized_cost numeric(14,2) NOT NULL CHECK (net_capitalized_cost >= 0),
    unit_capitalized_cost numeric(14,4) NOT NULL CHECK (unit_capitalized_cost >= 0),
    has_valid_vat_invoice boolean NOT NULL DEFAULT true,
    CONSTRAINT chk_receipt_item_vat_equation CHECK (
        net_capitalized_cost + recoverable_input_vat = gross_cost_paid
        AND non_recoverable_vat_included <= net_capitalized_cost
    ),
    CONSTRAINT chk_receipt_item_invoice_recovery CHECK (
        has_valid_vat_invoice = true OR recoverable_input_vat = 0
    )
);

-- 6. inventory_movements (immutable source of truth for stock qty & asset valuation)
CREATE TABLE public.inventory_movements (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
    movement_type text NOT NULL CHECK (
        movement_type IN (
            'initial_stock',
            'purchase_receipt',
            'sale_deduction',
            'return_restock',
            'warehouse_writeoff',
            'stock_adjustment'
        )
    ),
    qty_delta integer NOT NULL CHECK (qty_delta <> 0),
    qty_after integer NOT NULL CHECK (qty_after >= 0),
    unit_cost_applied numeric(14,4) NOT NULL CHECK (unit_cost_applied >= 0),
    total_cost_delta numeric(14,2) NOT NULL,
    inventory_value_after numeric(14,2) NOT NULL CHECK (inventory_value_after >= 0),
    moving_avg_cost_after numeric(14,4) NOT NULL CHECK (moving_avg_cost_after >= 0),
    reference_type text NOT NULL CHECK (
        reference_type IN ('receipt_item', 'order_item', 'refund_item', 'warehouse_writeoff', 'seed_init')
    ),
    reference_id uuid NULL,
    occurred_at timestamptz NOT NULL,
    occurred_date_wat date NOT NULL,
    notes text NULL,
    CONSTRAINT chk_movement_zero_stock_zero_val CHECK (
        (qty_after = 0 AND inventory_value_after = 0.00) OR (qty_after > 0)
    )
);
