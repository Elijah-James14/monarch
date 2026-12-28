# MONARCH Intelligence — Technical Architecture

## 1. High-Level System Architecture

MONARCH Intelligence follows a **server-authoritative, deterministic three-layer architecture** deployed on **Vercel** and backed by **Supabase PostgreSQL**, with **Google Gemini** strictly confined to narrative synthesis over validated, read-only backend functions.

```mermaid
flowchart TD
    UI["Client UI (Next.js App Router, React, shadcn/ui, Recharts)"]
    Print["Print-Ready Statement Route (/reports/pnl/print + @media print)"]
    Exports["Export Route Handlers (/api/exports/csv, /api/exports/xlsx)"]
    Pages["Server Components & Dashboard APIs"]
    AIAPI["AI Analyst Route Handler (/api/ai/chat, /api/ai/explain)"]

    Guard["Demo Safeguards (Signed Session Cookie, Rate Limiter, Input Limits)"]
    Gemini["Gemini Orchestrator (@google/genai, Server-Only Env Model Config)"]
    Tools["Read-Only Validated Tool Registry (Zod Schemas + Date Clamping)"]

    Engine["Deterministic Finance & BI Engine (src/lib/finance/ using decimal.js)"]
    DBRead["Server-Only Supabase Anon Client (Public Read-Only RLS / Numeric Strings)"]
    DBAdmin["Supabase Server-Only Admin Client (AI Sessions, Provenance, Rate Limits)"]
    PG[("Supabase PostgreSQL")]

    UI --> Pages
    UI --> Exports
    UI --> Print
    UI --> AIAPI

    Pages --> Engine
    Exports --> Engine
    Print --> Engine

    AIAPI --> Guard
    Guard --> Gemini
    Gemini <--> Tools
    Tools --> Engine
    Guard --> DBAdmin

    Engine --> DBRead
    DBRead --> PG
    DBAdmin --> PG
```

### Architectural Invariants

1. **Single Calculation Core**: Server Components, API routes, CSV/XLSX exports, the print view, and Gemini tool handlers all invoke the exact same functions under `src/lib/finance/`.
2. **Server-Mediated Data Access & Secret Isolation**: All browser data reads flow through Next.js server-side application services (`Server Components` and `Route Handlers`) using `NEXT_PUBLIC_SUPABASE_ANON_KEY` against read-only RLS policies on synthetic business tables. Private AI and rate-limit tables are accessed strictly via `SUPABASE_SERVICE_ROLE_KEY`. `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SIGNING_SECRET`, and `IP_HASH_SALT` never ship to client code.
3. **Zero LLM Direct Data Access**: Gemini never receives SQL strings, database connection strings, or arbitrary query capabilities; it calls only allowlisted TypeScript functions validated with Zod.
4. **Decimal Precision End-to-End**: Monetary columns return from PostgreSQL as `NUMERIC` string representations and enter `decimal.js` directly without passing through JavaScript `Number` floating-point arithmetic.

---

## 2. Target Repository & Module Structure

*(Blueprint for implementation; no files or packages initialized yet.)*

