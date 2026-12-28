# MONARCH Intelligence — Product Requirements Document (PRD)

## 1. Overview & Access Model

### 1.1 Product Summary
MONARCH Intelligence is a Next.js + Supabase PostgreSQL business intelligence and financial reporting platform for **MONARCH MENSWEAR**, a contemporary premium B2C online men's fashion retailer operating in Nigeria (`NGN`). It combines deterministic management accounting, operational inventory and marketing intelligence, and a grounded Google Gemini AI Business Analyst.

### 1.2 Access & Demo Mode
- **Public Read-Only Portfolio Demo**: All analytical dashboards, product/inventory tables, marketing reports, and P&L statements are publicly viewable without login or complex role-based permissions. All browser data reads route through Next.js server-side application services (never unrestricted client table mutations).
- **No Data Mutation UI**: Business data is preloaded from deterministic synthetic seed data (`2024-12-01` through `2026-11-30`); there is no administrative order generator, assumption editor, or simulation form.
- **Session-Isolated AI Experience**: Each browser visitor receives an anonymous signed `HttpOnly` session for interacting with the Gemini AI Business Analyst so conversation threads and tool-call provenance remain isolated per reviewer session.

---

## 2. Global Controls, Time Anchoring & Formatting Conventions

### 2.1 Dataset Time Anchor (`as_of_date`)
- Relative reporting filters anchor to the dataset's maximum seeded reporting date (`dataset_metadata.as_of_date = 2026-11-30`, covering 24 complete calendar months from `2024-12-01` through `2026-11-30`) rather than wall-clock `NOW()`, ensuring the application renders consistent, active periods regardless of when reviewers open the deployed site.
- A persistent header indicator displays: **`Data as of 2026-11-30 · Currency: NGN (₦) · Timezone: WAT (UTC+1)`**.

### 2.2 Global Date, Granularity & Comparison Controls
Available persistently on Overview, Sales, Marketing, and P&L views (adapted where point-in-time inventory applies):

| Control | Supported Values | Rules & Behavior |
|---|---|---|
| **Period Presets** | `Latest Month` *(default)*, `Last 30 Days`, `QTD`, `YTD`, `Last 12 Months`, `All 24 Months`, `Custom Range` | **Default**: `Latest Complete Calendar Month` (`2026-11-01` to `2026-11-30`). All presets clamp within `[2024-12-01, 2026-11-30]`. |
| **Time Granularity** | `Daily`, `Weekly`, `Monthly`, `Quarterly` | Controls time-series chart bucketing and multi-period statement columns. Invalid combinations (e.g., `Quarterly` on a 7-day range) gracefully show 1 partial bucket with a clear partial-period notice. |
| **Comparison Mode** | `Previous Period (PoP)`, `Previous Year (YoY)`, `None` | `YoY` is enabled only when `[start - 1 year, end - 1 year]` falls within the 24-month historical dataset (`2024-12-01` to `2026-11-30`); otherwise disabled with tooltip `"Requires 12+ months prior baseline"`. |

### 2.3 Incomplete Period Handling
- When a selected calendar month, quarter, or year ends at `as_of_date` prior to the natural calendar end of that period (or when a custom range ends mid-period):
  - Display a visible **`Incomplete Period (through <as_of_date>)`** badge.
  - When comparing an incomplete MTD/QTD/YTD period against `Previous Period` or `Previous Year`, compare against the **equivalent elapsed day span** (e.g., `Dec 1–15` vs. `Nov 1–15` or `Dec 1–15 prior year`) and label the comparison basis explicitly so pacing is never distorted by comparing 15 days against 30 days.

### 2.4 Currency & Number Formatting
- Primary currency: **Nigerian Naira (`₦`)**, formatted with `en-NG` grouping (e.g., `₦14,820,500.00`).
- Summary KPI cards and chart axes may display compact notation (e.g., `₦14.8M`) **only** when full exact figures (`₦14,820,500.00`) appear in hover tooltips, detail tables, and P&L statements.
- Percentages display 1–2 decimal places consistently (e.g., `42.5%` margin, `+12.4%` variance); negative currency variances render clearly in parentheses or minus-prefixed format with semantic color plus explicit sign/icon (never color alone).

