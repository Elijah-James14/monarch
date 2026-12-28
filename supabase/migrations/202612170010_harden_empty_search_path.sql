-- ==============================================================================
-- MONARCH Intelligence — Migration 0010: Pin Empty search_path on All Custom Functions
-- ==============================================================================
-- Defense-in-depth hardening: sets `SET search_path = ''` across all 16 custom
-- functions (reporting RPCs, verification helper, validation triggers, and
-- SECURITY DEFINER rate-limiter) without altering function bodies, logic, or
-- permissions. Every table and custom function reference is already `public.`-
-- qualified, while built-in PostgreSQL types, aggregates, functions, and
-- operators resolve from `pg_catalog`.

ALTER FUNCTION public.check_and_increment_rate_limit(text, text, timestamptz, integer) SET search_path = '';
ALTER FUNCTION public.fn_validate_order_campaign_channel() SET search_path = '';
ALTER FUNCTION public.fn_validate_refund_dates() SET search_path = '';
ALTER FUNCTION public.fn_validate_refund_item_integrity() SET search_path = '';
ALTER FUNCTION public.fn_validate_tax_profile_overlap() SET search_path = '';
ALTER FUNCTION public.reconcile_monarch_ledger() SET search_path = '';
ALTER FUNCTION public.get_inventory_valuation_as_of(date) SET search_path = '';
ALTER FUNCTION public.get_daily_pnl_series(date, date) SET search_path = '';
ALTER FUNCTION public.get_sales_composition_daily(date, date) SET search_path = '';
ALTER FUNCTION public.get_sales_by_state(date, date) SET search_path = '';
ALTER FUNCTION public.get_sales_orders_page(date, date, text, text, text, integer, integer) SET search_path = '';
ALTER FUNCTION public.get_sales_orders_count(date, date, text, text, text) SET search_path = '';
ALTER FUNCTION public.get_variant_period_metrics(date, date) SET search_path = '';
ALTER FUNCTION public.get_variant_movements(uuid, integer, integer) SET search_path = '';
ALTER FUNCTION public.get_variant_movements_count(uuid) SET search_path = '';
ALTER FUNCTION public.get_marketing_period_metrics(date, date) SET search_path = '';
