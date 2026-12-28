# MONARCH Intelligence — Milestone 4 Validated BI Tool Registry

> **Status**: Contract Specification (Stage 1). No tools or adapters are implemented yet.
> **Authoritative Backing**: Every tool wraps an existing Milestone 2 service under `src/lib/finance/` or read-only query under `src/lib/db/queries/reporting.ts`, plus strictly thin read-only adapters where Milestone 2 exposes coarse or UI-only aggregations.

---

## 1. Design Principles & Global Validation Rules

1. **Strict Allowlist & Read-Only Guarantee**: Every tool has `readOnly: true` enforced at three layers: (a) allowlisted `ToolRegistry` lookup, (b) backing services using only `createReadOnlyAnonClient()` against `SELECT`-only RLS policies, and (c) zero SQL string parameters anywhere in any schema.
2. **Dataset Date Clamping**: All `start_date` and `end_date` inputs validate as `YYYY-MM-DD` via regex + calendar verification (`assertIsoDate`) and clamp deterministically inside `[dataset_metadata.earliest_date, dataset_metadata.as_of_date]` (`2024-12-01` to `2026-11-30`). Inverted ranges swap cleanly with a disclosed `wasClamped` note.
3. **Token-Bounded Serialization**: Raw Milestone 2 responses can exceed Gemini's ideal per-tool context budget (e.g., `120` variant rows with ~45 fields each, or `730` daily P&L columns on `all_24_months`). Thin **AI Tool Serializer Adapters** compact list outputs (`limit <= 20`) and summarize long series while preserving **exact decimal string values** (`"14820500.00"`), units (`NGN`, `%`, `x`, `days`, `units`), and methodology disclosures.
4. **Route Normalization Guardrail**: `src/lib/finance/risk-signals.ts` currently outputs legacy route names `"/reports/pnl"` and `"/products"`. Every tool adapter normalizing links for Gemini or UI output maps:
   - `"/reports/pnl"` -> `"/reports"`
   - `"/products"` -> `"/inventory"`
   - `"/marketing"` -> `"/marketing"`
   - `"/sales"` -> `"/sales"`

---

## 2. Shared Zod Input Primitives (`src/lib/ai/tool-schemas.ts`)

```ts
import { z } from "zod";
import { CompareModeSchema, GranularitySchema, PeriodPresetSchema } from "@/lib/finance/period";

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date in Africa/Lagos (WAT)")
  .describe("Calendar date in YYYY-MM-DD (WAT), clamped to dataset bounds 2024-12-01..2026-11-30.");

export const ToolPeriodArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month").describe(
      "Preset window anchored to dataset as_of_date (2026-11-30). Use 'custom' only when supplying both start_date and end_date."
    ),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    granularity: GranularitySchema.default("monthly"),
    compare_mode: CompareModeSchema.default("pop"),
  })
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });
```

---

## 3. Initial BI Tool Registry (10 Canonical Tools)

> **Continuity Note**: Milestone 3 `AUTHORIZED_ANALYST_TOOLS` (`src/lib/analyst/get-analyst-data.ts`) currently lists `7` tool names (`get_dataset_context`, `get_business_overview`, `get_profit_and_loss`, `get_sales_analytics`, `get_product_inventory_intelligence`, `get_marketing_performance`, `get_risk_signals`). This Stage 1 specification splits product profitability vs. inventory health, separates marketing overview vs. campaign drilldowns, and adds deterministic `compare_reporting_periods` for Stage 2 approval (see Section 6 of Stage 1 Completion Report).

---

### Tool 1: `get_dataset_context`

- **Domain Coverage**: System Anchors, Accounting Boundaries & Filter Catalog
- **Purpose**: Retrieves canonical business metadata, reporting date boundaries (`earliest_date`, `as_of_date`), currency (`NGN`), timezone (`Africa/Lagos`), category slugs, marketing channel slugs, fixed-asset anchor, and effective-dated tax profile summaries.
- **Description Provided to Gemini**:
  > *"Retrieve MONARCH MENSWEAR's business context, reporting currency (NGN), Africa/Lagos timezone, available historical date bounds (earliest_date through as_of_date), valid product category slugs, marketing channel slugs, assumed fixed assets value, and effective-dated Nigerian tax regime metadata. Call this first when unsure about valid date ranges, category names, channels, or tax profile rules."*
- **Arguments**:
  - Required: None (`{}`)
  - Optional: None