---

## 3. Core Functional Modules

### Module 1: Business Overview Dashboard (`/`)

**Owner Questions Addressed**: *How is my business performing? How much money am I actually making? What is putting my profitability at risk? What should I pay attention to next?*

#### Functional Requirements
1. **Top KPI Strip** (with comparison delta vs. selected baseline + `"Explain this"` trigger):
   - **Net Merchandise Sales** *(ex-VAT, net of discounts and refunds)*
   - **Merchandise Gross Profit** & **Merchandise Gross Margin %** *(strictly merchandise-only: `Merchandise Gross Profit / Net Merchandise Sales`)*
   - **Operating Profit (EBIT)** & **Operating Margin %** *(`EBIT = Merchandise Gross Profit + Delivery Fee Income − Operating Expenses`; `Operating Margin % = EBIT / Total Operating Revenue` where `Total Operating Revenue = Net Merchandise Sales + Delivery Fee Income`)*
   - **Net Profit After Tax** & **Net Margin %** *(`Net Profit After Tax / Total Operating Revenue`)*
   - **Total Orders** & **Net Average Order Value (AOV)**
   - **Inventory Asset Valuation** *(point-in-time as of period end / `as_of_date`)*
2. **Primary Visualizations (Recharts)**:
   - **Revenue vs. Profitability Trend**: Multi-series chart over selected granularity (`Net Merchandise Sales`, `Merchandise Gross Profit`, `Operating Profit (EBIT)`, `Net Profit After Tax`).
   - **P&L Margin Bridge / Waterfall**: Visual breakdown from `Gross Merchandise Sales` → `Discounts` → `Returns & Refunds` → `COGS` → `Merchandise Gross Profit` → `Delivery Fee Income` → `Operating Expenses` → `Operating Profit (EBIT)` → `Other Non-operating Income` / `Finance Costs` / `Tax` → `Net Profit After Tax`.
   - **Category Mix & Margin Contribution**: Revenue and Merchandise Gross Margin % across the 7 men's fashion categories.
3. **Deterministic Risk & Attention Signals Panel** *(answers Questions 5 & 6 without AI guesswork)*:
   - Surfaces top prioritized deterministic alerts for the active window, each linking directly to the relevant module and carrying an `"Explain with AI"` button:
     - **Margin Compression Alerts**: Categories/periods where Gross Margin or Operating Margin dropped beyond threshold vs. prior baseline.
     - **High-Return SKU Warnings**: SKUs exceeding return-rate threshold or high damaged-return cost leakage.
     - **Inventory Risk Alerts**: Out-of-stock top sellers and slow-moving/deadstock inventory capital traps.
     - **Unprofitable Marketing Spend**: Active paid campaigns with ROAS below breakeven contribution threshold.

---

### Module 2: Sales & Revenue Analytics (`/sales`)

**Owner Questions Addressed**: *How is sales volume trending? How much revenue is lost to discounts and refunds? Are delivery fees covering courier costs?*

#### Functional Requirements
1. **Gross-to-Net Revenue Waterfall & Breakdown**:
   - Displays `Gross Merchandise Sales (ex-VAT)`, `Discounts (ex-VAT)`, `Merchandise Returns & Refunds (ex-VAT)`, and resulting `Net Merchandise Sales (ex-VAT)` alongside `Output VAT Collected (Pass-through Disclosure covering Merchandise & Taxable Delivery)`.
2. **Order-Date vs. Refund-Date Transparency**:
   - Financial trend views strictly plot refunds on **`refund_date_wat`** (matching the P&L).
   - A dedicated **Order Cohort Refund Rate** indicator clearly labels returns linked back to **`order_date_wat`** so operators can distinguish "cash refund hit this month" from "orders placed this month that later returned."
3. **Delivery Economics Comparison**:
   - Side-by-side comparison of **Delivery Fee Income (ex-VAT, net of refunded delivery charges)** vs. **Fulfillment & Courier Expenses**, including free-shipping order share % (₦0 delivery fee income with courier cost still expensed) and net delivery recovery/subsidy (`₦`).
