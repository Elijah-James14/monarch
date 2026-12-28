-- ==============================================================================
-- MONARCH Intelligence — Migration 0003: Marketing & Anonymized Customers
-- ==============================================================================

-- 1. marketing_channels (includes Organic/Direct at 0 spend)
CREATE TABLE public.marketing_channels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    is_paid_channel boolean NOT NULL,
    attribution_model text NOT NULL DEFAULT 'last_click_single_touch'
);

-- 2. marketing_campaigns
CREATE TABLE public.marketing_campaigns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id uuid NOT NULL REFERENCES public.marketing_channels(id) ON DELETE RESTRICT,
    campaign_code text NOT NULL UNIQUE,
    name text NOT NULL,
    objective text NOT NULL,
    start_date date NOT NULL,
    end_date date NULL,
    status text NOT NULL CHECK (status IN ('active', 'completed', 'paused')),
    CONSTRAINT chk_campaign_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

-- 3. marketing_spend_daily (canonical source for OpEx: Marketing and Advertising)
CREATE TABLE public.marketing_spend_daily (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id uuid NOT NULL REFERENCES public.marketing_channels(id) ON DELETE RESTRICT,
    campaign_id uuid NULL REFERENCES public.marketing_campaigns(id) ON DELETE RESTRICT,
    spend_date date NOT NULL,
    gross_amount_paid numeric(14,2) NOT NULL CHECK (gross_amount_paid >= 0),
    recoverable_input_vat numeric(14,2) NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0),
    non_recoverable_vat_included numeric(14,2) NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0),
    spend_amount numeric(14,2) NOT NULL CHECK (spend_amount >= 0),
    has_valid_vat_invoice boolean NOT NULL DEFAULT false,
    vat_recovery_eligibility text NOT NULL CHECK (
        vat_recovery_eligibility IN (
            'recoverable_taxable_supply',
            'non_recoverable_pre_2026_service',
            'non_recoverable_no_tax_invoice',
            'vat_exempt_or_zero_rated'
        )
    ),
    impressions integer NOT NULL DEFAULT 0 CHECK (impressions >= 0),
    clicks integer NOT NULL DEFAULT 0 CHECK (clicks >= 0),
    notes text NULL,
    CONSTRAINT chk_spend_vat_equation CHECK (
        spend_amount + recoverable_input_vat = gross_amount_paid
        AND non_recoverable_vat_included <= spend_amount
    ),
    CONSTRAINT chk_spend_invoice_recovery CHECK (
        has_valid_vat_invoice = true OR recoverable_input_vat = 0
    ),
    CONSTRAINT chk_spend_clicks_le_impressions CHECK (clicks <= impressions)
);

-- 4. customers (anonymized synthetic codes only — zero unnecessary PII)
CREATE TABLE public.customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_code text NOT NULL UNIQUE,
    city text NOT NULL,
    state text NOT NULL,
    first_order_date_wat date NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