- **Zod Validation Schema**: `z.object({}).strict()`
- **Backing Service / RPC**: `fetchDatasetContext()`, `fetchMarketingChannelOptions()` in `src/lib/db/queries/reporting.ts`, plus `CATEGORIES` / `product_categories` query.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    businessName: "MONARCH MENSWEAR",
    currencyCode: "NGN",
    timezone: "Africa/Lagos",
    earliestDate: string, // "2024-12-01"
    asOfDate: string,     // "2026-11-30"
    assumedFixedAssetsValue: string, // "65000000.00"
    taxProfiles: Array<{
      regimeCode: string,
      profileName: string,
      effectiveFrom: string,
      effectiveTo: string | null,
      vatRate: string,
      inputVatRecoverableServices: boolean,
      smallCompanyTurnoverThreshold: string,
      smallCompanyFixedAssetsThreshold: string | null,
      standardCitRate: string,
      tertiaryEducationTaxRate: string,
      developmentLevyRate: string,
    }>,
    categories: Array<{ slug: string; name: string; returnAlertThresholdPct: string }>,
    marketingChannels: Array<{ slug: string; name: string; isPaidChannel: boolean }>,
  }
  ```
- **Business Rules & Limitations**: Does not return raw row counts or sensitive `seed_version` internals unnecessarily unless helpful. Active `tax_profiles` must cover all queried dates (`slicePeriodByTaxProfiles` throws otherwise).

---

### Tool 2: `get_business_overview`

- **Domain Coverage**: Executive Performance Snapshot & Bridge
- **Purpose**: Retrieves executive headline KPIs, PoP/YoY comparisons, margin percentage-point shifts, the 13-step Gross-to-Net margin bridge waterfall, 7-category revenue/margin mix, and top risk signal summary.
- **Description Provided to Gemini**:
  > *"Retrieve the executive Business Overview for a selected period: Net Merchandise Sales, Merchandise Gross Profit & Margin %, Operating Profit (EBIT) & Margin %, illustrative Net Profit After Tax & Margin %, Total Orders, Net AOV, point-in-time Inventory Asset Valuation, comparison deltas, the Gross-to-Net Margin Bridge, and 7-category mix."*
- **Arguments**:
  - Required: None (all fields have safe defaults)
  - Optional: `preset`, `start_date`, `end_date`, `granularity` (default `"monthly"`), `compare_mode` (default `"pop"`)
- **Zod Validation Schema**: `ToolPeriodArgsSchema`
- **Backing Service / RPC**: `getBusinessOverviewReport()` in `src/lib/finance/overview.ts`.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: {
      preset: string,
      startDate: string,
      endDate: string,
      dayCount: number,
      isIncompletePeriod: boolean,
      incompleteReason: string | null,
      comparison: { mode: string; available: boolean; label: string; startDate: string | null; endDate: string | null; unavailableReason: string | null },
    },
    kpis: {
      netMerchandiseSales: MetricDelta,
      merchandiseGrossProfit: MetricDelta,
      merchandiseGrossMarginPct: MarginPctDelta,
      operatingProfitEbit: MetricDelta,
      operatingMarginPct: MarginPctDelta,
      netProfitAfterTax: MetricDelta,
      netMarginPct: MarginPctDelta,
      totalOrders: { current: number; previous: number | null; delta: number | null; deltaPct: string | null },
      netAov: MetricDelta,
      inventoryAssetValuation: MetricDelta, // snapshot as of endDate vs comparison.endDate
    },
    marginBridgeWaterfall: Array<{ key: string; label: string; amount: string; type: "positive" | "deduction" | "subtotal" }>,
    categoryMix: Array<{ categorySlug: string; categoryName: string; unitsSold: number; netMerchandiseSales: string; merchandiseGrossProfit: string; merchandiseGrossMarginPct: string; inventoryValuation: string }>,
    riskSummaryCount: { total: number; high: number; medium: number; info: number },
    disclosures: { taxMethodology: string; vatMethodology: string },
  }
  ```
- **Business Rules & Limitations**: Does not return 120 variants (omitted deliberately to preserve token budget); `profitabilityTrend` is omitted or capped to `<= 35` buckets (summarized weekly/monthly if larger). All monetary amounts are Ex-VAT NGN strings.

---

### Tool 3: `get_profit_and_loss`

- **Domain Coverage**: Financial Performance & Operating P&L
- **Purpose**: Retrieves the complete standardized 14-tier Operating P&L from Gross Merchandise Sales to illustrative Net Profit After Tax, all 7 Operating Expense lines, effective-dated Nigerian tax regime breakdowns, and the simplified VAT Reconciliation Memorandum.
- **Description Provided to Gemini**:
  > *"Retrieve the authoritative ex-VAT Operating Profit & Loss (P&L) statement including Gross Merchandise Sales, Discounts, Merchandise Returns & Refunds (refund-date basis), COGS, Merchandise Gross Profit, Delivery Fee Income, itemized Operating Expenses across all 7 categories, EBIT, Non-operating Income, Finance Costs, Profit Before Tax (PBT), Illustrative Tax Provisions by effective-dated Nigerian tax regime, Net Profit After Tax, period-over-period variances, and the VAT Reconciliation Memo."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `granularity` (default `"monthly"`), `compare_mode` (default `"pop"`), `include_period_columns` (boolean, default `false` — returns trend buckets only when `true`, capped at `<= 24` columns so daily 24-month queries auto-summarize or return monthly buckets cleanly).