```text
monarch/
├── docs/
│   ├── PRODUCT-INTENT.md
│   ├── PRD.md
│   ├── TECHNICAL-ARCHITECTURE.md
│   └── DATABASE-SCHEMA.md
├── supabase/
│   ├── migrations/              # Ordered PostgreSQL DDL + RLS + helper SQL functions
│   └── seed/                    # Deterministic 24-month synthetic data generator & verifier
├── src/
│   ├── app/
│   │   ├── (dashboard)/         # Main layout (header, as_of_date indicator, nav)
│   │   │   ├── page.tsx         # Module 1: Business Overview
│   │   │   ├── sales/page.tsx   # Module 2: Sales & Revenue Analytics
│   │   │   ├── products/page.tsx# Module 3: Product & Inventory Intelligence
│   │   │   ├── marketing/page.tsx # Module 4: Marketing Performance Analytics
│   │   │   ├── reports/pnl/
│   │   │   │   └── page.tsx     # Module 5: Automated P&L Report
│   │   │   └── analyst/page.tsx # Module 6: Dedicated Gemini Business Analyst
│   │   ├── reports/pnl/print/
│   │   │   └── page.tsx         # Clean @media print PDF-ready statement route
│   │   └── api/
│   │       ├── ai/
│   │       │   ├── chat/route.ts
│   │       │   ├── explain/route.ts
│   │       │   └── history/route.ts
│   │       └── exports/
│   │           ├── pnl/csv/route.ts
│   │           └── pnl/xlsx/route.ts
│   ├── components/
│   │   ├── ui/                  # shadcn/ui primitives
│   │   ├── charts/              # Recharts wrappers with NGN formatting
│   │   ├── layout/              # Global period filter bar, dataset banner, navigation
│   │   └── analyst/             # Chat UI, Explain-this drawer, Tool Provenance inspector
│   └── lib/
│       ├── config/
│       │   ├── env.ts           # Validated server/client env schema
│       │   └── ai-models.ts     # Server-only Gemini model resolution
│       ├── db/
│       │   ├── client.ts        # Public read-only anon client + server-only admin client
│       │   └── queries/         # Parameterized raw aggregation queries (read-only)
│       ├── finance/
│       │   ├── precision.ts     # Centralized decimal.js config & rounding helpers
│       │   ├── vat-and-tax.ts   # VAT extraction + configurable Nigerian Tax Profile evaluator
│       │   ├── inventory.ts     # Moving Weighted Average Cost, Days of Cover, Stock Alerts
│       │   ├── pnl.ts           # Canonical P&L builder & subtotal reconciliation
│       │   ├── sales.ts         # Order/refund analytics, delivery economics, state rollup
│       │   ├── marketing.ts     # Single-touch last-click ROAS, CPA, contribution after COGS
│       │   └── risk-signals.ts  # Deterministic risk & attention rules
│       ├── ai/
│       │   ├── client.ts        # Server-only @google/genai initialization
│       │   ├── tools.ts         # Function declarations + Zod validation + bounded execution
│       │   ├── orchestrator.ts  # Multi-step tool loop, grounding prompt, provenance logging
│       │   ├── session.ts       # Signed HttpOnly anonymous session cookie management
│       │   └── rate-limit.ts    # IP-hash + session sliding-window rate limiter
│       └── exports/
│           ├── csv.ts
│           └── xlsx.ts
└── tests/
    ├── unit/finance/            # Formula, rounding, WAC, VAT, refund & P&L tests
    ├── integration/             # DB reconciliation & AI tool boundary tests
    └── e2e/                     # Critical route & export verification
```

---

## 3. Deterministic Financial & BI Calculation Engine (`src/lib/finance/`)

### 3.1 Decimal Precision & Central Rounding Rules (`precision.ts`)
- **Database Transport**: PostgREST / `pg` returns `NUMERIC` columns as exact decimal strings (never cast to JS `number` inside queries).
- **Arithmetic Engine**: Instantiate `Decimal.clone({ precision: 28, rounding: Decimal.ROUND_HALF_UP })`.
  - Monetary ledger values, P&L lines, and formatted NGN totals round to **2 decimal places** (`0.01`, i.e., 1 kobo).
  - Moving Weighted Average unit costs and tax/VAT rates preserve **4–6 decimal places** during intermediate cost calculations before rounding final monetary line totals to 2 decimal places.
  - Ratios/percentages (`Merchandise Gross Margin %`, `Operating Margin %`, `Return Rate %`, `ROAS`) compute from unrounded `Decimal` totals and round only at presentation/output serialization.
  - **UI Conversion**: Formatting helpers (`formatNGN`, `formatNGNCompact`) accept serialized decimal strings or `Decimal` instances, converting via `Intl.NumberFormat('en-NG')` only at the presentation boundary.

