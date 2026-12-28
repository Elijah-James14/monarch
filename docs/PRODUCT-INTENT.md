# MONARCH Intelligence — Product Intent

## 1. Executive Vision & Purpose

**MONARCH Intelligence** is an independent, AI-powered e-commerce business intelligence and financial reporting platform purpose-built for **MONARCH MENSWEAR**, a contemporary premium online men's fashion retailer operating in Nigeria and reporting in Nigerian Naira (`NGN`).

Most e-commerce analytics tools fail business owners in one of two ways:

1. **Vanity-metric bias**: Storefront dashboards celebrate gross revenue and order counts while hiding the real margin erosion caused by discounts, product returns, rising unit replacement costs, courier subsidies, payment gateway fees, marketing spend, and taxes.
2. **Unreliable AI wrappers**: Naive LLM chat tools attempt arithmetic directly or generate ad-hoc SQL queries against inconsistent data, producing hallucinated profit figures that no operator can trust.

MONARCH Intelligence bridges operational merchandising visibility and disciplined management accounting. Every chart, dashboard KPI, financial report, export, and Gemini-generated insight is backed by a single deterministic calculation engine over a structured PostgreSQL ledger.

### Core Owner Questions Answered

MONARCH Intelligence exists to give an e-commerce business owner clear, auditable answers to six foundational questions:

1. **How is my business performing?** — Real-time visibility across revenue, order volume, profitability, and period-over-period / year-over-year trajectory.
2. **How much money am I actually making?** — Full operating Profit & Loss (P&L) visibility from Gross Merchandise Sales down to Operating Profit (EBIT) and Net Profit After Tax.
3. **Where is my money going?** — Transparent cost attribution across COGS, discounts, refunds, courier fulfillment, marketing spend, payment processing fees, operating overhead, finance costs, and taxes.
4. **Which products are performing well or poorly?** — SKU- and variant-level intelligence combining revenue, historical gross margin, return rates, inventory valuation, and stock movement velocity.
5. **What is putting my profitability at risk?** — Deterministic detection of margin leaks, high-return SKUs, underperforming paid campaigns, stockouts on top sellers, and capital tied up in slow-moving inventory.
6. **What should I pay attention to next?** — Prioritized deterministic risk signals paired with grounded Gemini explanations and executive summaries.

---

## 2. Fictional Business Context: MONARCH MENSWEAR

- **Brand Name**: MONARCH MENSWEAR
- **Positioning**: Contemporary premium direct-to-consumer (B2C) men's fashion retailer
- **Operating Model**: Independent single-channel online DTC store (not coupled to Shopify or WooCommerce)
- **Primary Market**: Nigeria (nationwide fulfillment from primary Lagos operations across key commercial hubs including Lagos, Abuja FCT, Rivers, Oyo, Kano, and other states)
- **Reporting Currency**: Nigerian Naira (`NGN` / `₦`)
- **Reporting Timezone**: West Africa Time (`Africa/Lagos`, `UTC+1`)
- **Product Taxonomy**:
  - **7 Core Categories**:
    1. Shirts
    2. Trousers
    3. Chinos
    4. Jackets
    5. Traditional Outfits *(e.g., tailored kaftans, agbada sets, senator wear)*
    6. Shoes
    7. Accessories *(e.g., belts, ties, pocket squares, leather goods)*
  - **Variant Structure**: Product variants by **size** (e.g., `S`, `M`, `L`, `XL`, `XXL`, waist/shoe sizing) and **color** (e.g., Ivory, Midnight Navy, Charcoal, Sand, Olive, Onyx).
- **Synthetic Data Profile**:
  - **24 complete calendar months** (`2024-12-01` through `2026-11-30`, `as_of_date = 2026-11-30`) of preloaded, deterministic synthetic historical operations enabling full seasonal and year-over-year (YoY) comparisons.
  - **Target Scale**: Approximately `50` products, `120` SKU variants, `500` customers, `5,000` orders, `8,000–10,000` order items, `9,500–11,500` inventory movements (retaining strict `1:1` per-order-item sale deductions alongside receipts, restocked returns, and warehouse write-offs), `300–500` operating expense entries, `15–20` marketing campaigns, assumed fixed assets of `₦65,000,000.00`, and an illustrative annual turnover of approximately `₦180M–₦250M`.
  - Realistic Nigerian retail dynamics: festive and Q4 peaks (November/December), seasonal occasion spikes (Eid, wedding seasons), interstate vs. intra-Lagos shipping fees, variant size curves, realistic return behaviors by category/size, supplier unit-cost changes over time, and varied supplier VAT-invoice documentation mixes.

