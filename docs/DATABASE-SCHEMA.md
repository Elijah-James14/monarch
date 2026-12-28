# MONARCH Intelligence — Database Schema Specification

## 1. Modeling Principles & Conventions

- **Engine**: Supabase PostgreSQL (PostgreSQL 15+).
- **Primary Keys**: `uuid` (`gen_random_uuid()`) for domain entities, `bigint GENERATED ALWAYS AS IDENTITY` for high-volume append-only movement/audit logs where compact sequential ordering is helpful.
- **Decimal Financial Precision**:
  - Monetary amounts (revenue, discounts, refunds, COGS, expenses, fees, VAT, taxes): `NUMERIC(14, 2)` (exact to kobo, supporting up to ₦999 billion without overflow or IEEE-754 float drift).
  - Unit costs & moving average costs: `NUMERIC(14, 4)` (4 decimal places for Moving Weighted Average Cost precision).
  - Tax/VAT rates: `NUMERIC(6, 4)` (e.g., `0.0750` for 7.5% VAT).
- **Timezone & Date Determinism**:
  - Event timestamps store UTC (`TIMESTAMPTZ`).
  - Financial reporting dates (`order_date_wat`, `refund_date_wat`, `received_date_wat`, `occurred_date_wat`, `spend_date`, `expense_date`) store explicit `DATE` values aligned to **`Africa/Lagos` (`WAT`, `UTC+1`)** so period groupings (`Daily`, `Weekly`, `Monthly`, `Quarterly`) never shift across UTC midnight boundaries.
- **Zero Double-Counting by Schema Design**:
  - **Marketing & Advertising** comes exclusively from `marketing_spend_daily`.
  - **Payment Processing Fees** come exclusively from `orders.payment_gateway_fee` minus `refunds.payment_fee_reversed`.
  - **Inventory Purchases** enter `inventory_receipts` + `inventory_movements` (capitalized asset) and **never** enter `operating_expenses`.
  - **Other Operating Expenses** (`fulfillment_courier`, `payroll_operations`, `rent_utilities`, `software_platform`, and non-return `inventory_writeoff`) live in `operating_expenses`.

---

## 2. Entity-Relationship Overview

```mermaid
erDiagram
    PRODUCT_CATEGORIES ||--o{ PRODUCTS : contains
    PRODUCTS ||--o{ PRODUCT_VARIANTS : defines
    PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : tracks
    INVENTORY_RECEIPTS ||--|{ INVENTORY_RECEIPT_ITEMS : itemizes
    PRODUCT_VARIANTS ||--o{ INVENTORY_RECEIPT_ITEMS : restocked_by
    INVENTORY_RECEIPT_ITEMS ||--o{ INVENTORY_MOVEMENTS : capitalizes

    MARKETING_CHANNELS ||--o{ MARKETING_CAMPAIGNS : runs
    MARKETING_CHANNELS ||--o{ MARKETING_SPEND_DAILY : records
    MARKETING_CAMPAIGNS ||--o{ MARKETING_SPEND_DAILY : allocates
    MARKETING_CHANNELS ||--o{ ORDERS : attributes
    MARKETING_CAMPAIGNS ||--o{ ORDERS : optionally_attributes

    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : sold_in

    ORDERS ||--o{ REFUNDS : incurs
    REFUNDS ||--|{ REFUND_ITEMS : itemizes
    ORDER_ITEMS ||--o{ REFUND_ITEMS : reversed_by

    EXPENSE_CATEGORIES ||--o{ OPERATING_EXPENSES : classifies

    AI_SESSIONS ||--o{ AI_MESSAGES : holds
    AI_MESSAGES ||--o{ AI_TOOL_CALLS : logs
```

---

## 3. Detailed Table Specifications

### 3.1 Configuration & Tax Tables

