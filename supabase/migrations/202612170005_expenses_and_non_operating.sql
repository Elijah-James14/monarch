-- ==============================================================================
-- MONARCH Intelligence — Migration 0005: Operating Expenses & Non-Operating Ledger
-- ==============================================================================

-- 1. expense_categories (structurally excludes marketing & payment_processing)
CREATE TABLE public.expense_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    pnl_group text NOT NULL CHECK (
        pnl_group IN (
            'fulfillment_courier',
            'payroll_operations',
            'rent_utilities',
            'software_platform',
            'inventory_writeoff'
        )
    )
);

-- 2. operating_expenses
CREATE TABLE public.operating_expenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_date date NOT NULL,
    expense_category_id uuid NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
    vendor_name text NOT NULL,
    description text NOT NULL,
    gross_amount_paid numeric(14,2) NOT NULL CHECK (gross_amount_paid >= 0),
    recoverable_input_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0),
    non_recoverable_vat_included numeric(14,2) NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0),
    amount_recognized numeric(14,2) NOT NULL CHECK (amount_recognized >= 0),
    has_valid_vat_invoice boolean NOT NULL DEFAULT false,
    vat_recovery_eligibility text NOT NULL CHECK (
        vat_recovery_eligibility IN (
            'recoverable_taxable_supply',
            'non_recoverable_pre_2026_service',
            'non_recoverable_no_tax_invoice',
            'vat_exempt_or_zero_rated'
        )
    ),
    reference_type text NULL CHECK (
        reference_type IS NULL OR reference_type IN (
            'order_fulfillment',
            'monthly_payroll',
            'monthly_rent_utilities',
            'monthly_software',
            'courier_batch',
            'warehouse_writeoff'
        )
    ),
    reference_id uuid NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_opex_vat_equation CHECK (
        amount_recognized + recoverable_input_vat = gross_amount_paid
        AND non_recoverable_vat_included <= amount_recognized
    ),
    CONSTRAINT chk_opex_invoice_recovery CHECK (
        has_valid_vat_invoice = true OR recoverable_input_vat = 0
    )
);

-- 3. non_operating_entries (Other Non-operating Income & Finance Costs)
CREATE TABLE public.non_operating_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date date NOT NULL,
    entry_type text NOT NULL CHECK (entry_type IN ('other_income', 'finance_cost')),
    category_name text NOT NULL,
    description text NOT NULL,
    amount numeric(14,2) NOT NULL CHECK (amount >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
