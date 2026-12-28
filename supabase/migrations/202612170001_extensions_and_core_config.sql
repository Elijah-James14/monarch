-- ==============================================================================
-- MONARCH Intelligence — Migration 0001: Extensions, Dataset Metadata & Tax Profiles
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. dataset_metadata (singleton anchor configuration)
-- ------------------------------------------------------------------------------
CREATE TABLE public.dataset_metadata (
    id smallint PRIMARY KEY CHECK (id = 1),
    business_name text NOT NULL,
    currency_code char(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
    timezone text NOT NULL DEFAULT 'Africa/Lagos',
    earliest_date date NOT NULL,
    as_of_date date NOT NULL,
    assumed_fixed_assets_value numeric(14,2) NOT NULL CHECK (assumed_fixed_assets_value >= 0),
    seed_version text NOT NULL,
    seeded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_dataset_dates CHECK (as_of_date >= earliest_date)
);

-- ------------------------------------------------------------------------------
-- 2. tax_profiles (effective-dated Nigerian tax & VAT recovery rules)
-- ------------------------------------------------------------------------------
CREATE TABLE public.tax_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    regime_code text NOT NULL UNIQUE,
    profile_name text NOT NULL,
    jurisdiction text NOT NULL DEFAULT 'Nigeria',
    effective_from date NOT NULL,
    effective_to date NULL,
    vat_rate numeric(6,4) NOT NULL CHECK (vat_rate >= 0 AND vat_rate < 1),
    vat_inclusive_pricing boolean NOT NULL DEFAULT true,
    input_vat_recoverable_goods boolean NOT NULL DEFAULT true,
    input_vat_recoverable_services boolean NOT NULL,
    small_company_turnover_threshold numeric(14,2) NOT NULL CHECK (small_company_turnover_threshold >= 0),
    small_company_fixed_assets_threshold numeric(14,2) NULL CHECK (small_company_fixed_assets_threshold IS NULL OR small_company_fixed_assets_threshold >= 0),
    medium_company_turnover_threshold numeric(14,2) NULL CHECK (medium_company_turnover_threshold IS NULL OR medium_company_turnover_threshold >= small_company_turnover_threshold),
    medium_cit_rate numeric(6,4) NULL CHECK (medium_cit_rate IS NULL OR (medium_cit_rate >= 0 AND medium_cit_rate < 1)),
    standard_cit_rate numeric(6,4) NOT NULL CHECK (standard_cit_rate >= 0 AND standard_cit_rate < 1),
    tertiary_education_tax_rate numeric(6,4) NOT NULL DEFAULT 0 CHECK (tertiary_education_tax_rate >= 0 AND tertiary_education_tax_rate < 1),
    development_levy_rate numeric(6,4) NOT NULL DEFAULT 0 CHECK (development_levy_rate >= 0 AND development_levy_rate < 1),
    methodology_notes text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_tax_profile_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

-- Prevent overlapping active tax profile windows without requiring btree_gist
CREATE OR REPLACE FUNCTION public.fn_validate_tax_profile_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.is_active THEN
        IF EXISTS (
            SELECT 1
            FROM public.tax_profiles tp
            WHERE tp.id <> NEW.id
              AND tp.is_active = true
              AND daterange(tp.effective_from, COALESCE(tp.effective_to, 'infinity'::date), '[]')
                  && daterange(NEW.effective_from, COALESCE(NEW.effective_to, 'infinity'::date), '[]')
        ) THEN
            RAISE EXCEPTION 'Overlapping active tax_profiles date ranges are not allowed (% - %)',
                NEW.effective_from, NEW.effective_to;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_tax_profile_overlap
    BEFORE INSERT OR UPDATE ON public.tax_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_validate_tax_profile_overlap();