- **Zod Validation Schema**:
  ```ts
  ToolPeriodArgsSchema.extend({
    include_period_columns: z.boolean().default(false),
  })
  ```
- **Backing Service / RPC**: `getProfitAndLossReport()` in `src/lib/finance/pnl.ts` + thin column-capping AI adapter (`summarizePnlForAi`).
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    annualizedOperatingTurnover: string,
    summary: {
      orderCount: number,
      refundCount: number,
      grossMerchandiseSales: string,
      discounts: string,
      merchandiseReturnsAndRefunds: string,
      netMerchandiseSales: string,
      cogs: string,
      merchandiseGrossProfit: string,
      merchandiseGrossMarginPct: string,
      deliveryFeeIncome: string,
      totalOperatingRevenue: string,
      operatingExpenses: {
        marketingAndAdvertising: string,
        fulfillmentAndCourier: string,
        paymentProcessingFees: string,
        payrollAndOperations: string,
        rentAndUtilities: string,
        softwareAndPlatform: string,
        inventoryWriteoffs: string,
        totalOperatingExpenses: string,
      },
      operatingProfitEbit: string,
      operatingMarginPct: string,
      otherNonOperatingIncome: string,
      financeCosts: string,
      profitBeforeTax: string,
      illustrativeCorporateIncomeTax: string,
      illustrativeTertiaryEducationTax: string,
      illustrativeDevelopmentLevy: string,
      illustrativeTaxProvisions: string,
      netProfitAfterTax: string,
      netMarginPct: string,
      taxBreakdownByRegime: Array<{
        regimeCode: string,
        turnoverTier: string,
        sliceStart: string,
        sliceEnd: string,
        slicePbt: string,
        sliceAnnualizedOperatingTurnover: string,
        illustrativeCorporateIncomeTax: string,
        illustrativeTertiaryEducationTax: string,
        illustrativeDevelopmentLevy: string,
        illustrativeTotalTaxProvision: string,
      }>,
      vatReconciliationMemo: {
        outputVatCollected: string,
        outputVatReversed: string,
        recoverableInputVatInventory: string,
        recoverableInputVatExpensesAndMarketing: string,
        totalRecoverableInputVat: string,
        illustrativeNetVatPosition: string,
        nonRecoverableVatIncludedInCosts: string,
      },
    },
    comparisonSummary: PnlSummary | null,
    variances: PnlLineVariance[], // all 22 lines with exact deltaAmount and deltaPct
    columns?: Array<{ key: string; label: string; isPartial: boolean; netMerchandiseSales: string; operatingProfitEbit: string; netProfitAfterTax: string; totalOperatingExpenses: string; illustrativeTaxProvisions: string; taxLabel: string }>,
    disclosures: { taxMethodology: string; taxAllocationMethodology: string; vatMethodology: string },
  }
  ```
- **Business Rules & Limitations**:
  - **Required Adapter**: When `include_period_columns = true` and `buckets.length > 24` (e.g., `daily` over `last_12_months` or `all_24_months`), the adapter deterministically switches column bucketing to `monthly` (setting a `columnsGranularityAdjustedNote`) rather than truncating columns or blowing LLM token limits.
  - Sub-monthly columns carry **allocated** illustrative tax (`allocateKoboBySignedWeights`) reconciled to the period regime slice and must never be described as standalone daily/weekly statutory taxes.

---

### Tool 4: `compare_reporting_periods` *(New Thin Deterministic Adapter)*

- **Domain Coverage**: Period Comparison (Standard `PoP`/`YoY` + Arbitrary Two-Period Comparison)
- **Purpose**: Computes deterministic P&L line variances, margin percentage-point shifts, order volume deltas, and Net AOV changes between any two valid reporting windows without forcing Gemini to perform subtraction or division.
- **Description Provided to Gemini**:
  > *"Compare two reporting periods deterministically across every P&L statement line, margin ratio (percentage points), order count, and Net AOV. Use this tool whenever the user asks to compare any two months, quarters, or custom date ranges (for example, comparing Q1 2026 vs Q3 2026, or festive December 2025 vs November 2026), or when inspecting detailed period-over-period / year-over-year drivers."*
- **Arguments**:
  - Required: None if `mode = "preset_comparison"` (uses `preset` + `compare_mode`), OR `primary_start_date`, `primary_end_date`, `baseline_start_date`, `baseline_end_date` when `mode = "arbitrary_windows"`
  - Optional: `mode` (`"preset_comparison" | "arbitrary_windows"`, default `"preset_comparison"`), `preset`, `compare_mode` (`"pop" | "yoy"`), explicit start/end pairs
- **Zod Validation Schema**:
  ```ts
  z.object({
    mode: z.enum(["preset_comparison", "arbitrary_windows"]).default("preset_comparison"),
    preset: PeriodPresetSchema.default("latest_month"),
    compare_mode: z.enum(["pop", "yoy"]).default("pop"),
    primary_start_date: IsoDateSchema.optional(),
    primary_end_date: IsoDateSchema.optional(),
    baseline_start_date: IsoDateSchema.optional(),
    baseline_end_date: IsoDateSchema.optional(),
  }).superRefine((val, ctx) => {
    if (
      val.mode === "arbitrary_windows" &&
      (!val.primary_start_date ||
        !val.primary_end_date ||
        !val.baseline_start_date ||
        !val.baseline_end_date)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "arbitrary_windows requires primary and baseline start/end dates.",
      });
    }
  })
  ```
- **Backing Service / RPC**: Composes `getProfitAndLossReport()` (twice in `Promise.all` when `arbitrary_windows`) + `buildPnlLineVariances()` + `computeMetricDelta()` from `src/lib/finance/pnl.ts` + `diffDaysInclusive()` from `period.ts`.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    primaryWindow: { startDate: string; endDate: string; dayCount: number; orderCount: number; netAov: string },
    baselineWindow: { startDate: string; endDate: string; dayCount: number; orderCount: number; netAov: string } | null,
    comparisonAvailable: boolean,
    unavailableReason: string | null,
    equalDurationNote: string | null, // flags if arbitrary windows differ in day count
    headlineMetrics: {
      orderCount: { current: number; previous: number | null; delta: number | null; deltaPct: string | null },
      netAov: MetricDelta,
      merchandiseGrossMarginPct: MarginPctDelta,
      operatingMarginPct: MarginPctDelta,
      netMarginPct: MarginPctDelta,
    },
    lineVariances: PnlLineVariance[], // all 22 P&L lines computed deterministically in decimal.js
    topOpexMovers: Array<{ lineKey: string; label: string; deltaAmount: string; deltaPct: string | null }>,
  }
  ```