---

## 3. Target Audience & Usage Context

### Primary Persona: Business Owner / Managing Director
- Reviews executive performance daily/weekly and reviews full P&L performance monthly/quarterly.
- Needs trustworthy margin and cash-impacting metrics without reconciling spreadsheets manually.
- Wants to ask plain-English diagnostic questions (*"Why did gross margin drop last month?"*, *"Which jackets have the highest return drag?"*) and inspect the exact figures behind every answer.

### Portfolio & Stakeholder Reviewer Experience
- MONARCH Intelligence is deployed as a **public, read-only demo workspace** suitable for portfolio reviewers and technical evaluators.
- Reviewers enter directly into the workspace without account creation or complex role-based access hurdles.
- Relative date presets anchor cleanly to the dataset's `as_of_date` (visibly displayed in the UI) so the analytical experience remains intact regardless of when a reviewer visits the live deployment.

---

## 4. Core Architectural & Financial Guardrails

These principles are non-negotiable across product design, database modeling, and implementation:

1. **Deterministic Financial Truth**
   - Every monetary calculation, percentage, margin, tax provision, inventory valuation, and variance is computed deterministically in backend SQL/TypeScript using decimal-safe arithmetic (`NUMERIC` in PostgreSQL + `decimal.js` in TypeScript).
   - Dashboards, P&L statements, CSV/Excel/Print exports, and AI tool responses must consume the **same** calculation engine so figures never diverge across views.
2. **No LLM Arithmetic or Free-Form Database Access**
   - Google Gemini never computes authoritative financial numbers from raw guesses, never executes arbitrary SQL, and never sees database credentials.
   - Gemini retrieves business figures exclusively through validated, read-only backend functions with strict parameter schemas and bounded outputs.
   - AI responses must explicitly reflect retrieved figures and preserve inspectable tool-call provenance.
3. **Strict Accounting Discipline (Zero Double-Counting)**
   - **Merchandise vs. Delivery Separation**: Customer-paid delivery fees are recorded separately as **Delivery Fee Income**—an ordinary operating revenue line presented **above Operating Profit (EBIT)**—while **Merchandise Gross Profit** remains strictly merchandise-only; actual courier payouts sit under Fulfillment & Courier operating expenses; free shipping generates ₦0 delivery income while retaining courier cost; refunded delivery fees reduce Delivery Fee Income rather than merchandise sales.
   - **VAT-Inclusive Retail & Input VAT Separation**: Synthetic merchandise prices and taxable delivery charges include `7.5%` VAT; collected output VAT is extracted and excluded from recognized revenue. Recoverable input VAT on eligible inventory purchases and (under post-2025 rules) qualifying services is modeled separately, while non-recoverable VAT remains included in the underlying expense or inventory cost. The resulting **Illustrative Net VAT Position** is a simplified management reconciliation rather than a final statutory VAT payable balance.
   - **Capitalization Before COGS**: Inventory purchases increase inventory asset balances and are **not** expensed upon purchase; COGS is recognized at sale using Moving Weighted Average Cost and snapshotted on each sold line item.
   - **Transaction-Date Refund Accounting & Write-Off Non-Duplication**: Refunds impact financial P&L metrics on the **refund transaction date**, while preserving the link to the **original order date** for order-level diagnostics. Restocked, damaged/non-restocked, and goodwill/partial refunds follow distinct inventory and COGS reversal rules. Original COGS on damaged/non-restocked returns is never duplicated as a second inventory write-off; separate inventory write-off expenses apply solely to previously capitalized stock written down or disposed of.
   - **Single-Touch Last-Click Marketing Attribution**: Each order maps to at most one marketing channel (and optional campaign), including Organic/Direct at ₦0 spend, preventing multi-campaign revenue double-counting.