4. **Order Composition & Geographic Distribution**:
   - **Orders & AOV Trend**: Paid order volume and AOV (`Gross Merchandise Sales / Paid Orders` and `Net Merchandise Sales / Paid Orders`).
   - **New vs. Returning Order Share**: Lightweight split (`% of orders` and `% of net sales` from first-time vs. repeat customers)—explicitly excluding cohort retention grids or predictive LTV.
   - **Nigerian Regional Breakdown**: Top states (e.g., Lagos, Abuja FCT, Rivers, Oyo, Kano, Others) ranked by Orders, Net Merchandise Sales, and Delivery Recovery vs. Courier Cost.
5. **Recent Orders & Refunds Drill-Down Table**:
   - Paginated/filterable read-only ledger slice showing order number, date, attribution channel, category mix, ex-VAT sales, discount, delivery fee, payment fee, VAT, and refund status/disposition.

---

### Module 3: Product & Inventory Intelligence (`/products`)

**Owner Questions Addressed**: *Which products are performing well or poorly? Where is cash trapped in stock? Which sizes or categories are causing returns or stockouts?*

#### Functional Requirements
1. **Category Performance Rollup** across all 7 categories (`Shirts`, `Trousers`, `Chinos`, `Jackets`, `Traditional Outfits`, `Shoes`, `Accessories`):
   - Units Sold, Gross Sales, Discounts, Refunds, Net Merchandise Sales, Historical COGS, Merchandise Gross Profit (`₦`), Merchandise Gross Margin (`%`), Return Rate (`%`), and Current Inventory Valuation (`₦`).
2. **SKU / Variant Performance & Inventory Table**:
   - Filterable by Category, Size, Color, Collection/Season, and Stock Alert Status; sortable by Net Sales, Merchandise Gross Profit, Margin %, Return Rate %, Units Sold, On-Hand Qty, and Inventory Value.
   - Displays:
     - Variant metadata (`SKU`, `Product Name`, `Category`, `Size`, `Color`, `Retail Price VAT-Incl`)
     - Period Sales (`Units Sold`, `Net Sales`, `COGS`, `Merchandise Gross Profit`, `Margin %`)
     - Refund Breakdown (`Restocked Units`, `Damaged/Non-Restocked Units` *(non-restocked COGS retained without double-counting)*, `Goodwill Refunds`, `Return Rate %`)
     - Current Inventory (`On-Hand Qty`, `Moving Weighted Average Cost` *(net of recoverable input VAT)*, `Inventory Valuation`, `Reorder Point`, `Days of Inventory Cover`)
3. **Deterministic Stock & Profitability Alerts**:
   - **`Out of Stock`**: `on_hand_qty = 0` (prioritized by recent 30/90-day velocity).
   - **`Low Stock / Reorder`**: `0 < on_hand_qty <= reorder_point`.
   - **`Slow-Moving / Deadstock`**: `on_hand_qty > 0` with zero sales in trailing 60+ days (or `Days of Cover > 180`), surfacing tied-up inventory valuation (`₦`).
   - **`High Return Drag`**: Variant return rate above category benchmark or elevated damaged/non-restock rate.
4. **SKU Stock Movement History Drawer**:
   - Clicking any variant opens a chronological movement ledger (`initial_stock`, `purchase_receipt`, `sale_deduction`, `return_restock`, `warehouse_writeoff`, `stock_adjustment`) showing `qty_delta`, `unit_cost_applied`, `moving_avg_cost_after`, and reference ID—proving capitalized inventory accounting rather than expensing purchases (and confirming warehouse write-offs apply strictly to previously capitalized stock).

---

### Module 4: Marketing Performance Analytics (`/marketing`)

**Owner Questions Addressed**: *Where is my marketing money going? Which channels and campaigns generate profitable revenue under our attribution model?*

#### Functional Requirements
1. **Attribution Model Banner (Mandatory Clarity)**:
   - Prominently labels all attribution metrics as **Deterministic Single-Touch Last-Click Attribution** (`1 order → ≤ 1 channel & optional 1 campaign`), clarifying it is a reporting convention rather than causal proof and never double-counts revenue across campaigns.