- **Business Rules & Limitations**: Does not invent missing baselines outside `2024-12-01`..`2026-11-30`. Explicitly surfaces `equalDurationNote` when a user compares months of differing day lengths or an incomplete period against a full month.

---

### Tool 5: `get_sales_analytics`

- **Domain Coverage**: Sales Performance, Timing Splits, Geography & Shipping Economics
- **Purpose**: Retrieves gross-to-net merchandise revenue, discount rates, refund-date vs. order-cohort refund rates, new vs. returning customer shares, free vs. paid shipping splits, Lagos vs. Interstate delivery economics, and Nigerian state rankings.
- **Description Provided to Gemini**:
  > *"Retrieve Sales & Revenue analytics for a period: gross-to-net revenue progression, discount rate, refund-date return rate vs order-cohort refund rate, new vs returning customer order and net-sales splits (on both period-ledger and order-cohort bases), free vs paid shipping mix, Delivery Fee Income vs Lagos/Interstate courier costs (net recovery or subsidy), and top Nigerian states ranked by Net Merchandise Sales."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `granularity` (default `"monthly"`), `compare_mode` (default `"pop"`), `state_limit` (`1..37`, default `10`), `include_trend` (boolean, default `false`)
- **Zod Validation Schema**:
  ```ts
  ToolPeriodArgsSchema.extend({
    state_limit: z.number().int().min(1).max(37).default(10),
    include_trend: z.boolean().default(false),
  })
  ```