4. **Effective-Dated Nigerian Tax Regimes (Illustrative Management Provisions vs. Statutory Tax Computation)**
   - Tax and VAT rules resolve via effective-dated, configurable profiles distinguishing the **pre-2026 Nigerian tax regime** (`2024-12-01` to `2025-12-31`: CITA `0%`/`20%`/`30%` turnover tiers plus `3%` Tertiary Education Tax) from the **Nigeria Tax Act 2025 regime** (`2026-01-01` onward, incorporating the `₦100M` turnover / `₦250M` fixed-asset small-company criteria, `0%`/`30%` CIT structure, and `4%` development levy for companies in scope without activating an unverified `25%` CIT rate).
   - Accounting Profit Before Tax (PBT) is **not** assumed equal to statutory assessable profit for CIT, TET, or Development Levy; v1 uses a documented, modular simplified estimation layer so tax provisions remain deterministic, clearly labeled **illustrative**, and cleanly replaceable by a statutory tax engine later without inventing statutory tax adjustments.
5. **Public Demo Safety, Server-Mediated Data Access & Secret Isolation**
   - All browser requests to synthetic business data route through Next.js server-side application services using read-only RLS policies (`anon` key on server); private AI conversation and rate-limit tables remain locked down strictly behind server-side `service_role` access.
   - `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` never ship to client code. AI endpoints enforce PostgreSQL sliding-window IP and session rate limits, turn/message limits, and session-isolated provenance.
6. **Incremental, Verified Delivery**
   - Every major layer (database schema & seeded ledger, deterministic finance engine, UI modules, and Gemini tool orchestration) is verified with automated checks before advancing.

---

## 5. Explicit Non-Goals & Scope Boundaries (Version 1)

To keep MONARCH Intelligence tightly focused on the owner's core financial and operational questions, the following capabilities are **explicitly excluded from v1**:

- **Live external platform integrations**: No Shopify, WooCommerce, Paystack live webhooks, Meta Ads API, or TikTok Ads API sync.
- **Customer cohort matrices & predictive LTV modeling**: Simple new vs. returning order share and regional order distribution are sufficient within Sales Analytics; multi-month cohort retention grids and ML LTV models are out of scope.
- **Multi-channel storefront sales**: v1 models one online B2C sales channel (distinct from multiple marketing acquisition channels).
- **What-if scenario simulation & interactive data mutation**: Data is preloaded and read-only; no admin order generator or sandbox assumption editor.
- **Enterprise RBAC & multi-tenant workspaces**: No user management, organization switching, or granular role permissions.
- **Heavy PDF rendering infrastructure**: Avoid headless Chromium/Puppeteer; deliver clean `@media print` browser-PDF financial statements alongside CSV and Excel exports.
- **User-facing AI model picker**: Gemini model selection (`GEMINI_MODEL` and optional fallback) is strictly a server-side deployment configuration.
- **Statutory tax compliance & VAT tax-account ledger**: Statutory assessable-profit adjustments (capital allowances, disallowable expenses, loss carry-forwards), opening VAT credits, prior VAT/tax payments, and tax-account reconciliations are outside v1 scope.

---

## 6. Success Criteria

Version 1 is considered successful when:

1. **100% Cross-Surface Reconciliation**: Any P&L line item, dashboard KPI, exported CSV/Excel/print statement, and Gemini Analyst citation for the same period and filter match to the exact kobo/naira.
2. **Accounting Integrity**: Post-seed verification passes zero-discrepancy checks on inventory quantities, Moving Weighted Average Cost valuations, VAT extraction, refund disposition rules, and single-source expense mapping.
3. **Verifiable AI Grounding**: Every AI business answer traces to logged read-only backend tool calls in the user's session provenance panel without fabricated metrics, and AI endpoints gracefully handle rate limits or Gemini downtime.
4. **Portfolio-Ready Clarity**: A reviewer landing on the live Vercel deployment immediately understands MONARCH MENSWEAR's financial health, product winners/losers, margin risks, and recommended focus areas within minutes.
