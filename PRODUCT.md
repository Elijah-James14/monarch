# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary Operator (Business Owner / Managing Director)**: Decision-makers and business owners operating MONARCH MENSWEAR who use the product daily and monthly to monitor store momentum, audit gross-to-net revenue bridges, diagnose COGS, courier subsidies, inventory capital lockup, marketing ROAS, and review illustrative Nigerian tax provisions without manual spreadsheets.
- **Portfolio & Stakeholder Evaluators**: Explore the public, read-only workspace to verify financial integrity across 24 historical calendar months (`2024-12-01` to `2026-11-30`), examine SKU-level Moving Weighted Average Cost ledgers, export deterministic statements, and interrogate metrics through a session-isolated Gemini AI Business Analyst.

## Product Purpose

MONARCH Intelligence is a Business Intelligence SaaS application and executive financial dashboard built in the **Product register** (`Operate` mode) rather than a promotional Brand showcase. Every screen serves operational analysis and executive decision-making by answering six core questions from a single authoritative, deterministic financial core backed by PostgreSQL:

1. How is the business performing overall across revenue, orders, margins, and comparisons?
2. How much money is the business actually making after discounts, returns, COGS, operating expenses, finance costs, and illustrative tax provisions?
3. Where is cash going across merchandise costs, courier fulfillment, payment gateway fees, marketing spend, and overhead?
4. Which men's fashion categories, products, sizes, and colors drive profitable sales vs. return drag or slow-moving inventory lockup?
5. What is putting profitability at risk right now?
6. What should the operator inspect and act on next?

## Positioning

Unlike vanity-metric storefront templates, cluttered admin panels, or hallucination-prone AI chat wrappers, MONARCH Intelligence pairs merchandising telemetry with double-counting-free Nigerian management accounting (`NGN` / `WAT`) and confines Gemini exclusively to validated, read-only backend tool calls with inspectable provenance.

## Operating Context

- **Product Type & Register**: Business Intelligence SaaS / Executive Dashboard operating strictly in **Product register (`Operate` mode)** across all six modules (`/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, `/analyst`).
- **Fictional Business**: MONARCH MENSWEAR — contemporary premium B2C online men's fashion retailer operating across Nigeria (Shirts, Trousers, Chinos, Jackets, Traditional Outfits, Shoes, and Accessories across size and color variants).
- **Reporting Anchors**: Nigerian Naira (`NGN` / `₦`), West Africa Time (`Africa/Lagos`, `UTC+1`), and `as_of_date = 2026-11-30` anchoring relative presets (`Latest Complete Calendar Month`, `Last 30 Days`, `QTD`, `YTD`, `Last 12 Months`, `All 24 Months`, `Custom Range`).
- **Reporting Outputs**: Interactive workspace modules (`/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, `/analyst`), BOM-safe CSV and typed Excel (`.xlsx`) exports, and CSS `@media print` PDF-ready financial statements.

## Capabilities and Constraints

- **Design Context & Register**: **Product** register (`Operate` mode); **Visual Direction**: Premium Dark with Emerald primary accent; **Information Density**: Balanced; **Personality**: Sophisticated, analytical, trustworthy, confident, and precise; **Design Priority**: Data comprehension, scanability, operational clarity, and usability.
- **Confirmed Anti-References**: Generic SaaS templates, excessive cards, decorative gradients, unnecessary illustrations, cluttered dashboards, and charts without analytical purpose.
- **Deterministic Accounting Rules**: Ex-VAT revenue reporting (`7.5%` VAT extracted separately); Delivery Fee Income presented above Operating Profit (EBIT) separate from Merchandise Gross Profit; Moving Weighted Average Cost capitalized at purchase receipt and recognized at sale; refunds recognized on `refund_date_wat` for P&L vs. `order_date_wat` for cohort return diagnostics; restocked, damaged/non-restocked, and goodwill/partial returns never double-counted; single-touch last-click attribution; effective-dated Nigerian tax profiles (`Pre-2026 CITA/VATA/TET` vs. `Nigeria Tax Act 2025` effective `2026-01-01`) clearly labeled as illustrative management estimates.
- **Strict v1 Exclusions**: No live Shopify/WooCommerce/ad-platform webhooks, no cohort retention grids or predictive ML LTV, no interactive ledger mutation or scenario editors, no headless Chromium PDF infrastructure, and no user-facing AI model selector.
- **Synthetic Data Transparency**: Demonstration dataset (`monarch-v1-24m`, `24` months, `5,000` orders) must remain clearly identified as synthetic demo data without inventing unverified metrics.

## Brand Commitments

- **Identity**: `MONARCH Intelligence` for `MONARCH MENSWEAR` — composed, institutional, analytical precision tailored for executive financial control in Nigerian e-commerce.
- **Voice**: Direct, unadorned, exact domain terminology suitable for an operator reviewing P&L statements, SKU velocity, and marketing attribution. Avoid hype, marketing fluff, or developer jargon in workspace copy.

## Evidence on Hand

- Architectural and financial specifications: `docs/PRODUCT-INTENT.md`, `docs/PRD.md`, `docs/TECHNICAL-ARCHITECTURE.md`, `docs/DATABASE-SCHEMA.md`.
- Verified Milestone 1 & 2 PostgreSQL schema, seeded dataset (`monarch-v1-24m`), and deterministic `decimal.js` finance/BI engine under `src/lib/finance/`.

## Product Principles

1. **One Source of Numerical Truth**: Dashboards, P&L tables, exports, print statements, and AI citations share identical deterministic server calculations.
2. **Auditability Over Decoration**: Every metric, chart, and table exists strictly for analytical clarity with explicit accounting basis disclosures and zero ornamental clutter.
3. **Calm Precision Under Balanced Density**: Use restraint, clean structural hierarchy, and progressive drill-down rather than excessive card boxing so numbers scan effortlessly.
4. **Accessible Cross-Device Delivery**: Guarantee readable typography, WCAG AA contrast on dark surfaces, keyboard-complete navigation, responsive tables, and clean `@media print` output.

## Accessibility & Inclusion

- Enforce WCAG 2.1 AA contrast (`>= 4.5:1` body/UI text, `>= 3.0:1` focus indicators and UI boundaries) across dark workspace surfaces.
- Never convey financial direction or variance by color alone — always pair semantic color with explicit `+`/`-`/parentheses notation and directional icons.
- Enforce tabular numerals (`tabular-nums lining-nums`) across numeric cells and monetary displays in Nigerian Naira (`₦`), while honoring `prefers-reduced-motion`.