- **Backing Service / RPC**: `getSalesAnalyticsReport()` in `src/lib/finance/sales.ts`.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    customerSplitBasisNote: string,
    summary: SalesSummaryMetrics, // includes free/paid shipping, new/returning period & cohort shares, VAT memos
    comparisonSummary: SalesSummaryMetrics | null,
    kpisWithComparison: SalesAnalyticsReport["kpisWithComparison"],
    courierZoneComparison: SalesAnalyticsReport["courierZoneComparison"],
    topStates: StateSalesRow[], // sorted descending by Net Merchandise Sales, truncated to state_limit
    totalStatesCount: number,
    trend?: SalesTrendBucket[], // omitted unless include_trend=true, capped to <= 24 buckets
  }
  ```
- **Business Rules & Limitations**:
  - Courier expenses are settled in `COURIER_LAGOS` vs `COURIER_INTERSTATE` zone batches (`courierZoneComparison.note`); individual non-Lagos states have `directCourierExpense: null`.
  - Does **not** return individual order rows (keeps customer privacy/token safety; optional future drilldown noted in Section 4).

---

### Tool 6: `get_product_profitability` *(Focused Adapter over Inventory Engine + Product Rollup)*

- **Domain Coverage**: Product, Category, Size/Color & SKU Profitability
- **Purpose**: Retrieves category performance and top/bottom products or SKU variants ranked by Net Merchandise Sales, Merchandise Gross Profit, Margin %, Units Sold, or Cohort Return Drag, including historical MWAC COGS and return dispositions.
- **Description Provided to Gemini**:
  > *"Retrieve product, category, and SKU-variant profitability analytics using historical Moving Weighted Average Cost COGS and ex-VAT sales: category rollup across all 7 categories, parent-product rollup across up to 50 products, or filtered/ranked SKU-variant rows by net sales, gross profit, margin %, units sold, or cohort return rate. Supports filtering by category slug, collection, season, size, or color."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `grain` (`"category" | "product" | "variant"`, default `"variant"`), `category_slug` (optional enum of the 7 categories), `collection_name`, `season_tag`, `size`, `color`, `sort_by` (`"net_sales" | "gross_profit" | "margin_pct" | "return_rate" | "units_sold"`, default `"gross_profit"`), `sort_dir` (`"asc" | "desc"`, default `"desc"`), `limit` (`1..20`, default `10`)
- **Zod Validation Schema**:
  ```ts
  z.object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    grain: z.enum(["category", "product", "variant"]).default("variant"),
    category_slug: z
      .enum([
        "shirts",
        "trousers",
        "chinos",
        "jackets",
        "traditional-outfits",
        "shoes",
        "accessories",
      ])
      .optional(),
    collection_name: z.string().trim().max(64).optional(),
    season_tag: z.string().trim().max(64).optional(),
    size: z.string().trim().max(16).optional(),
    color: z.string().trim().max(32).optional(),
    sort_by: z
      .enum(["net_sales", "gross_profit", "margin_pct", "return_rate", "units_sold"])
      .default("gross_profit"),
    sort_dir: z.enum(["asc", "desc"]).default("desc"),
    limit: z.number().int().min(1).max(20).default(10),
  })
  ```
- **Backing Service / RPC**: `getProductInventoryReport()` in `src/lib/finance/inventory.ts` + `buildProductRollups()` promoted into shared `src/lib/finance/inventory.ts`.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    catalogTotals: {
      totalUnitsSold: number,
      grossSales: string,
      discounts: string,
      refunds: string,
      netMerchandiseSales: string,
      cogs: string,
      merchandiseGrossProfit: string,
      merchandiseGrossMarginPct: string,
      totalDamagedCostMemo: string,
      totalCohortDamagedCostMemo: string,
    },
    categories: CategoryRollupItem[], // always all matching categories (<= 7)
    products?: ProductPerformanceRollup[], // when grain === "product", bounded by limit
    variants?: Array<{
      sku: string,
      productName: string,
      categoryName: string,
      size: string,
      color: string,
      unitsSold: number,
      netMerchandiseSales: string,
      cogs: string,
      merchandiseGrossProfit: string,
      merchandiseGrossMarginPct: string,
      cohortReturnRatePct: string,
      periodPhysicalReturnToSalesPct: string | null,
      damagedCostMemo: string,
      alerts: StockAlertType[],
    }>, // when grain === "variant", bounded by limit
    returnRateMethodologyDisclosure: string,
  }
  ```
- **Business Rules & Limitations**:
  - **Required Adapter**: `buildProductRollups` currently exists in `src/lib/inventory/get-inventory-data.ts` (UI layer); promote it into `src/lib/finance/inventory.ts` so both UI and AI tool consume the identical product aggregation without duplicating logic.
  - Note: Does not provide PoP/YoY deltas per product/variant (Milestone 2 `getProductInventoryReport` executes with `compareMode: "none"` unless an extended comparison adapter is built later).

---

### Tool 7: `get_inventory_health` *(Focused Adapter over Inventory Engine)*