2. **Marketing KPI Summary**:
   - Total Paid Ad Spend, Attributed Paid Revenue (Net), Blended ROAS (`Total Net Merchandise Sales / Total Ad Spend`), Paid ROAS (`Paid Net Revenue / Total Ad Spend`), Paid Orders, Blended & Paid CPA, and **Contribution After COGS & Ad Spend** (`Attributed Merchandise Gross Profit - Ad Spend`).
3. **Channel Performance Table & Trend Chart**:
   - Breaks down paid channels (e.g., Instagram/Meta Ads, TikTok Ads, Google Search, Influencer Partnerships) alongside **Organic & Direct** (`₦0` ad spend) so 100% of orders reconcile cleanly.
   - Displays Spend, Impressions, Clicks, CTR, CPC, Attributed Orders, Gross & Net Attributed Sales, ROAS, CPA, and Attributed Merchandise Gross Margin (`₦` and `%`).
4. **Campaign Drill-Down Table**:
   - Filterable by channel and campaign status; highlights campaigns whose ROAS fails to cover product COGS + payment/fulfillment drag.

---

### Module 5: Automated Profit & Loss (P&L) & Financial Reporting (`/reports/pnl`)

**Owner Questions Addressed**: *How much money am I actually making? Where is every naira going? Can I export clean statements for review?*

#### Functional Requirements
1. **Standardized Full Operating P&L Hierarchy**:
   Must render deterministically in the exact structure below across `Daily`, `Weekly`, `Monthly`, and `Quarterly` column layouts (defaulting to `Latest Complete Calendar Month` with comparison or monthly columns):
   - **Gross Merchandise Sales** *(ex-VAT)*
   - **Less: Discounts** *(ex-VAT)*
   - **Less: Merchandise Returns and Refunds** *(ex-VAT, by refund transaction date)*
   - **= Net Merchandise Sales**
   - **Less: Cost of Goods Sold (COGS)** *(historical cost snapshot at sale, net of restocked-return COGS reversals; damaged/non-restocked returns keep their original COGS without a second write-off charge)*
   - **= Merchandise Gross Profit** *(merchandise-only; with Merchandise Gross Margin % = `Merchandise Gross Profit / Net Merchandise Sales`)*
   - **Add: Delivery Fee Income** *(presented separately from merchandise sales and above EBIT as ordinary operating revenue; ex-VAT, net of delivery fee refunds; `₦0` on free shipping)*
   - **Less: Operating Expenses**:
     - Marketing and Advertising *(excl. recoverable input VAT; incl. any non-recoverable VAT)*
     - Fulfillment and Courier *(excl. recoverable input VAT; incl. any non-recoverable VAT)*
     - Payment Processing Fees *(net of actual fee reversals)*
     - Payroll and Operations
     - Rent and Utilities *(excl. recoverable input VAT; incl. any non-recoverable VAT)*
     - Software and Platform *(excl. recoverable input VAT; incl. any non-recoverable VAT)*
     - Inventory Write-offs *(solely for previously capitalized inventory written down or disposed of; never duplicates damaged-return COGS)*
   - **= Operating Profit (EBIT)** *(`Merchandise Gross Profit + Delivery Fee Income − Total Operating Expenses`; Operating Margin % = `EBIT / (Net Merchandise Sales + Delivery Fee Income)`)*
   - **Add: Other Non-operating Income**
   - **Less: Finance Costs**
   - **= Profit Before Tax (PBT)**
   - **Less: Illustrative Tax Provisions (Estimated)** *(sub-itemized into `Illustrative Corporate Income Tax` and `Illustrative Development Levy / Pre-2026 Tertiary Education Tax`, resolved deterministically via effective-dated `tax_profiles` using a simplified illustrative management methodology)*
   - **= Net Profit After Tax** *(with Net Margin % = `Net Profit After Tax / (Net Merchandise Sales + Delivery Fee Income)`)*