### 3.2 VAT Extraction, Input VAT Recovery & Nigerian Tax Profile (`vat-and-tax.ts`)
- **VAT-Inclusive Retail & Delivery Extraction (`7.5%`)**:
  Given VAT-inclusive merchandise price $P_{\text{incl}}$, discount $D_{\text{incl}}$, and period VAT rate $r_{\text{vat}}$ (`0.0750`):
  $$\text{Net Paid}_{\text{incl}} = P_{\text{incl}} - D_{\text{incl}}$$
  $$\text{Gross Sales}_{\text{ex-VAT}} = \text{round}_2\!\left(\frac{P_{\text{incl}}}{1 + r_{\text{vat}}}\right), \quad \text{Net Sales}_{\text{ex-VAT}} = \text{round}_2\!\left(\frac{\text{Net Paid}_{\text{incl}}}{1 + r_{\text{vat}}}\right)$$
  $$\text{Discount}_{\text{ex-VAT}} = \text{Gross Sales}_{\text{ex-VAT}} - \text{Net Sales}_{\text{ex-VAT}}, \quad \text{Output VAT}_{\text{merch}} = \text{Net Paid}_{\text{incl}} - \text{Net Sales}_{\text{ex-VAT}}$$
  For taxable customer-paid delivery charges $F_{\text{incl}}$ (`0.00` on free shipping):
  $$\text{Delivery Fee Income}_{\text{ex-VAT}} = \text{round}_2\!\left(\frac{F_{\text{incl}}}{1 + r_{\text{vat}}}\right), \quad \text{Output VAT}_{\text{delivery}} = F_{\text{incl}} - \text{Delivery Fee Income}_{\text{ex-VAT}}$$
  *Invariant*: $\text{ex-VAT} + \text{Output VAT} \equiv \text{VAT-inclusive amount}$ identically, eliminating 1-kobo drift. Output VAT is excluded from P&L revenue and reconciled in the VAT Memorandum.
- **Recoverable vs. Non-Recoverable Input VAT Modeling**:
  - **Eligibility & Documentation Assumptions**:
    - *Pre-2026 Legacy VAT Regime (`2024-12-01` to `2025-12-31`)*: Input VAT is recoverable **only** on inventory goods purchased for resale backed by compliant VAT tax invoices (`has_valid_vat_invoice = true`). Input VAT on operating services (courier, rent, software, marketing agencies) and unregistered supplier purchases is **non-recoverable** and included directly inside the underlying expense or inventory asset cost.
    - *Nigeria Tax Act 2025 Regime (`2026-01-01` to `2026-11-30`)*: Input VAT is recoverable on both inventory goods for resale **and** qualifying taxable operating expenses/marketing services directly tied to taxable supplies, provided a valid VAT-compliant tax invoice is recorded (`has_valid_vat_invoice = true`). Expenses lacking compliant VAT documentation (e.g., informal riders/artisans) or VAT-exempt items (payroll, bank interest) carry zero recoverable input VAT, with any embedded non-recoverable VAT kept inside the recognized expense/inventory cost.
  - **Simplified VAT Reconciliation Output**:
    $$\text{Illustrative Net VAT Position} = (\text{Output VAT}_{\text{collected}} - \text{Output VAT}_{\text{refunded}}) - \text{Recoverable Input VAT}$$
    *Scope Disclosure*: `Illustrative Net VAT Position` is a simplified period management reconciliation—not necessarily the final statutory VAT payable balance. Opening VAT credits, prior tax remittances/payments, and other tax-account adjustments are outside v1 scope.