- **Domain Coverage**: Inventory Health, Valuation, Stockouts, Velocity & Replenishment
- **Purpose**: Retrieves point-in-time MWAC inventory valuation (`as of period.endDate`), on-hand unit counts, deadstock capital lockup, alert counts, prioritized out-of-stock/low-stock/slow-moving/high-return SKU queues, and 30-day/90-day velocity & Days of Inventory Cover.
- **Description Provided to Gemini**:
  > *"Retrieve point-in-time Inventory Health as of the reporting period end date: total sellable units on hand, total Moving Weighted Average Cost (MWAC) inventory valuation, capital tied up in slow-moving stock, alert counts (OUT_OF_STOCK, LOW_STOCK, SLOW_MOVING, HIGH_RETURN_RISK), normalized 30d and 90d sales velocity, Days of Inventory Cover, and prioritized variant queues filtered by alert status."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `alert_status` (`"all" | "OUT_OF_STOCK" | "LOW_STOCK" | "SLOW_MOVING" | "HIGH_RETURN_RISK"`, default `"all"`), `category_slug`, `sort_by` (`"velocity_30d" | "velocity_90d" | "inventory_value" | "on_hand_qty" | "return_rate"`, default `"velocity_30d"`), `sort_dir` (`"asc" | "desc"`, default `"desc"`), `limit` (`1..20`, default `12`)
- **Zod Validation Schema**:
  ```ts
  z.object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    alert_status: z
      .enum(["all", "OUT_OF_STOCK", "LOW_STOCK", "SLOW_MOVING", "HIGH_RETURN_RISK"])
      .default("all"),
    category_slug: z
      .enum([
        "shirts",
        "trousers",
        "chinos",
        "jackets",
        "traditional-outfits",
        "shoes",
        "accessories",
      ])
      .optional(),
    sort_by: z
      .enum(["velocity_30d", "velocity_90d", "inventory_value", "on_hand_qty", "return_rate"])
      .default("velocity_30d"),
    sort_dir: z.enum(["asc", "desc"]).default("desc"),
    limit: z.number().int().min(1).max(20).default(12),
  })
  ```
- **Backing Service / RPC**: `getProductInventoryReport()` in `src/lib/finance/inventory.ts` + `fetchInventoryValuationAsOf()` for comparison valuation if requested.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    snapshotAsOfDate: string, // period.endDate
    valuationTotals: {
      totalVariants: number,
      totalOnHandQty: number,
      totalInventoryValuation: string, // MWAC NGN
      deadstockCapitalValue: string,
      alertCounts: Record<"OUT_OF_STOCK" | "LOW_STOCK" | "SLOW_MOVING" | "HIGH_RETURN_RISK", number>,
    },
    outOfStockPriorityQueue: Array<{
      sku: string,
      productName: string,
      categoryName: string,
      size: string,
      color: string,
      reorderPoint: number,
      trailing30dUnitsSold: number,
      trailing90dUnitsSold: number,
      unitsSoldInPeriod: number,
      movingWeightedAvgCost: string,
    }>, // strictly prioritized by 30d then 90d velocity, capped to limit
    filteredAlertVariants: Array<{
      sku: string,
      productName: string,
      categoryName: string,
      size: string,
      color: string,
      onHandQty: number,
      reorderPoint: number,
      movingWeightedAvgCost: string,
      inventoryValuation: string,
      observedHistoryDays: number,
      trailing30dUnitsSold: number,
      trailing90dUnitsSold: number,
      trailingDailyVelocity30d: string,
      daysOfInventoryCover: string | null,
      daysOfInventoryCover90d: string | null,
      cohortReturnRatePct: string,
      alerts: StockAlertType[],
    }>, // capped to limit
    velocityAssumptionsDisclosure: string,
    returnRateMethodologyDisclosure: string,
  }
  ```
- **Business Rules & Limitations**: Stock quantities and MWAC valuation represent **point-in-time** state at `period.endDate`, distinct from period sales flow. `SLOW_MOVING` requires `observedHistoryDays >= 60` for the 60d-zero-sales rule and `>= 14` days for `Days of Cover > 180`.

---

### Tool 8: `get_marketing_performance`

- **Domain Coverage**: Marketing Channel Performance, Spend Efficiency & Attribution
- **Purpose**: Retrieves paid ad spend, Paid ROAS & Blended ROAS (Order-Cohort primary, Period-Ledger supporting), CPA, attributed gross profit, Paid Contribution After COGS, Ad Spend and Payment Fees, channel breakdown across all 6 channels (including `organic_direct`), and optional trend summary.
- **Description Provided to Gemini**:
  > *"Retrieve Marketing Performance analytics across channels using Deterministic Single-Touch Last-Click Attribution: total paid spend, Paid & Blended Order-Cohort ROAS (with Period-Ledger supporting figures), Paid CPA, Paid Campaign Contribution After COGS, Ad Spend and Payment Fees, channel-by-channel performance (Meta, TikTok, Google Search, Influencers, Email/SMS, and Organic/Direct), and period comparisons."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `granularity` (default `"monthly"`), `compare_mode` (default `"pop"`), `include_trend` (boolean, default `false`)
- **Zod Validation Schema**:
  ```ts
  ToolPeriodArgsSchema.extend({
    include_trend: z.boolean().default(false),
  })
  ```
- **Backing Service / RPC**: `getMarketingAnalyticsReport()` in `src/lib/finance/marketing.ts`.
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    cohortCutoffDate: string, // e.g. "2026-11-30"
    summary: MarketingSummaryMetrics,
    kpisWithComparison: MarketingAnalyticsReport["kpisWithComparison"],
    channels: ChannelPerformanceRow[], // 6 channels (compact subset of key financial & cohort fields)
    trend?: Array<{ key: string; label: string; totalPaidSpend: string; attributedPaidNetSales: string; cohortPaidRoas: string | null; paidRoas: string | null; cohortPaidContributionAfterFees: string }>,
    disclosures: {
      attributionConventionNotice: string,
      cohortMethodologyDisclosure: string,
    },
  }
  ```