2. **Tax & VAT Methodology Disclosure Panel**:
   - Clearly displays the active effective-dated `tax_profile` for the reporting period (`Pre-2026 CITA/VATA Regime` vs. `Nigeria Tax Act 2025 Regime` from `2026-01-01`, including small-company turnover/fixed-asset thresholds with `assumed_fixed_assets_value = ₦65,000,000.00`, `CIT Rate`, `Development Levy / TET Rate`, and input-VAT recovery eligibility notes).
   - Displays a simplified **VAT Reconciliation Memorandum** showing `Output VAT Collected (Merchandise + Taxable Delivery)`, `Less: Output VAT Reversed on Refunds`, `Less: Recoverable Input VAT (Inventory + Eligible Services)`, `= Illustrative Net VAT Position`, plus a separate non-additive memo of `Non-Recoverable VAT Included in Costs/Expenses`.
   - Explicitly discloses:
     1. *"Illustrative management P&L and simplified tax estimation prepared from synthetic operational records. Accounting Profit Before Tax is not equivalent to statutory assessable profit for CIT, TET, or Development Levy; this report is not statutory tax compliance or a tax filing."*
     2. *"Illustrative Net VAT Position is a simplified period reconciliation (`Output VAT Collected − Output VAT Reversed − Recoverable Input VAT`), not a final statutory VAT payable balance; opening VAT credits, payments, and tax-account adjustments are outside v1 scope."*
3. **Exports & Print-Ready Reporting**:
   - **CSV Export**: UTF-8 BOM-safe CSV download preserving exact numeric precision and active period/comparison metadata.
   - **Excel Export (`.xlsx`)**: Clean multi-section workbook (Summary P&L + Monthly Breakdown + Tax/VAT Memo) with numeric cell types (not strings) so spreadsheet formulas work naturally.
   - **PDF-Ready Print Route (`/reports/pnl/print`)**: Dedicated clean print layout using CSS `@media print` rules (portrait/landscape safe pagination, monochrome-friendly borders, dataset `as_of_date`, tax disclosure footer) invoked via browser `Print / Save as PDF`—no headless Chromium required.

---

### Module 6: MONARCH AI Business Analyst (`/analyst` + Contextual Drawer)

**Owner Questions Addressed**: *Why did this number move? Which risks matter most right now? Give me an executive summary grounded in real figures.*

#### Functional Requirements
1. **Two Entry Points**:
   - **Dedicated Analyst Workspace (`/analyst`)**: Conversational multi-turn interface with starter prompts tailored to the 6 core owner questions.
   - **Contextual `"Explain this"` Actions**: Available on Overview KPIs, Risk Alerts, P&L rows, and Product/Marketing anomaly views; opens a slide-over drawer pre-seeded with the active route, date range, comparison mode, and metric context.
2. **Read-Only Tool-Calling & Grounding Contract**:
   - Gemini interacts exclusively via validated read-only backend functions (`get_business_overview`, `get_profit_and_loss`, `get_sales_analytics`, `get_product_inventory_intelligence`, `get_marketing_performance`, `get_risk_signals`, `get_dataset_context`).
   - Gemini must **never** perform independent financial arithmetic to invent totals; any ratio or figure stated must match tool output.
   - If asked to perform write actions, modify assumptions, run arbitrary SQL, or speculate without supporting retrieved data, Gemini must clearly state the boundary.
3. **Tool-Call Provenance Inspector**:
   - Every assistant response includes an expandable **"Sources & Tool Calls"** disclosure displaying each backend function invoked, exact validated arguments (dates, filters), execution latency, and key returned figures so reviewers can verify provenance directly against the dashboards.
4. **Public Demo Safeguards & Graceful Degradation**:
   - Server-side `GEMINI_API_KEY`, `GEMINI_MODEL`, and optional `GEMINI_FALLBACK_MODEL` (no user-facing model selector).
   - Configurable PostgreSQL sliding-window rate limiting with defaults: `15 requests/hour/session`, `40 requests/day/session`, `60 requests/hour/IP`, `200 requests/day/IP`, max `20 turns/session`, max `1,200 characters/message`, and a server-side tool-loop cap.
   - When rate limits trigger or Gemini is unavailable, render a clear, informative fallback message (showing remaining cooldown or deterministic link to the underlying report) without crashing the UI.