#### `dataset_metadata`
Anchors relative reporting periods (`Latest Month`, `Last 30 Days`, `QTD`, `YTD`) deterministically to the seeded dataset.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `smallint` | `PRIMARY KEY CHECK (id = 1)` | Enforces singleton configuration row |
| `business_name` | `text` | `NOT NULL` | `'MONARCH MENSWEAR'` |
| `currency_code` | `char(3)` | `NOT NULL DEFAULT 'NGN'` | `'NGN'` |
| `timezone` | `text` | `NOT NULL DEFAULT 'Africa/Lagos'` | Reporting timezone |
| `earliest_date` | `date` | `NOT NULL` | `'2024-12-01'` (24-month historical start) |
| `as_of_date` | `date` | `NOT NULL` | `'2026-11-30'` (`CHECK (as_of_date >= earliest_date)`) |
| `assumed_fixed_assets_value` | `numeric(14,2)` | `NOT NULL CHECK (assumed_fixed_assets_value >= 0)` | Seeded as `65000000.00` (`₦65,000,000.00`) for NTA 2025 `₦250M` threshold evaluation |
| `seed_version` | `text` | `NOT NULL` | Deterministic seed identifier |
| `seeded_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Timestamp of seed run |

#### `tax_profiles`
Effective-dated synthetic Nigerian tax configuration distinguishing the pre-2026 regime (`2024-12-01` – `2025-12-31`) from the Nigeria Tax Act 2025 regime (`2026-01-01` onward), consumed by the modular `TaxProvisionCalculator` in `src/lib/finance/vat-and-tax.ts` (never hardcoded; illustrative management estimation, not statutory assessable-profit computation).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `regime_code` | `text` | `NOT NULL UNIQUE` | `'PRE_2026_CITA_VATA'` or `'NTA_2025'` |
| `profile_name` | `text` | `NOT NULL` | e.g., `'Nigeria Tax Act 2025 (Effective 2026-01-01)'` |
| `jurisdiction` | `text` | `NOT NULL DEFAULT 'Nigeria'` | |
| `effective_from` | `date` | `NOT NULL` | Inclusive start date |
| `effective_to` | `date` | `NULL` | Inclusive end date (`CHECK (effective_to IS NULL OR effective_to >= effective_from)`) |
| `vat_rate` | `numeric(6,4)` | `NOT NULL CHECK (vat_rate >= 0 AND vat_rate < 1)` | `0.0750` (7.5%) |
| `vat_inclusive_pricing` | `boolean` | `NOT NULL DEFAULT true` | Retail prices and taxable delivery fees include VAT |
| `input_vat_recoverable_goods` | `boolean` | `NOT NULL DEFAULT true` | Goods for resale eligible when backed by valid VAT invoice |
| `input_vat_recoverable_services` | `boolean` | `NOT NULL` | `false` in pre-2026 regime; `true` in `NTA_2025` for eligible services |
| `small_company_turnover_threshold` | `numeric(14,2)` | `NOT NULL CHECK (small_company_turnover_threshold >= 0)` | `₦25,000,000.00` pre-2026; `₦100,000,000.00` under `NTA_2025` |
| `small_company_fixed_assets_threshold` | `numeric(14,2)` | `NULL CHECK (small_company_fixed_assets_threshold IS NULL OR small_company_fixed_assets_threshold >= 0)` | `NULL` pre-2026; `₦250,000,000.00` under `NTA_2025` |
| `medium_company_turnover_threshold` | `numeric(14,2)` | `NULL` | `₦100,000,000.00` pre-2026; `NULL` under `NTA_2025` |
| `medium_cit_rate` | `numeric(6,4)` | `NULL CHECK (medium_cit_rate IS NULL OR (medium_cit_rate >= 0 AND medium_cit_rate < 1))` | `0.2000` pre-2026; `NULL` under `NTA_2025` |
| `standard_cit_rate` | `numeric(6,4)` | `NOT NULL CHECK (standard_cit_rate >= 0 AND standard_cit_rate < 1)` | `0.3000` (`25%` rate intentionally not activated without Presidential order) |
| `tertiary_education_tax_rate` | `numeric(6,4)` | `NOT NULL DEFAULT 0 CHECK (tertiary_education_tax_rate >= 0 AND tertiary_education_tax_rate < 1)` | `0.0300` pre-2026 (non-small); `0.0000` under `NTA_2025` |
| `development_levy_rate` | `numeric(6,4)` | `NOT NULL DEFAULT 0 CHECK (development_levy_rate >= 0 AND development_levy_rate < 1)` | `0.0000` pre-2026; `0.0400` under `NTA_2025` (non-small) |
| `methodology_notes` | `text` | `NOT NULL` | Illustrative calculation & statutory-non-compliance disclaimer shown on P&L report |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

---

### 3.2 Catalog & Inventory Ledger Tables

#### `product_categories`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `slug` | `text` | `NOT NULL UNIQUE` | `shirts`, `trousers`, `chinos`, `jackets`, `traditional-outfits`, `shoes`, `accessories` |
| `name` | `text` | `NOT NULL` | Display name |
| `return_alert_threshold` | `numeric(5,4)` | `NOT NULL DEFAULT 0.1200` | Category-specific deterministic high-return threshold |
| `sort_order` | `smallint` | `NOT NULL` | |

#### `products`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `category_id` | `uuid` | `NOT NULL REFERENCES product_categories(id)` | |
| `sku_prefix` | `text` | `NOT NULL UNIQUE` | e.g., `'MNR-SHT-001'` |
| `name` | `text` | `NOT NULL` | e.g., `'Lagos Linen Tailored Shirt'` |
| `collection_name` | `text` | `NOT NULL` | e.g., `'Harmattan Edit'`, `'Core Tailored'` |
| `season_tag` | `text` | `NOT NULL` | `'All-Season'`, `'Festive'`, `'Dry Season'`, `'Rainy Season'` |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `product_variants`
Maintains current SKU state synchronized deterministically from `inventory_movements`.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `product_id` | `uuid` | `NOT NULL REFERENCES products(id)` | |
| `sku` | `text` | `NOT NULL UNIQUE` | e.g., `'MNR-SHT-001-NVY-L'` |
| `size` | `text` | `NOT NULL` | `S`, `M`, `L`, `XL`, `XXL`, `30`–`38`, `41`–`45`, `OS` |
| `color` | `text` | `NOT NULL` | e.g., `'Midnight Navy'`, `'Ivory'`, `'Charcoal'` |
| `retail_price_vat_incl` | `numeric(14,2)` | `NOT NULL CHECK (retail_price_vat_incl > 0)` | Current VAT-inclusive selling price in NGN |
| `current_moving_avg_cost` | `numeric(14,4)` | `NOT NULL CHECK (current_moving_avg_cost >= 0)` | Current Moving Weighted Average Cost |
| `current_inventory_value` | `numeric(14,2)` | `NOT NULL CHECK (current_inventory_value >= 0)` | Current capitalized asset value (`0.00` when `on_hand_qty = 0`) |
| `on_hand_qty` | `integer` | `NOT NULL CHECK (on_hand_qty >= 0)` | Current sellable units |
| `reorder_point` | `integer` | `NOT NULL CHECK (reorder_point >= 0)` | Deterministic low-stock alert threshold |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `inventory_receipts`
Represents capitalized supplier purchase batches (never expensed on receipt).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `receipt_number` | `text` | `NOT NULL UNIQUE` | e.g., `'PO-2025-0014'` |
| `supplier_name` | `text` | `NOT NULL` | Synthetic supplier/atelier name |
| `supplier_vat_registered` | `boolean` | `NOT NULL DEFAULT true` | Indicates whether supplier issues VAT-compliant invoices |
| `received_at` | `timestamptz` | `NOT NULL` | |
| `received_date_wat` | `date` | `NOT NULL` | |
| `notes` | `text` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `inventory_receipt_items`
Captures variant-level restock costs and separates recoverable input VAT from capitalized inventory cost.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `receipt_id` | `uuid` | `NOT NULL REFERENCES inventory_receipts(id) ON DELETE CASCADE` | |
| `variant_id` | `uuid` | `NOT NULL REFERENCES product_variants(id)` | |
| `quantity_received` | `integer` | `NOT NULL CHECK (quantity_received > 0)` | |
| `gross_cost_paid` | `numeric(14,2)` | `NOT NULL CHECK (gross_cost_paid >= 0)` | Total supplier invoice line amount |
| `recoverable_input_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0)` | Tracked separately when `has_valid_vat_invoice = true` |
| `non_recoverable_vat_included` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0)` | Non-recoverable VAT embedded inside `net_capitalized_cost` |
| `net_capitalized_cost` | `numeric(14,2)` | `NOT NULL CHECK (net_capitalized_cost >= 0)` | `gross_cost_paid - recoverable_input_vat` |
| `unit_capitalized_cost` | `numeric(14,4)` | `NOT NULL CHECK (unit_capitalized_cost >= 0)` | `net_capitalized_cost / quantity_received` |
| `has_valid_vat_invoice` | `boolean` | `NOT NULL DEFAULT true` | Eligibility documentation indicator |