- **Business Rules & Limitations**:
  - Order-Cohort ROAS is primary (`cohortPaidRoas`); ROAS is `null` strictly when `spendAmount === "0.00"` (never null merely due to negative margin).
  - Never label contribution after fees as "net profit" (excludes courier batches & fixed overhead).

---

### Tool 9: `get_campaign_contribution` *(Focused Campaign Adapter over Marketing Engine)*

- **Domain Coverage**: Campaign-Level Contribution, Lifecycle & Underperformance Diagnostics
- **Purpose**: Retrieves campaign-level ad spend, attributed orders, Order-Cohort vs. Period-Ledger ROAS, dynamic `cohortBreakevenRoas`, Campaign Contribution After COGS, Ad Spend and Payment Fees, and underperformance flags filtered by channel, lifecycle status, and profitability state.
- **Description Provided to Gemini**:
  > *"Retrieve individual marketing campaign performance and contribution diagnostics: spend, impressions, clicks, attributed orders, Order-Cohort Net Sales, Order-Cohort ROAS, dynamic Breakeven ROAS, Campaign Contribution After COGS, Ad Spend and Payment Fees, lifecycle bucket (active at period end, ended in period, paused, or zero-spend refund tail), and underperformance flags."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `channel_slug`, `campaign_status` (`"all" | "active" | "completed" | "paused"`, default `"all"`), `performance_filter` (`"all" | "underperforming" | "profitable" | "refund_tail"`, default `"all"`), `sort_by` (`"net_contribution" | "spend" | "roas" | "net_sales" | "orders"`, default `"net_contribution"`), `limit` (`1..20`, default `15`)
- **Zod Validation Schema**:
  ```ts
  z.object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    channel_slug: z
      .enum(["meta_ads", "tiktok_ads", "google_search", "influencer", "email_sms", "organic_direct"])
      .optional(),
    campaign_status: z.enum(["all", "active", "completed", "paused"]).default("all"),
    performance_filter: z
      .enum(["all", "underperforming", "profitable", "refund_tail"])
      .default("all"),
    sort_by: z
      .enum(["net_contribution", "spend", "roas", "net_sales", "orders"])
      .default("net_contribution"),
    limit: z.number().int().min(1).max(20).default(15),
  })
  ```