---

## 4. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Financial Integrity** | Zero floating-point drift; identical results across UI cards, Recharts tooltips, P&L table, CSV/XLSX/Print exports, and AI tool calls. |
| **Performance** | Standard dashboard & P&L routes load server-rendered initial views in `< 1.5s` on warm Vercel + Supabase instances; Recharts animations remain smooth on 24-month daily/monthly series. |
| **Security & Privacy** | Public synthetic business data is read-only; no PII stored in `customers` or `ai_sessions`; signed `HttpOnly` session cookies; zero client exposure of `GEMINI_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY`. |
| **Accessibility & UI** | Built with shadcn/ui + Tailwind CSS; keyboard-navigable controls, accessible contrast, tabular numerals (`tabular-nums`) for all financial tables, and explicit +/- signs alongside color indicators. |
| **Testability** | Deterministic unit test coverage for all accounting formulas, VAT extraction, Moving Weighted Average Cost, refund dispositions, and P&L reconciliation invariants. |

---

## 5. Incremental Delivery Milestones (Rule 10 Verification Gates)

1. **Milestone 0 — Documentation & Contract Sign-Off**: Finalize the 4 `docs/` files and settle open accounting/implementation questions.
2. **Milestone 1 — Database Schema & Deterministic Synthetic Seed**: Apply Supabase migrations, run deterministic 24-month seed script, and pass SQL + TS post-seed accounting reconciliation tests.
3. **Milestone 2 — Deterministic Finance & BI Engine (`src/lib/finance/`)**: Implement `decimal.js` P&L, VAT, inventory WAC/alerts, marketing ROAS, and risk-signal services with comprehensive unit & edge-case tests.
4. **Milestone 3 — Core Dashboards & Exports**: Build Overview, Sales, Product/Inventory, Marketing, and P&L UI + CSV/XLSX/Print routes, verifying visual and numeric parity against the finance engine.
5. **Milestone 4 — Controlled Gemini AI Business Analyst**: Implement Zod-validated read-only tools, Gemini orchestration, session-isolated provenance persistence, rate limiting, and `"Explain this"` drawers; verify with integration tests.
6. **Milestone 5 — Hardening & Vercel Deployment Verification**: End-to-end verification, responsive/print QA, rate-limit & failure-mode testing, and production deployment check.

---

## 6. Approved Baseline Assumptions & Explicitly Deferred Scope

All product, accounting, tax-regime, rounding, rate-limit, and access-control decisions are finalized:

1. **Per-Order-Item Inventory Traceability (`~9,500–11,500` Rows)**:
   - Every sold `order_item` records an individual `sale_deduction` entry in `inventory_movements` (`1:1` traceability), preserving historical cost snapshots and SKU ledger auditability alongside purchase receipts, restocked returns, and warehouse write-offs. Movements are never batched solely to compress row counts.
2. **Fixed-Asset Anchor & Varied VAT Invoice Mix**:
   - `dataset_metadata.assumed_fixed_assets_value` is fixed at **`₦65,000,000.00`** (below the NTA 2025 `₦250M` ceiling), ensuring the dual turnover-and-asset small-company criteria evaluate deterministically.
   - Synthetic suppliers and service vendors reflect a realistic Nigerian invoice compliance mix (established inventory/software suppliers generally VAT-compliant; logistics providers and marketing agencies mixed; informal riders/artisans non-VAT-invoiced; payroll/exempt items zero-VAT) so both recoverable and non-recoverable input VAT appear authentically.
3. **Simplified Illustrative Tax & VAT Boundaries (Explicitly Deferred Out of v1)**:
   - Statutory tax adjustments (capital allowances, disallowable expenses, loss reliefs), statutory assessable-profit computation per tax type, opening VAT credit balances, prior tax/VAT remittances, and tax-account ledger adjustments are **deferred beyond v1**.
   - Tax calculation logic remains cleanly isolated behind a modular backend interface so a statutory Nigerian tax engine can replace the illustrative estimator in future versions without altering the P&L or database schema.