*Check Constraint*: `CHECK (net_capitalized_cost + recoverable_input_vat = gross_cost_paid AND non_recoverable_vat_included <= net_capitalized_cost)`.

#### `inventory_movements`
Immutable source-of-truth ledger for all stock quantity and cost changes (`1:1` `sale_deduction` per sold `order_item`—never batched—yielding `~9,500–11,500` total movement rows).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `bigint` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Strict chronological audit order |
| `variant_id` | `uuid` | `NOT NULL REFERENCES product_variants(id)` | |
| `movement_type` | `text` | `NOT NULL CHECK (movement_type IN ('initial_stock', 'purchase_receipt', 'sale_deduction', 'return_restock', 'warehouse_writeoff', 'stock_adjustment'))` | `warehouse_writeoff` applies solely to previously capitalized stock written down/disposed of |
| `qty_delta` | `integer` | `NOT NULL CHECK (qty_delta <> 0)` | Positive for inflows, negative for outflows |
| `qty_after` | `integer` | `NOT NULL CHECK (qty_after >= 0)` | Running stock balance after movement |
| `unit_cost_applied` | `numeric(14,4)` | `NOT NULL CHECK (unit_cost_applied >= 0)` | Capitalized receipt cost, sale snapshot, or original return cost snapshot |
| `total_cost_delta` | `numeric(14,2)` | `NOT NULL` | Signed change in capitalized inventory asset value |
| `inventory_value_after` | `numeric(14,2)` | `NOT NULL CHECK (inventory_value_after >= 0)` | Running inventory asset balance |
| `moving_avg_cost_after` | `numeric(14,4)` | `NOT NULL CHECK (moving_avg_cost_after >= 0)` | Updated WAC after movement |
| `reference_type` | `text` | `NOT NULL` | `'receipt_item'`, `'order_item'`, `'refund_item'`, `'warehouse_writeoff'`, `'seed_init'` |
| `reference_id` | `uuid` | `NULL` | Links to source receipt item, order item, refund item, or operating expense |
| `occurred_at` | `timestamptz` | `NOT NULL` | |
| `occurred_date_wat` | `date` | `NOT NULL` | |
| `notes` | `text` | `NULL` | |