- **Backing Service / RPC**: `getMarketingAnalyticsReport()` in `src/lib/finance/marketing.ts` + profitability sub-filter adapter (`profitable` / `underperforming` / `refund_tail` logic currently living in `src/lib/marketing/get-marketing-data.ts`).
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    cohortCutoffDate: string,
    filteredSummary: MarketingAnalyticsReport["filteredCampaignSummary"],
    campaigns: Array<{
      campaignCode: string | null,
      campaignName: string,
      channelName: string,
      channelSlug: string,
      objective: string | null,
      status: CampaignEffectiveLifecycle,
      lifecycleBucket: CampaignLifecycleBucket,
      isZeroSpendRefundTail: boolean,
      campaignStartDate: string | null,
      campaignEndDate: string | null,
      spendAmount: string,
      attributedOrders: number,
      attributedNetSales: string, // Period-Ledger
      cohortNetSales: string,     // Order-Cohort
      cohortRoas: string | null,
      cohortBreakevenRoas: string | null,
      cohortContributionAfterFees: string, // Campaign Contribution After COGS, Ad Spend & Payment Fees
      roas: string | null,        // Period-Ledger supporting
      isUnderperforming: boolean,
    }>,
    underperformanceThresholdDisclosure: string,
    cohortMethodologyDisclosure: string,
  }
  ```
- **Business Rules & Limitations**:
  - Historical `paused` state cannot be inferred prior to `as_of_date` (`2026-11-30`) because `marketing_campaigns` has no `paused_at` column (`isLifecycleDateDerived` explains date-derived active/completed evaluation).
  - Zero-spend refund tails (`isZeroSpendRefundTail = true`) are never flagged as `isUnderperforming`.

---

### Tool 10: `get_risk_signals`

- **Domain Coverage**: Business Risk & Attention Signals
- **Purpose**: Evaluates deterministic threshold rules across margin compression, stockouts, low stock, deadstock capital traps, high-return SKUs, damaged-return COGS memo leakage, active & ended unprofitable paid campaigns, and courier subsidies.
- **Description Provided to Gemini**:
  > *"Retrieve deterministic threshold-based Business Risk Signals ordered by severity (high, medium, info): gross/operating margin compression vs comparison baseline, out-of-stock priority SKUs, low-stock reorder warnings, deadstock capital lockup, high-return SKUs, damaged-return cost leakage memo, active/ended unprofitable paid campaigns, and unrecovered courier delivery subsidies."*
- **Arguments**:
  - Required: None
  - Optional: `preset`, `start_date`, `end_date`, `compare_mode` (default `"pop"`), `severity` (`"all" | "high" | "medium" | "info"`, default `"all"`)
- **Zod Validation Schema**:
  ```ts
  z.object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    compare_mode: CompareModeSchema.default("pop"),
    severity: z.enum(["all", "high", "medium", "info"]).default("all"),
  })
  ```
- **Backing Service / RPC**: `getRiskSignalsReport()` in `src/lib/finance/risk-signals.ts` + route normalization adapter (`/reports/pnl` -> `/reports`, `/products` -> `/inventory`).
- **Read-Only**: `true`
- **Expected Return Structure**:
  ```ts
  {
    period: ResolvedPeriodSummary,
    countsBySeverity: { high: number; medium: number; info: number },
    signals: Array<{
      id: string,
      severity: "high" | "medium" | "info",
      category: RiskSignalCategory,
      title: string,
      summary: string,
      affectedEntityLabel: string,
      metricValue: string,
      thresholdOrBaseline: string,
      routeHref: "/reports" | "/inventory" | "/marketing" | "/sales",
    }>,
  }
  ```
- **Business Rules & Limitations**: Margin compression signals require an active `comparisonSummary` (only available when `compare_mode !== "none"` and baseline lies within dataset bounds).

---

## 4. Missing Capabilities & Required Adapters Identified

| Gap / Capability | Current Location / Status | Required Action in Milestone 4 Stage 2+ | Priority |
|---|---|---|---|
| **1. `buildProductRollups` locked inside UI loader** | `src/lib/inventory/get-inventory-data.ts` (not in `src/lib/finance/inventory.ts`) | Extract/export `buildProductRollups` into `src/lib/finance/inventory.ts` so both `/inventory` UI and `get_product_profitability` share one calculation path. | High |
| **2. Arbitrary two-period comparison** | `period.ts` only computes adjacent `PoP` or `YoY` | Implement deterministic `compare_reporting_periods` adapter composing `getProfitAndLossReport()` for arbitrary Window A vs Window B using `computeMetricDelta`. | High |
| **3. Legacy route strings in `risk-signals.ts`** | Emits `/reports/pnl` & `/products` (`get-dashboard-overview-data.ts` remaps via `RISK_ROUTE_MAP`) | Export canonical route normalizer (or fix `RISK_ROUTE_MAP` reuse) inside `src/lib/ai/adapters/` so AI citations never emit broken URLs. | High |
| **4. Compact AI output serializers** | Milestone 2 reports return full 120-variant arrays or 730 daily columns | Write thin read-only projection wrappers under `src/lib/ai/adapters/` preserving decimal string parity while bounding rows (`<= 20`) and columns (`<= 24`). | High |
| **5. Campaign profitability sub-filter helper** | Filter logic (`underperforming` / `profitable` / `refund_tail`) lives in `src/lib/marketing/get-marketing-data.ts` | Promote pure campaign performance filter predicate to `src/lib/finance/marketing.ts` or shared adapter for `get_campaign_contribution`. | Medium |
| **6. Individual order & movement drilldowns** | `getOrdersDrilldownPage()` (`sales.ts`) and `getVariantMovementLedger()` (`inventory.ts`) exist | **Explicitly deferred from initial 10 tools** in Stage 1 to avoid unnecessary multi-round UUID chasing and bloated logs. May be added in Phase 3 if users ask order-number (`ORD-*`) or receipt-audit questions. | Deferred / Optional |
| **7. Per-state courier cost outside Lagos** | `operating_expenses` settles `COURIER_LAGOS` and `COURIER_INTERSTATE` zone batches only | **Schema / dataset limitation (cannot invent)**: tools must always return `directCourierExpense: null` for non-Lagos states and state the interstate batch disclosure. | Permanent Boundary |