- **Modular Illustrative Tax Engine (`vat-and-tax.ts`)**:
  - **Core Tax Principle**: Accounting `Profit Before Tax (PBT)` is **not** treated as equivalent to a statutory taxable base; Nigerian CIT, Tertiary Education Tax (TET), and Development Levy can each involve distinct statutory tax bases and adjustments (such as capital allowances, disallowable expenses, and loss reliefs). v1 does **not** silently invent statutory tax adjustments.
  - **Modular Replacement Interface**: Tax estimation runs behind a clean interface (`TaxProvisionCalculator`) that receives period management metrics, trailing-12-month annualized operating turnover, `dataset_metadata.assumed_fixed_assets_value` (`₦65,000,000.00`), and the effective-dated `tax_profiles` record—allowing a future statutory tax engine to replace the simplified v1 estimator without changing P&L orchestration or the database schema.
  - **Effective-Dated Regimes (Resolved Dynamically from `tax_profiles`, Never Hardcoded)**:
    1. **Pre-2026 Nigerian Regime (`2024-12-01` – `2025-12-31`)**: Illustrative CITA turnover tiers (`≤ ₦25M`: `0%` CIT & `0%` TET; `> ₦25M – ₦100M`: `20%` CIT + `3%` Tertiary Education Tax; `> ₦100M`: `30%` CIT + `3%` Tertiary Education Tax).
    2. **Nigeria Tax Act 2025 Regime (`2026-01-01` – `2026-11-30`)**: Small-company exemption applies only if annualized turnover `≤ ₦100M` **and** fixed assets `≤ ₦250M` (`0%` CIT & `0%` Development Levy); otherwise **`30%` CIT** + **`4%` Development Levy**. *(A potential `25%` CIT rate is intentionally **not** activated without verifying the relevant Presidential order.)*
  - **Multi-Regime & Threshold Evaluation**: Multi-regime spans (e.g., `All 24 Months` crossing `2025-12-31` → `2026-01-01`) evaluate each monthly/calendar regime slice against its effective-dated `tax_profile` and sum deterministically. Turnover threshold eligibility evaluates against **trailing-12-month / annualized entity turnover** (alongside `assumed_fixed_assets_value = ₦65,000,000.00`), preventing single-month filters from misclassifying an `~₦180M–₦250M` business as small-company exempt.
  - **Simplified Management Estimation & Labeling**: In v1, the modular estimator applies the effective-dated `tax_profile` rates to `max(0, PBT)` as an explicitly labeled **illustrative management estimate** (`Illustrative Tax Provisions (Estimated)`), never represented as statutory tax compliance or a tax filing. Every P&L response returns the applied `tax_profile` metadata and disclosure text.

### 3.3 Moving Weighted Average Cost & Inventory Accounting (`inventory.ts`)
- **Purchase Receipt (`purchase_receipt`)**: Capitalizes stock using cost **net of recoverable input VAT** (plus any non-recoverable VAT); **does not** create an expense entry.
  $$V_{\text{new}} = V_{\text{old}} + (Q_{\text{in}} \times C_{\text{in}}), \quad Q_{\text{new}} = Q_{\text{old}} + Q_{\text{in}}, \quad C_{\text{avg,new}} = \text{round}_4\!\left(\frac{V_{\text{new}}}{Q_{\text{new}}}\right)$$
- **Sale Deduction (`sale_deduction`)**:
  - At order line creation, `unit_cost_snapshot = C_avg,current`.
  - When `Q_old - Q_sold > 0`: `line_cogs = round_2(Q_sold * unit_cost_snapshot)` and $V_{\text{new}} = V_{\text{old}} - \text{line\_cogs}$.
  - When `Q_old - Q_sold == 0` *(final unit leaves inventory)*: `line_cogs = V_old` and $V_{\text{new}} = 0.00$, automatically clearing any accumulated 4-decimal rounding residue so empty stock always values at exactly `₦0.00`.
- **Three Refund Dispositions (`refunds` & `refund_items`)**:
  1. `restocked`:
     - Merchandise refund (`ex-VAT`) reduces `Net Merchandise Sales` on `refund_date_wat`.
     - `return_restock` movement adds `+qty_refunded` at `orig_order_item.unit_cost_snapshot`, increasing inventory value by `cogs_reversed_amount` and updating `moving_avg_cost`:
       $$C_{\text{avg,after}} = \text{round}_4\!\left(\frac{V_{\text{old}} + (Q_{\text{ret}} \times C_{\text{snapshot}})}{Q_{\text{old}} + Q_{\text{ret}}}\right)$$
     - Period `COGS` decreases by `cogs_reversed_amount` on `refund_date_wat`.
  2. `damaged_non_restock`:
     - Merchandise refund (`ex-VAT`) reduces `Net Merchandise Sales` on `refund_date_wat`.
     - `on_hand_qty` is **not** restored; original `COGS` is **not** reversed; **zero** second `Inventory Write-off` expense is created for those returned units (preventing double-counting), while `damaged_cost_memo` records the unrecovered cost purely as an analytical memo.
  3. `goodwill_partial`:
     - Merchandise refund (`ex-VAT`) reduces `Net Merchandise Sales` on `refund_date_wat`.
     - Zero inventory movement and zero COGS reversal.