---

### 3.3 Marketing & Customer Tables

#### `marketing_channels`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `slug` | `text` | `NOT NULL UNIQUE` | e.g., `'meta_ads'`, `'tiktok_ads'`, `'google_search'`, `'influencer'`, `'email_sms'`, `'organic_direct'` |
| `name` | `text` | `NOT NULL` | Display name |
| `is_paid_channel` | `boolean` | `NOT NULL` | `false` for Organic/Direct (`₦0` ad spend) |
| `attribution_model` | `text` | `NOT NULL DEFAULT 'last_click_single_touch'` | Explicit model metadata |

#### `marketing_campaigns`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `channel_id` | `uuid` | `NOT NULL REFERENCES marketing_channels(id)` | |
| `campaign_code` | `text` | `NOT NULL UNIQUE` | |
| `name` | `text` | `NOT NULL` | e.g., `'Detty December Outerwear Push'` |
| `objective` | `text` | `NOT NULL` | `'Prospecting'`, `'Retargeting'`, `'Seasonal Launch'` |
| `start_date` | `date` | `NOT NULL` | |
| `end_date` | `date` | `NULL` | |
| `status` | `text` | `NOT NULL CHECK (status IN ('active', 'completed', 'paused'))` | |

#### `marketing_spend_daily`
Canonical source for **OpEx: Marketing and Advertising** and paid media metrics.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `channel_id` | `uuid` | `NOT NULL REFERENCES marketing_channels(id)` | |
| `campaign_id` | `uuid` | `NULL REFERENCES marketing_campaigns(id)` | |
| `spend_date` | `date` | `NOT NULL` | |
| `gross_amount_paid` | `numeric(14,2)` | `NOT NULL CHECK (gross_amount_paid >= 0)` | Total media/agency invoice outlay |
| `recoverable_input_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0)` | Separately tracked when eligible (`NTA_2025` + valid VAT invoice) |
| `non_recoverable_vat_included` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0)` | Non-recoverable VAT included inside `spend_amount` |
| `spend_amount` | `numeric(14,2)` | `NOT NULL CHECK (spend_amount >= 0)` | Recognized P&L expense (`gross_amount_paid - recoverable_input_vat`) |
| `has_valid_vat_invoice` | `boolean` | `NOT NULL DEFAULT false` | Eligibility documentation indicator |
| `vat_recovery_eligibility` | `text` | `NOT NULL CHECK (vat_recovery_eligibility IN ('recoverable_taxable_supply', 'non_recoverable_pre_2026_service', 'non_recoverable_no_tax_invoice', 'vat_exempt_or_zero_rated'))` | |
| `impressions` | `integer` | `NOT NULL DEFAULT 0 CHECK (impressions >= 0)` | |
| `clicks` | `integer` | `NOT NULL DEFAULT 0 CHECK (clicks >= 0)` | |
| `notes` | `text` | `NULL` | |

*Check Constraint*: `CHECK (spend_amount + recoverable_input_vat = gross_amount_paid AND non_recoverable_vat_included <= spend_amount)`.

#### `customers`
Minimal anonymized synthetic customer records (no unnecessary personal info such as emails, phones, or street addresses).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `customer_code` | `text` | `NOT NULL UNIQUE` | e.g., `'CUST-000142'` |
| `city` | `text` | `NOT NULL` | e.g., `'Lagos'`, `'Abuja'`, `'Port Harcourt'` |
| `state` | `text` | `NOT NULL` | Nigerian state / FCT |
| `first_order_date_wat` | `date` | `NOT NULL` | Supports deterministic New vs. Returning classification |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

---

### 3.4 Orders, Sales & Refund Tables

#### `orders`
Stores paid B2C DTC orders. Delivery fee income and payment gateway fees are explicitly separated from merchandise figures.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `order_number` | `text` | `NOT NULL UNIQUE` | e.g., `'ORD-2026-08421'` |
| `customer_id` | `uuid` | `NOT NULL REFERENCES customers(id)` | |
| `marketing_channel_id` | `uuid` | `NOT NULL REFERENCES marketing_channels(id)` | Single-touch last-click channel (incl. `organic_direct`) |
| `campaign_id` | `uuid` | `NULL REFERENCES marketing_campaigns(id)` | Optional campaign within `marketing_channel_id` |
| `ordered_at` | `timestamptz` | `NOT NULL` | |
| `order_date_wat` | `date` | `NOT NULL` | Financial recognition date for sales & gateway fees |
| `status` | `text` | `NOT NULL CHECK (status IN ('fulfilled', 'delivered', 'partially_refunded', 'refunded'))` | Paid completed orders only |
| `currency_code` | `char(3)` | `NOT NULL DEFAULT 'NGN'` | |
| `gross_merchandise_vat_incl` | `numeric(14,2)` | `NOT NULL CHECK (gross_merchandise_vat_incl > 0)` | Sum of item retail prices before discount |
| `discount_vat_incl` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (discount_vat_incl >= 0)` | Total item discount (VAT-inclusive basis) |
| `gross_merchandise_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (gross_merchandise_ex_vat > 0)` | Sum of `order_items.line_gross_ex_vat` |
| `discount_ex_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (discount_ex_vat >= 0)` | Sum of `order_items.line_discount_ex_vat` |
| `net_merchandise_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (net_merchandise_ex_vat >= 0)` | `gross_merchandise_ex_vat - discount_ex_vat` |
| `merchandise_vat_amount` | `numeric(14,2)` | `NOT NULL CHECK (merchandise_vat_amount >= 0)` | Pass-through output VAT on merchandise |
| `delivery_fee_charged` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_fee_charged >= 0)` | VAT-inclusive charge (`0.00` on free shipping orders) |
| `delivery_fee_ex_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_fee_ex_vat >= 0)` | Separate Delivery Fee Income line above EBIT |
| `delivery_vat_amount` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_vat_amount >= 0)` | 7.5% Output VAT extracted from taxable delivery charges |
| `payment_gateway_fee` | `numeric(14,2)` | `NOT NULL CHECK (payment_gateway_fee >= 0)` | Canonical source for gateway fees at sale |
| `shipping_state` | `text` | `NOT NULL` | Nigerian destination state |
| `is_first_customer_order` | `boolean` | `NOT NULL` | Deterministic New vs. Returning order flag |

#### `order_items`
Preserves historical `unit_cost_snapshot` at time of sale.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid` | `NOT NULL REFERENCES orders(id) ON DELETE CASCADE` | |
| `variant_id` | `uuid` | `NOT NULL REFERENCES product_variants(id)` | |
| `quantity` | `integer` | `NOT NULL CHECK (quantity > 0)` | |
| `unit_retail_vat_incl` | `numeric(14,2)` | `NOT NULL CHECK (unit_retail_vat_incl > 0)` | Historical retail price at order time |
| `line_gross_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (line_gross_ex_vat > 0)` | |
| `line_discount_ex_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (line_discount_ex_vat >= 0)` | `CHECK (line_discount_ex_vat <= line_gross_ex_vat)` |
| `line_net_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (line_net_ex_vat >= 0)` | `line_gross_ex_vat - line_discount_ex_vat` |
| `line_vat_amount` | `numeric(14,2)` | `NOT NULL CHECK (line_vat_amount >= 0)` | |
| `unit_cost_snapshot` | `numeric(14,4)` | `NOT NULL CHECK (unit_cost_snapshot >= 0)` | Historical WAC snapshot at time of sale |
| `line_cogs_total` | `numeric(14,2)` | `NOT NULL CHECK (line_cogs_total >= 0)` | Exact COGS recognized on sale |

#### `refunds`
Recorded on `refund_date_wat` for P&L reporting while linked via `order_id` to original order date.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `refund_number` | `text` | `NOT NULL UNIQUE` | e.g., `'REF-2026-01104'` |
| `order_id` | `uuid` | `NOT NULL REFERENCES orders(id)` | Retains link to original order |
| `refunded_at` | `timestamptz` | `NOT NULL` | |
| `refund_date_wat` | `date` | `NOT NULL` | Financial reporting date for refund recognition |
| `refund_scope` | `text` | `NOT NULL CHECK (refund_scope IN ('full', 'partial'))` | |
| `primary_disposition` | `text` | `NOT NULL CHECK (primary_disposition IN ('restocked', 'damaged_non_restock', 'goodwill_partial', 'mixed'))` | |
| `merchandise_refund_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (merchandise_refund_ex_vat >= 0)` | Reduces Net Merchandise Sales |
| `merchandise_vat_reversed` | `numeric(14,2)` | `NOT NULL CHECK (merchandise_vat_reversed >= 0)` | Reverses Output VAT liability |
| `delivery_fee_refund_vat_incl` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_fee_refund_vat_incl >= 0)` | Total VAT-inclusive delivery charge refunded |
| `delivery_fee_refund_ex_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_fee_refund_ex_vat >= 0)` | Reduces Delivery Fee Income (never merchandise sales) |
| `delivery_vat_reversed` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (delivery_vat_reversed >= 0)` | 7.5% VAT reversed on refunded delivery fee (`ex_vat + vat = vat_incl`) |
| `payment_fee_reversed` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (payment_fee_reversed >= 0)` | Actual gateway fee reversal if any |
| `reason_code` | `text` | `NOT NULL` | `'size_fit'`, `'style_preference'`, `'defective_damaged'`, `'delivery_delay'`, `'goodwill_adjustment'` |
| `notes` | `text` | `NULL` | |