- **Separate Warehouse Stock Write-Offs (`warehouse_writeoff`)**:
  - Reserved solely for previously capitalized unsold inventory written down or disposed of (`inventory_movements.movement_type = 'warehouse_writeoff'`, paired 1:1 with `operating_expenses` under `pnl_group = 'inventory_writeoff'`).
- **Deterministic Stock Alerts & Days of Cover**:
  - `trailing_daily_velocity = units_sold_last_30d / 30`
  - `days_of_cover = on_hand_qty / trailing_daily_velocity` *(or `Infinity` / `"No recent sales"` if velocity = 0)*
  - Alert classifications: `OUT_OF_STOCK` (`on_hand_qty = 0`), `LOW_STOCK` (`0 < on_hand_qty <= reorder_point`), `SLOW_MOVING` (`on_hand_qty > 0` and zero sales in 60+ days or `days_of_cover > 180`), `HIGH_RETURN_RISK` (`return_rate >= category_threshold`).

### 3.4 Canonical P&L Builder & Anti-Double-Counting Guarantees (`pnl.ts`)

Each P&L line reads from **one unambiguous canonical source** so double-counting is structurally prevented:

| P&L Line | Canonical Source & Sign |
|---|---|
| **Gross Merchandise Sales** | `SUM(order_items.line_gross_ex_vat)` by `orders.order_date_wat` (`+`) |
| **Discounts** | `SUM(order_items.line_discount_ex_vat)` by `orders.order_date_wat` (`-`) |
| **Merchandise Returns and Refunds** | `SUM(refund_items.line_refund_ex_vat)` by `refunds.refund_date_wat` (`-`) |
| **Net Merchandise Sales** | `Gross Merchandise Sales - Discounts - Merchandise Returns and Refunds` |
| **Cost of Goods Sold (COGS)** | `SUM(order_items.line_cogs_total)` by `order_date_wat` minus `SUM(refund_items.cogs_reversed_amount)` (`restocked` only) by `refund_date_wat` (`-`) |
| **Merchandise Gross Profit** | `Net Merchandise Sales - COGS` *(merchandise-only; Margin % = `Merchandise Gross Profit / Net Merchandise Sales`)* |
| **Delivery Fee Income** | `SUM(orders.delivery_fee_ex_vat)` by `order_date_wat` minus `SUM(refunds.delivery_fee_refund_ex_vat)` by `refund_date_wat` (`+`) *(ordinary operating revenue above EBIT; ₦0 on free shipping)* |
| **OpEx: Marketing and Advertising** | `SUM(marketing_spend_daily.spend_amount)` by `spend_date` (`-`) *(excl. recoverable input VAT; never duplicated in `operating_expenses`)* |
| **OpEx: Fulfillment and Courier** | `SUM(operating_expenses.amount_recognized)` where `pnl_group = 'fulfillment_courier'` (`-`) |
| **OpEx: Payment Processing Fees** | `SUM(orders.payment_gateway_fee)` by `order_date_wat` minus `SUM(refunds.payment_fee_reversed)` by `refund_date_wat` (`-`) *(never duplicated in `operating_expenses`)* |
| **OpEx: Payroll and Operations** | `SUM(operating_expenses.amount_recognized)` where `pnl_group = 'payroll_operations'` (`-`) |
| **OpEx: Rent and Utilities** | `SUM(operating_expenses.amount_recognized)` where `pnl_group = 'rent_utilities'` (`-`) |
| **OpEx: Software and Platform** | `SUM(operating_expenses.amount_recognized)` where `pnl_group = 'software_platform'` (`-`) |
| **OpEx: Inventory Write-offs** | `SUM(operating_expenses.amount_recognized)` where `pnl_group = 'inventory_writeoff'` (`-`) *(previously capitalized stock write-downs only; never damaged returns)* |
| **Operating Profit (EBIT)** | `Merchandise Gross Profit + Delivery Fee Income - Total Operating Expenses` *(Operating Margin % = `EBIT / (Net Merchandise Sales + Delivery Fee Income)`)* |
| **Other Non-operating Income** | `SUM(non_operating_entries.amount)` where `entry_type = 'other_income'` (`+`) |
| **Finance Costs** | `SUM(non_operating_entries.amount)` where `entry_type = 'finance_cost'` (`-`) |
| **Profit Before Tax (PBT)** | `Operating Profit (EBIT) + Other Non-operating Income - Finance Costs` |
| **Illustrative Tax Provisions (Estimated)** | Computed via modular `TaxProvisionCalculator` over effective-dated `tax_profiles` (`Illustrative CIT + Illustrative Development Levy / pre-2026 TET`; not statutory tax compliance) (`-`) |
| **Net Profit After Tax** | `Profit Before Tax - Illustrative Tax Provisions (Estimated)` *(Net Margin % = `Net Profit After Tax / (Net Merchandise Sales + Delivery Fee Income)`)* |