#### `refund_items`
Enforces exact disposition semantics per refunded order line.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `refund_id` | `uuid` | `NOT NULL REFERENCES refunds(id) ON DELETE CASCADE` | |
| `order_item_id` | `uuid` | `NOT NULL REFERENCES order_items(id)` | |
| `variant_id` | `uuid` | `NOT NULL REFERENCES product_variants(id)` | |
| `disposition` | `text` | `NOT NULL CHECK (disposition IN ('restocked', 'damaged_non_restock', 'goodwill_partial'))` | |
| `quantity_refunded` | `integer` | `NOT NULL CHECK (quantity_refunded >= 0)` | `0` for `goodwill_partial`; `> 0` for physical returns |
| `line_refund_ex_vat` | `numeric(14,2)` | `NOT NULL CHECK (line_refund_ex_vat >= 0)` | |
| `line_vat_reversed` | `numeric(14,2)` | `NOT NULL CHECK (line_vat_reversed >= 0)` | |
| `unit_cost_snapshot` | `numeric(14,4)` | `NOT NULL CHECK (unit_cost_snapshot >= 0)` | Copied from `order_items.unit_cost_snapshot` |
| `cogs_reversed_amount` | `numeric(14,2)` | `NOT NULL CHECK (cogs_reversed_amount >= 0)` | `> 0` only when `disposition = 'restocked'`, else `0.00` |
| `damaged_cost_memo` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (damaged_cost_memo >= 0)` | Non-additive unrecovered cost memo when `disposition = 'damaged_non_restock'` |

*Integrity Check Constraints*:
- `(disposition = 'goodwill_partial' AND quantity_refunded = 0 AND cogs_reversed_amount = 0)`
- `(disposition = 'restocked' AND quantity_refunded > 0 AND damaged_cost_memo = 0)`
- `(disposition = 'damaged_non_restock' AND quantity_refunded > 0 AND cogs_reversed_amount = 0)`

---

### 3.5 Operating Expenses & Non-Operating Entries

#### `expense_categories`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `code` | `text` | `NOT NULL UNIQUE` | |
| `name` | `text` | `NOT NULL` | Display label |
| `pnl_group` | `text` | `NOT NULL CHECK (pnl_group IN ('fulfillment_courier', 'payroll_operations', 'rent_utilities', 'software_platform', 'inventory_writeoff'))` | Excludes `marketing` & `payment_processing` to forbid duplicate entry |

#### `operating_expenses`
Canonical ledger for courier costs, overhead, and separate warehouse inventory write-offs.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `expense_date` | `date` | `NOT NULL` | Reporting date (`WAT`) |
| `expense_category_id` | `uuid` | `NOT NULL REFERENCES expense_categories(id)` | |
| `vendor_name` | `text` | `NOT NULL` | e.g., `'GIG Logistics'`, `'AWS / Vercel'`, `'Lekki Studio Facility'` |
| `description` | `text` | `NOT NULL` | |
| `gross_amount_paid` | `numeric(14,2)` | `NOT NULL CHECK (gross_amount_paid >= 0)` | Total cash/invoice outlay |
| `recoverable_input_vat` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (recoverable_input_vat >= 0)` | Eligible 2026+ service input VAT backed by valid VAT invoice |
| `non_recoverable_vat_included` | `numeric(14,2)` | `NOT NULL DEFAULT 0 CHECK (non_recoverable_vat_included >= 0)` | Embedded inside `amount_recognized` (pre-2026 services & non-invoice items) |
| `amount_recognized` | `numeric(14,2)` | `NOT NULL CHECK (amount_recognized >= 0)` | Exact P&L expense (`gross_amount_paid - recoverable_input_vat`) |
| `has_valid_vat_invoice` | `boolean` | `NOT NULL DEFAULT false` | Eligibility documentation indicator |
| `vat_recovery_eligibility` | `text` | `NOT NULL CHECK (vat_recovery_eligibility IN ('recoverable_taxable_supply', 'non_recoverable_pre_2026_service', 'non_recoverable_no_tax_invoice', 'vat_exempt_or_zero_rated'))` | |
| `reference_type` | `text` | `NULL` | Optional `'order_fulfillment'`, `'monthly_payroll'`, `'warehouse_writeoff'` |
| `reference_id` | `uuid` | `NULL` | Links to order or warehouse write-off event where applicable |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