---

## 4. Controlled Google Gemini AI Architecture (`src/lib/ai/`)

### 4.1 Model Resolution (`ai-models.ts`)
- Environment variables (server-only):
  - `GEMINI_API_KEY`: Google AI Studio API key (required for live AI features).
  - `GEMINI_MODEL`: Primary configurable model identifier (required when AI is enabled; never hardcoded inside application logic).
  - `GEMINI_FALLBACK_MODEL`: Optional fallback model if primary returns transient availability/rate errors.
- No model selector is exposed in the UI.

### 4.2 Validated Read-Only Tool Registry (`tools.ts`)
Gemini executes **function calling** using `@google/genai` strictly against these read-only tools. Every argument passes Zod validation and automatic clamping to `[dataset_earliest_date, dataset_as_of_date]`:

1. `get_dataset_context()`: Returns `as_of_date`, `earliest_date`, currency (`NGN`), timezone (`Africa/Lagos`), category list, marketing channel list, and active tax profile metadata.
2. `get_business_overview({ start_date, end_date, compare_mode })`: Returns top KPIs, comparison deltas, and top drivers.
3. `get_profit_and_loss({ start_date, end_date, granularity, compare_mode })`: Returns canonical P&L statement rows, subtotals, VAT memo, and tax profile context.
4. `get_sales_analytics({ start_date, end_date, granularity, group_by })`: Returns gross-to-net bridge, delivery fee vs. courier economics, order counts/AOV, new vs. returning split, and state breakdown.
5. `get_product_inventory_intelligence({ start_date, end_date, category_slug, stock_status, sort_by, limit })`: Bounded (`limit <= 25`) SKU/category performance, margin, return disposition counts, WAC valuation, and stock alerts.
6. `get_marketing_performance({ start_date, end_date, channel_slug, sort_by, limit })`: Bounded channel/campaign attribution, spend, net revenue, ROAS, CPA, and attributed gross margin.
7. `get_risk_and_attention_signals({ start_date, end_date })`: Returns deterministic alerts (margin drops, high-return SKUs, stockouts, deadstock capital, unprofitable campaigns).

### 4.3 Orchestration, Grounding & Provenance (`orchestrator.ts`)
- **System Prompt Contract**:
  - Instructs Gemini that it is MONARCH MENSWEAR's financial analyst; it must retrieve data exclusively through provided tools, cite retrieved NGN figures and period bounds faithfully, never perform speculative math to invent unreported numbers, and clearly state limitations if asked for predictions, write operations, or out-of-dataset metrics.
  - Automatically injects active dataset `as_of_date` and contextual dashboard state (when invoked via `"Explain this"`).
- **Loop Bounds**: Maximum `4` function-calling rounds and `8` total tool calls per turn; tool outputs serialized cleanly with explicit units (`NGN`, `%`, `units`).
- **Provenance Logging**: Every tool invocation stores `tool_name`, `validated_args_json`, `result_payload_json`, `execution_ms`, and `succeeded` in `ai_tool_calls`, linked to the assistant message in `ai_messages` and displayed interactively in the UI.

### 4.4 Public Demo Safeguards (`session.ts`, `rate-limit.ts`)
- **Anonymous Session Isolation**:
  - Server middleware/route generates an opaque `session_id`, signs it via HMAC-SHA256 (`SESSION_SIGNING_SECRET`), and stores it in an `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie.
  - `ai_sessions`, `ai_messages`, and `ai_tool_calls` are locked down with RLS disabled for `anon` and queried strictly by server-side `SUPABASE_SERVICE_ROLE_KEY` filtered on verified `session_id`.
- **Anti-Abuse Controls**:
  - **Configurable PostgreSQL Sliding-Window Rate Limiting**: Atomic database counter keyed on `SHA-256(client_ip + IP_HASH_SALT)` and `session_id` (env-configurable defaults: `15 req/hr/session`, `40 req/day/session`, `60 req/hr/IP`, `200 req/day/IP`).
  - **Payload & Turn Caps**: Max `1,200` characters per user message, max `20` turns per session, and bounded `maxOutputTokens` passed to Gemini.
  - **Explain-This Response Caching / Guard**: Contextual preset triggers use structured deterministic prompts and concise output caps; repeat identical contextual clicks within a session can reuse cached explanations.
  - **Graceful Fallback**: When `GEMINI_API_KEY` is missing, rate limit is exceeded (`429`), or Gemini errors (`503`/timeout), the API returns structured status codes and the UI displays an informative banner with retry guidance and direct links to the deterministic dashboard/P&L view.

---

## 5. Synthetic Data Seeding Architecture (`supabase/seed/`)

- **Deterministic PRNG**: Uses a fixed seed (`seed_version = 'monarch-v1-24m'`) covering **`2024-12-01` through `2026-11-30`** (24 complete calendar months, `as_of_date = 2026-11-30`) so database resets produce identical metrics, charts, and inventory states.
- **Target Dataset Scale & Economics**:
  - ~`50` products, `120` SKU variants across the 7 categories, `500` customers, `5,000` orders, `8,000–10,000` order items, **`9,500–11,500` inventory movements** (strict `1:1` `sale_deduction` per sold `order_item` alongside receipts, restocked returns, and warehouse write-offs—never batched), `300–500` operating expense entries, `15–20` marketing campaigns, `assumed_fixed_assets_value = ₦65,000,000.00`, and ~`₦180M–₦250M` annual turnover.
- **24-Month Realism & Supplier VAT-Invoice Mix**:
  - **Seasonality**: Elevated sales around Nov–Dec festive peak, religious/cultural occasions (Eid, wedding season), and mid-year clearance promotions.
  - **Supply-Side Cost Drift**: Periodic restock purchase receipts at varying unit costs reflecting realistic Nigerian fabric/import cost pressure over 24 months, exercising Moving Weighted Average Cost accurately.
  - **Category & Size Realism**: Realistic variant size distributions (higher volume in `M`/`L`/`XL`, realistic waist/shoe sizing) and category-specific return profiles (e.g., higher sizing returns on Shoes/Trousers/Jackets vs. lower returns on Accessories).
  - **Varied Supplier & VAT Invoice Profile** *(ensuring authentic recoverable and non-recoverable input VAT examples)*:
    - *Established inventory suppliers*: generally valid VAT-compliant tax invoices.
    - *Registered logistics providers*: mixture of valid and non-qualifying documentation.
    - *Informal riders & local artisans*: generally no valid VAT invoices.
    - *Registered software providers*: valid VAT invoices where applicable.
    - *Marketing agencies*: mixture of valid and non-qualifying documentation.
    - *Payroll & VAT-exempt items*: zero recoverable input VAT.
  - **Full Accounting Generation**: Every order writes `orders` + `order_items` (with `unit_cost_snapshot`) + `inventory_movements` (`sale_deduction`, 1:1 per `order_item`) + payment gateway fee; every refund writes `refunds` + `refund_items` + `inventory_movements` (`return_restock` when restocked); daily paid ad spend writes `marketing_spend_daily`; operating overhead/courier/non-operating entries populate `operating_expenses` and `non_operating_entries`; `inventory_receipts` + `inventory_receipt_items` capture capitalized purchases and supplier VAT invoice documentation.
- **Automated Post-Seed Reconciliation**: Immediately verifies inventory quantity sums, valuation balances, VAT ex-VAT reconciliation, zero negative stock, and zero orphaned FKs before marking seed healthy.

---

## 6. Export & Print Reporting Architecture

- **CSV (`/api/exports/pnl/csv`)**: Generated server-side directly from `src/lib/finance/pnl.ts` output with UTF-8 BOM, ISO period metadata header, and full decimal accuracy.
- **Excel (`/api/exports/pnl/xlsx`)**: Generated server-side using a lightweight workbook library (`exceljs` or `xlsx`) with true numeric cells, NGN number format strings (`₦#,##0.00`), Summary P&L sheet, Period Breakdown sheet, and Tax/VAT Disclosure sheet.
- **PDF-Ready Print View (`/reports/pnl/print`)**: Server-rendered route mirroring active query parameters (`start_date`, `end_date`, `granularity`, `compare_mode`), formatted with `@media print` CSS (`@page { size: A4; margin: 14mm; }`, `break-inside: avoid` on statement sections, hidden UI chrome, explicit print button triggering `window.print()`).