*Check Constraint*: `CHECK (amount_recognized + recoverable_input_vat = gross_amount_paid AND non_recoverable_vat_included <= amount_recognized)`.

#### `non_operating_entries`
Canonical ledger for Other Non-operating Income and Finance Costs (distinct from Delivery Fee Income).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `entry_date` | `date` | `NOT NULL` | |
| `entry_type` | `text` | `NOT NULL CHECK (entry_type IN ('other_income', 'finance_cost'))` | |
| `category_name` | `text` | `NOT NULL` | e.g., `'Treasury Interest'`, `'Working Capital Facility Interest'`, `'Bank Charges'` |
| `description` | `text` | `NOT NULL` | |
| `amount` | `numeric(14,2)` | `NOT NULL CHECK (amount >= 0)` | Positive magnitude; sign determined by `entry_type` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

---

### 3.6 Private AI Session, Provenance & Rate-Limit Tables

*(Strictly inaccessible to `anon` / `authenticated` REST callers; accessed only server-side via `SUPABASE_SERVICE_ROLE_KEY`.)*

#### `ai_sessions`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Matches signed anonymous cookie token payload |
| `session_token_hash` | `text` | `NOT NULL UNIQUE` | SHA-256 hash of session secret |
| `turn_count` | `integer` | `NOT NULL DEFAULT 0 CHECK (turn_count >= 0)` | Enforces per-session turn limit |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `last_active_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `ai_messages`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `session_id` | `uuid` | `NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE` | |
| `role` | `text` | `NOT NULL CHECK (role IN ('user', 'assistant'))` | |
| `content` | `text` | `NOT NULL` | |
| `context_type` | `text` | `NOT NULL CHECK (context_type IN ('analyst_chat', 'explain_metric'))` | |
| `context_payload_json` | `jsonb` | `NULL` | Active route/period/metric context for `"Explain this"` |
| `model_used` | `text` | `NULL` | Server model name used on assistant messages |
| `status` | `text` | `NOT NULL CHECK (status IN ('completed', 'rate_limited', 'error'))` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `ai_tool_calls`
Persists full read-only provenance for user inspection.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `bigint` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | |
| `message_id` | `uuid` | `NOT NULL REFERENCES ai_messages(id) ON DELETE CASCADE` | Assistant message ID |
| `sequence_no` | `smallint` | `NOT NULL` | Execution order within turn |
| `tool_name` | `text` | `NOT NULL` | Allowlisted backend tool name |
| `validated_args_json` | `jsonb` | `NOT NULL` | Zod-validated & clamped parameters |
| `result_payload_json` | `jsonb` | `NOT NULL` | Exact deterministic payload returned to Gemini |
| `execution_ms` | `integer` | `NOT NULL CHECK (execution_ms >= 0)` | |
| `succeeded` | `boolean` | `NOT NULL` | |
| `error_code` | `text` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `rate_limit_windows`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `scope_type` | `text` | `NOT NULL CHECK (scope_type IN ('ip', 'session'))` | |
| `identifier_hash` | `text` | `NOT NULL` | Salted SHA-256 IP hash or `session_id` |
| `window_start` | `timestamptz` | `NOT NULL` | Truncated window bucket (hourly / daily) |
| `request_count` | `integer` | `NOT NULL DEFAULT 1` | Atomically incremented via PostgreSQL `INSERT ... ON CONFLICT DO UPDATE` RPC |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| **PK** | | `PRIMARY KEY (scope_type, identifier_hash, window_start)` | |

---

## 4. Indexing & Query Optimization Strategy

Recommended B-tree indexes to keep 24-month aggregations fast (`< 50ms` query time):

- `orders (order_date_wat)`
- `orders (marketing_channel_id, order_date_wat)`
- `orders (campaign_id, order_date_wat) WHERE campaign_id IS NOT NULL`
- `orders (customer_id, order_date_wat)`
- `order_items (order_id)` and `order_items (variant_id)`
- `refunds (refund_date_wat)` and `refunds (order_id)`
- `refund_items (refund_id)`, `refund_items (order_item_id)`, `refund_items (variant_id)`
- `inventory_movements (variant_id, occurred_date_wat DESC, id DESC)` *(supports fast historical point-in-time inventory valuation via `DISTINCT ON`)*, `inventory_movements (variant_id, occurred_at DESC)`, and `inventory_movements (occurred_date_wat)`
- `inventory_receipt_items (receipt_id)` and `inventory_receipt_items (variant_id)`
- `marketing_spend_daily (spend_date, channel_id)`
- `operating_expenses (expense_date, expense_category_id)`
- `non_operating_entries (entry_date, entry_type)`
- `ai_messages (session_id, created_at)` and `ai_tool_calls (message_id, sequence_no)`

---

## 5. Row-Level Security (RLS) Policy Matrix

RLS is **enabled on every table**:

| Table Group | `anon` Role | `authenticated` Role | `service_role` (Next.js Server Only) |
|---|---|---|---|
| **Business & Reporting Tables** (`dataset_metadata`, `tax_profiles`, `product_categories`, `products`, `product_variants`, `inventory_receipts`, `inventory_receipt_items`, `inventory_movements`, `marketing_channels`, `marketing_campaigns`, `marketing_spend_daily`, `customers`, `orders`, `order_items`, `refunds`, `refund_items`, `expense_categories`, `operating_expenses`, `non_operating_entries`) | `SELECT` only (`USING (true)`) — invoked from Next.js server services | `SELECT` only (`USING (true)`) | Full access (migrations & seed only) |
| **Private AI & Rate-Limit Tables** (`ai_sessions`, `ai_messages`, `ai_tool_calls`, `rate_limit_windows`) | **No access** (no policies granted) | **No access** (no policies granted) | Full access via Next.js server routes enforcing signed session isolation |

---

## 6. Post-Seed SQL Reconciliation & Integrity Assertions

After running the deterministic seed script, automated verification must pass all assertions below with **zero rows failing**:

1. **Inventory Quantity Parity**: For every `variant_id`, `SUM(inventory_movements.qty_delta) = product_variants.on_hand_qty` and `on_hand_qty >= 0`.
2. **Inventory Valuation Parity**: For every `variant_id`, `SUM(inventory_movements.total_cost_delta) = product_variants.current_inventory_value`, and whenever `on_hand_qty = 0`, `current_inventory_value = 0.00`.
3. **Order Header vs. Line-Item Parity**: For every order, `SUM(order_items.line_gross_ex_vat) = orders.gross_merchandise_ex_vat`, `SUM(line_discount_ex_vat) = orders.discount_ex_vat`, and `SUM(line_vat_amount) = orders.merchandise_vat_amount`.
4. **VAT Exactness & Input Recovery Parity**:
   - On every `orders` and `order_items` row: `line_net_ex_vat + line_vat_amount = expected_net_vat_incl`, and `delivery_fee_ex_vat + delivery_vat_amount = delivery_fee_charged`.
   - On every `refunds` row: `delivery_fee_refund_ex_vat + delivery_vat_reversed = delivery_fee_refund_vat_incl`.
   - On every `inventory_receipt_items`, `operating_expenses`, and `marketing_spend_daily` row: recognized/capitalized cost `+ recoverable_input_vat = gross_amount_paid`, and zero `recoverable_input_vat > 0` exists on pre-2026 services or rows with `has_valid_vat_invoice = false`.
5. **No Over-Refunding & No Damaged-Return Double-Counting**: For every `order_item_id`, `SUM(refund_items.quantity_refunded) <= order_items.quantity` and `SUM(refund_items.line_refund_ex_vat) <= order_items.line_net_ex_vat`; zero `inventory_movements` or `operating_expenses` write-off rows reference `refund_items` with `disposition = 'damaged_non_restock'`.
6. **Single-Touch Attribution Parity**: `COUNT(orders)` equals `SUM(attributed_orders)` across all `marketing_channels` (including `organic_direct`), with zero orders counted twice.
7. **Expense Non-Duplication**: Zero rows in `operating_expenses` share `pnl_group` with Marketing Spend or Payment Gateway Fees; `warehouse_writeoff` movements in `inventory_movements` reconcile 1:1 with `operating_expenses` where `pnl_group = 'inventory_writeoff'`.