---

## 7. Security, Deployment & Testing Strategy

### 7.1 Environment Variables
| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Server | Read-only access via Next.js server services to public synthetic BI tables |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | AI session persistence, provenance logging, rate-limit counters |
| `GEMINI_API_KEY` | Server-only | Google AI Studio authentication |
| `GEMINI_MODEL` | Server-only | Primary Gemini model ID |
| `GEMINI_FALLBACK_MODEL` | Server-only *(optional)* | Secondary fallback Gemini model ID |
| `SESSION_SIGNING_SECRET` | Server-only | HMAC signing secret for anonymous AI session cookie |
| `IP_HASH_SALT` | Server-only | Salt for non-reversible IP hashing in rate limiter |
| `AI_RATE_LIMIT_*` | Server-only *(optional)* | Override default rate-limit windows (`15/hr/sess`, `40/day/sess`, `60/hr/ip`, `200/day/ip`, `20` turns, `1200` chars) |

### 7.2 Verification Strategy (Incremental Milestones)
- **Unit Tests (`Vitest`)**: Test `precision.ts`, VAT extraction invariant, Moving Weighted Average Cost (purchases, partial/full depletion residual clearing, restocked vs. damaged vs. goodwill returns), P&L subtotals, tax profile logic, ROAS/CPA edge cases (zero spend, zero orders), and Zod AI tool argument clamping.
- **Database & Seed Reconciliation Tests**: SQL/TypeScript assertions verifying ledger parity across `orders`, `order_items`, `refunds`, `inventory_movements`, `operating_expenses`, and P&L output.
- **AI Contract & Safeguard Tests**: Mocked `@google/genai` multi-turn tool-calling tests verifying schema rejection of invalid parameters, provenance row persistence, session isolation (`Session A` cannot read `Session B`), and `429` rate-limit enforcement.
- **UI & Print Verification**: Verify matching values across Overview KPIs, P&L statement, CSV/XLSX outputs, `/reports/pnl/print`, and AI provenance drawer.

---

## 8. Finalized Technical Baseline

All architectural choices are finalized with zero remaining blocking ambiguities: central `ROUND_HALF_UP` rounding, PostgreSQL sliding-window rate limits (`15/hr/session`, `40/day/session`, `60/hr/IP`, `200/day/IP`, `20` turns, `1,200` chars), server-mediated `anon` RLS read access + server-only `service_role` AI/rate-limit tables, `1:1` per-order-item `inventory_movements` (`~9,500–11,500` rows), `₦65,000,000.00` fixed-assets anchor, varied VAT invoice mix, modular illustrative tax provisions, and `Illustrative Net VAT Position` simplified management reconciliation.
