import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as envMod from "../../../src/lib/config/env";
import * as reportingQueries from "../../../src/lib/db/queries/reporting";
import { ExecutiveKpiStrip } from "../../../src/components/dashboard/executive-kpi-strip";
import { InventoryHighlightsSection } from "../../../src/components/dashboard/inventory-highlights-section";
import { MarketingHighlightsSection } from "../../../src/components/dashboard/marketing-highlights-section";
import { PeriodControlBar } from "../../../src/components/dashboard/period-control-bar";
import { ProfitabilityBreakdown } from "../../../src/components/dashboard/profitability-breakdown";
import { RevenueProfitabilityChart } from "../../../src/components/dashboard/revenue-profitability-chart";
import {
  formatRiskCurrencyText,
  RiskSignalsSection,
} from "../../../src/components/dashboard/risk-signals-section";
import {
  composeDashboardOverviewPayload,
  getDashboardOverviewData,
  resolveDashboardModuleTarget,
} from "../../../src/lib/dashboard/get-dashboard-overview-data";
import {
  buildDashboardHref,
  parseOverviewSearchParams,
  resolveDefaultGranularityForPreset,
} from "../../../src/lib/dashboard/overview-params";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingPeriodDbRow,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import { buildMarketingAnalyticsFromRows } from "../../../src/lib/finance/marketing";
import { buildBusinessOverviewFromReports } from "../../../src/lib/finance/overview";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildProfitAndLossFromData } from "../../../src/lib/finance/pnl";
import { d, ZERO } from "../../../src/lib/finance/precision";
import {
  evaluateDeterministicRiskSignals,
  type RiskSignal,
} from "../../../src/lib/finance/risk-signals";
import { findNavigationItemByPath } from "../../../src/lib/navigation";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

const CTX: DatasetContextInfo = {
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
  seedVersion: "monarch-v1-24m",
  taxProfiles: [...TAX_PROFILES],
};

const META: WorkspaceMetadata = {
  connected: true,
  businessName: CTX.businessName,
  currencyCode: CTX.currencyCode,
  timezone: CTX.timezone,
  earliestDate: CTX.earliestDate,
  asOfDate: CTX.asOfDate,
  seedVersion: CTX.seedVersion,
};

function makeDaily(
  report_date: string,
  netMerch: string,
  cogs: string,
  opexMkt: string,
  overrides?: Partial<DailyPnlDbRow>
): DailyPnlDbRow {
  return {
    report_date,
    order_count: 100,
    order_item_count: 150,
    refund_count: 5,
    gross_merchandise_ex_vat: netMerch,
    discounts_ex_vat: "0.00",
    merchandise_refunds_ex_vat: "0.00",
    gross_cogs: cogs,
    cogs_reversed_restocked: "0.00",
    delivery_fee_ex_vat: "200000.00",
    delivery_fee_refund_ex_vat: "0.00",
    payment_gateway_fee: "100000.00",
    payment_fee_reversed: "0.00",
    opex_marketing: opexMkt,
    opex_fulfillment: "600000.00",
    opex_payroll: "1000000.00",
    opex_rent: "0.00",
    opex_software: "0.00",
    opex_writeoff: "0.00",
    other_non_operating_income: "50000.00",
    finance_costs: "80000.00",
    output_vat_collected: "1500000.00",
    output_vat_reversed: "0.00",
    recoverable_input_vat_inventory: "400000.00",
    recoverable_input_vat_expenses: "100000.00",
    non_recoverable_vat_costs: "25000.00",
    ...overrides,
  };
}

function makeVariant(
  overrides: Partial<VariantPeriodDbRow> &
    Pick<VariantPeriodDbRow, "variant_id" | "sku">
): VariantPeriodDbRow {
  return {
    product_id: "00000000-0000-4000-8000-000000000101",
    sku_prefix: "MNR-SH-001",
    product_name: "Abuja Cotton Poplin Shirt",
    collection_name: "Core Tailored",
    season_tag: "All-Season",
    category_slug: "shirts",
    category_name: "Shirts",
    category_sort_order: 1,
    return_alert_threshold: "0.0900",
    size: "L",
    color: "White",
    retail_price_vat_incl: "45000.00",
    reorder_point: 5,
    units_sold: 20,
    gross_sales_ex_vat: "900000.00",
    discounts_ex_vat: "0.00",
    net_sales_before_refunds_ex_vat: "900000.00",
    gross_cogs: "400000.00",
    units_restocked: 0,
    units_damaged_non_restock: 0,
    goodwill_refund_count: 0,
    refunds_ex_vat: "0.00",
    cogs_reversed: "0.00",
    period_damaged_cost_memo: "0.00",
    cohort_units_restocked: 0,
    cohort_units_damaged_non_restock: 0,
    cohort_goodwill_refund_count: 0,
    cohort_refunds_ex_vat: "0.00",
    cohort_damaged_cost_memo: "0.00",
    on_hand_qty_as_of_end: 18,
    moving_avg_cost_as_of_end: "20000.0000",
    inventory_value_as_of_end: "360000.00",
    first_stock_date_wat: "2024-12-01",
    trailing_30d_units_sold: 20,
    trailing_60d_units_sold: 40,
    trailing_90d_units_sold: 60,
    ...overrides,
  };
}

function makeCampaign(
  overrides: Partial<MarketingPeriodDbRow> &
    Pick<
      MarketingPeriodDbRow,
      "campaign_id" | "campaign_code" | "campaign_name" | "campaign_status"
    >
): MarketingPeriodDbRow {
  return {
    channel_id: "00000000-0000-4000-8000-000000000201",
    channel_slug: "meta_ads",
    channel_name: "Meta Ads",
    is_paid_channel: true,
    campaign_objective: "Conversions",
    campaign_start_date: "2026-10-01",
    campaign_end_date: null,
    spend_amount: "450000.00",
    impressions: 90000,
    clicks: 1800,
    attributed_orders: 12,
    attributed_gross_sales_ex_vat: "650000.00",
    attributed_discounts_ex_vat: "0.00",
    attributed_net_before_refunds_ex_vat: "650000.00",
    attributed_refunds_ex_vat: "0.00",
    attributed_gross_cogs: "350000.00",
    attributed_cogs_reversed: "0.00",
    attributed_payment_fees: "15000.00",
    cohort_refunds_ex_vat: "0.00",
    cohort_cogs_reversed: "0.00",
    cohort_payment_fees: "15000.00",
    ...overrides,
  };
}

describe("Business Overview Dashboard Params & Composition", () => {
  it("parses valid URL presets, swaps reversed custom ranges, and normalizes invalid query params without crashing", () => {
    const def = parseOverviewSearchParams(
      {},
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    expect(def.preset).toBe("latest_month");
    expect(def.granularity).toBe("daily");
    expect(def.granularitySource).toBe("auto");
    expect(def.compareMode).toBe("pop");
    expect(def.paramNotices).toEqual([]);

    const swappedCustom = parseOverviewSearchParams(
      {
        preset: "custom",
        start: "2026-08-31",
        end: "2026-01-01",
        compare: "yoy",
      },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    expect(swappedCustom.preset).toBe("custom");
    expect(swappedCustom.startDate).toBe("2026-01-01");
    expect(swappedCustom.endDate).toBe("2026-08-31");
    expect(swappedCustom.granularity).toBe("monthly");
    expect(swappedCustom.compareMode).toBe("yoy");
    expect(swappedCustom.paramNotices).toHaveLength(1);

    const invalid = parseOverviewSearchParams(
      { preset: "bogus", granularity: "hourly", compare: "unknown" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    expect(invalid.preset).toBe("latest_month");
    expect(invalid.granularity).toBe("daily");
    expect(invalid.compareMode).toBe("pop");
    expect(invalid.paramNotices).toHaveLength(3);

    // Clamped custom dates must calculate default granularity AFTER clamping (P2-5)
    const clampedOutOfBounds = parseOverviewSearchParams(
      { preset: "custom", start: "2024-01-01", end: "2024-06-01" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    expect(clampedOutOfBounds.startDate).toBe("2024-12-01");
    expect(clampedOutOfBounds.endDate).toBe("2024-12-01");
    expect(clampedOutOfBounds.granularity).toBe("daily");
    expect(clampedOutOfBounds.paramNotices.some((n) => n.includes("clamped"))).toBe(true);

    expect(resolveDefaultGranularityForPreset("qtd")).toBe("weekly");
    expect(resolveDefaultGranularityForPreset("ytd")).toBe("monthly");
    expect(
      buildDashboardHref({
        preset: "latest_month",
        compareMode: "pop",
      })
    ).toBe("/dashboard");
    expect(
      buildDashboardHref({
        preset: "ytd",
        granularity: "monthly",
        compareMode: "yoy",
      })
    ).toBe("/dashboard?preset=ytd&granularity=monthly&compare=yoy");
  });

  it("maps every RiskSignal recommendedRoute to an existing navigation module route", () => {
    const routes: Array<RiskSignal["recommendedRoute"]> = [
      "/reports/pnl",
      "/products",
      "/marketing",
      "/sales",
    ];
    for (const r of routes) {
      const target = resolveDashboardModuleTarget(r);
      const navMatch = findNavigationItemByPath(target.href);
      expect(navMatch).not.toBeNull();
      expect(navMatch?.href).toBe(target.href);
    }
  });

  it("composes authoritative KPIs, P&L breakdown (including PBT), chart trend, highlights, and risk groups without recalculation", () => {
    const parsed = parseOverviewSearchParams(
      { preset: "latest_month", granularity: "daily", compare: "pop" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: parsed.preset,
      granularity: parsed.granularity,
      compareMode: parsed.compareMode,
    });

    const dailyRows: DailyPnlDbRow[] = [
      makeDaily("2026-10-10", "22000000.00", "9000000.00", "3200000.00"),
      makeDaily("2026-11-10", "20000000.00", "11000000.00", "5200000.00"),
    ];
    const pnlReport = buildProfitAndLossFromData({ context: CTX, period, dailyRows });

    const inventoryRows: VariantPeriodDbRow[] = [
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000011",
        sku: "MNR-SH-OOS",
        on_hand_qty_as_of_end: 0,
        inventory_value_as_of_end: "0.00",
        trailing_30d_units_sold: 14,
      }),
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000012",
        sku: "MNR-CH-LOW",
        category_slug: "chinos",
        category_name: "Chinos",
        category_sort_order: 3,
        on_hand_qty_as_of_end: 3,
        reorder_point: 6,
        inventory_value_as_of_end: "60000.00",
      }),
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000013",
        sku: "MNR-JK-DEAD",
        category_slug: "jackets",
        category_name: "Jackets",
        category_sort_order: 4,
        units_sold: 0,
        gross_sales_ex_vat: "0.00",
        net_sales_before_refunds_ex_vat: "0.00",
        gross_cogs: "0.00",
        on_hand_qty_as_of_end: 15,
        inventory_value_as_of_end: "750000.00",
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 0,
        trailing_90d_units_sold: 0,
      }),
    ];
    const inventoryReport = buildProductInventoryAnalytics({
      period,
      rows: inventoryRows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });

    const marketingReport = buildMarketingAnalyticsFromRows({
      period,
      rows: [
        makeCampaign({
          campaign_id: "00000000-0000-4000-8000-000000000301",
          campaign_code: "CMP-ACTIVE-LOSS",
          campaign_name: "Festive Outerwear Push",
          campaign_status: "active",
        }),
      ],
      dailyChannelRows: [],
    });

    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });

    const composed = composeDashboardOverviewPayload({
      metadata: META,
      params: parsed,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
      pnlReport,
      inventoryReport,
      marketingReport,
      riskSignals,
      previousInventoryValuation: "700000.00",
    });

    const directOverview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals,
      previousInventoryValuation: "700000.00",
    });

    // Exact parity between Overview engine & composed dashboard payload
    expect(composed.overview.kpis).toEqual(directOverview.kpis);
    expect(composed.overview.profitabilityTrend).toEqual(directOverview.profitabilityTrend);
    expect(composed.overview.riskSignals).toEqual(directOverview.riskSignals);

    // Trend columns reconcile to P&L summary net sales and operating profit to exact kobo
    const trendSales = composed.overview.profitabilityTrend.reduce(
      (sum, pt) => sum.plus(d(pt.netMerchandiseSales)),
      ZERO
    );
    const trendNpat = composed.overview.profitabilityTrend.reduce(
      (sum, pt) => sum.plus(d(pt.netProfitAfterTax)),
      ZERO
    );
    expect(trendSales.toFixed(2)).toBe(composed.pnlSummary.netMerchandiseSales);
    expect(trendNpat.toFixed(2)).toBe(composed.pnlSummary.netProfitAfterTax);

    // P&L breakdown includes all required lines including Total Operating Revenue, PBT & illustrative tax (P2-1)
    const lineKeys = composed.pnlBreakdownRows.map((r) => r.lineKey);
    expect(lineKeys).toContain("gross_merchandise_sales");
    expect(lineKeys).toContain("net_merchandise_sales");
    expect(lineKeys).toContain("merchandise_gross_profit");
    expect(lineKeys).toContain("delivery_fee_income");
    expect(lineKeys).toContain("total_operating_revenue");
    expect(lineKeys).toContain("total_operating_expenses");
    expect(lineKeys).toContain("operating_profit_ebit");
    expect(lineKeys).toContain("other_non_operating_income");
    expect(lineKeys).toContain("finance_costs");
    expect(lineKeys).toContain("profit_before_tax");
    expect(lineKeys).toContain("illustrative_tax_provisions");
    expect(lineKeys).toContain("net_profit_after_tax");

    // Verify UI rendering across every Dashboard section with exact Naira formatting & disclosures
    const controlsHtml = renderToStaticMarkup(
      React.createElement(PeriodControlBar, {
        period: composed.overview.period,
        parsedParams: composed.params,
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        comparisonCapabilities: composed.comparisonCapabilities,
      })
    );
    expect(controlsHtml).toContain("2026-11-01 to 2026-11-30");
    expect(controlsHtml).toContain("Last 12M");
    expect(controlsHtml).toContain(">Auto<");

    const kpiHtml = renderToStaticMarkup(
      React.createElement(ExecutiveKpiStrip, {
        kpis: composed.overview.kpis,
        period: composed.overview.period,
      })
    );
    expect(kpiHtml).toContain("₦20,000,000.00");
    expect(kpiHtml).toContain("₦9,000,000.00");
    expect(kpiHtml).toContain("Illustrative");
    expect(kpiHtml).toContain("As of 2026-10-31");

    // Chart shows taxAllocationDisclosure for quarterly & monthly granularities too (P3-3)
    const chartHtml = renderToStaticMarkup(
      React.createElement(RevenueProfitabilityChart, {
        trend: composed.overview.profitabilityTrend,
        granularity: "quarterly",
        taxAllocationDisclosure: composed.overview.disclosures.taxAllocationMethodology,
      })
    );
    expect(chartHtml).toContain("Revenue &amp; Profitability Trajectory");
    expect(chartHtml).toContain("Net Merchandise Sales (Revenue Bar)");
    expect(chartHtml).toContain("Period Table");
    expect(chartHtml).toContain("Authoritative illustrative taxes (CIT, TET, Development Levy) are calculated");
    expect(chartHtml).toContain("Negative allocated tax in a loss-making bucket");

    const pnlHtml = renderToStaticMarkup(
      React.createElement(ProfitabilityBreakdown, {
        rows: composed.pnlBreakdownRows,
        summary: composed.pnlSummary,
        comparisonSummary: composed.pnlComparisonSummary,
        period: composed.overview.period,
        disclosures: composed.overview.disclosures,
      })
    );
    expect(pnlHtml).toContain("Memo: Total Operating Revenue");
    expect(pnlHtml).toContain("Profit Before Tax (PBT)");
    expect(pnlHtml).toContain("Less: Illustrative Tax Provisions (Estimated)");
    expect(pnlHtml).toContain("Non-Recoverable VAT in Costs/Expenses (Memo):");
    expect(pnlHtml).toContain("VAT Reconciliation Memo Disclosure:");
    expect(pnlHtml).toContain("opening VAT credits, payments, and tax-account adjustments");
    expect(pnlHtml).toContain("ledger-total-rule");
    expect(pnlHtml).toContain("(₦11,000,000.00)");

    const invHtml = renderToStaticMarkup(
      React.createElement(InventoryHighlightsSection, {
        inventory: composed.inventoryHighlights,
        periodEndDate: composed.overview.period.endDate,
      })
    );
    expect(invHtml).toContain("Stock Valuation (As of 2026-11-30)");
    expect(invHtml).toContain("MNR-SH-OOS");
    expect(invHtml).toContain("MNR-CH-LOW");
    expect(invHtml).toContain("MNR-JK-DEAD");
    expect(invHtml).toContain("href=\"/inventory\"");

    const mktHtml = renderToStaticMarkup(
      React.createElement(MarketingHighlightsSection, {
        marketing: composed.marketingHighlights,
        period: composed.overview.period,
      })
    );
    expect(mktHtml).toContain("Deterministic Single-Touch Last-Click Attribution");
    expect(mktHtml).toContain("Cohort Cutoff: 2026-11-30");
    expect(mktHtml).toContain("Campaign Contribution After COGS, Ad Spend &amp; Payment Fees:");
    expect(mktHtml).toContain("Festive Outerwear Push");
    expect(mktHtml).toContain("₦450,000.00");

    const riskHtml = renderToStaticMarkup(
      React.createElement(RiskSignalsSection, {
        groups: composed.riskSignalGroups,
        totalSignals: composed.overview.riskSignals.length,
      })
    );
    expect(riskHtml).not.toContain("((");
    expect(riskHtml).toContain("High Priority");
    expect(riskHtml).toContain("Watchlist &amp; Reorder");
    expect(riskHtml).toContain("href=\"/reports\"");
    expect(riskHtml).toContain("href=\"/inventory\"");
    expect(riskHtml).toContain("href=\"/marketing\"");
  });

  it("renders disabled YoY state, incomplete-period warning, and zero-signal healthy state cleanly", () => {
    const parsed = parseOverviewSearchParams(
      { preset: "ytd", granularity: "monthly", compare: "pop" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "ytd",
      granularity: "monthly",
      compareMode: "pop",
    });

    const controlsHtml = renderToStaticMarkup(
      React.createElement(PeriodControlBar, {
        period,
        parsedParams: parsed,
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        comparisonCapabilities: {
          yoyAvailable: false,
          yoyUnavailableReason: "Requires 12+ months prior baseline within dataset bounds",
        },
      })
    );
    expect(controlsHtml).toContain("Incomplete year-to-date through 2026-11-30");
    expect(controlsHtml).toContain("Equivalent elapsed-day comparison");
    expect(controlsHtml).toContain("disabled=\"\"");

    // When yoy is unavailable (e.g. All 24M + compare=yoy in URL), Previous Year pill must NEVER be both pressed and disabled (P2-6)
    const all24Parsed = parseOverviewSearchParams(
      { preset: "all_24_months", compare: "yoy" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    const all24Period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "all_24_months",
      granularity: "monthly",
      compareMode: "yoy",
    });
    const blockedYoyHtml = renderToStaticMarkup(
      React.createElement(PeriodControlBar, {
        period: all24Period,
        parsedParams: all24Parsed,
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        comparisonCapabilities: {
          yoyAvailable: false,
          yoyUnavailableReason: "Requires 12+ months prior baseline within dataset bounds",
        },
      })
    );
    expect(blockedYoyHtml).not.toMatch(/aria-pressed="true"[^>]*disabled=""[^>]*>Previous Year/);

    const emptyRiskHtml = renderToStaticMarkup(
      React.createElement(RiskSignalsSection, {
        groups: [],
        totalSignals: 0,
      })
    );
    expect(emptyRiskHtml).toContain("No profitability or inventory risk alerts breached thresholds");
  });

  it("handles missing Supabase env and zero-activity empty periods gracefully without NaN or crashes", async () => {
    vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValueOnce(false);
    const unavailable = await getDashboardOverviewData({});
    expect(unavailable.status).toBe("unavailable");

    vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValueOnce(true);
    vi.spyOn(reportingQueries, "fetchDatasetContext").mockResolvedValueOnce(CTX);
    vi.spyOn(reportingQueries, "fetchDailyPnlSeries").mockResolvedValueOnce([]);
    vi.spyOn(reportingQueries, "fetchVariantPeriodMetrics").mockResolvedValueOnce([]);
    vi.spyOn(reportingQueries, "fetchMarketingPeriodMetrics").mockResolvedValueOnce([]);
    vi.spyOn(reportingQueries, "fetchMarketingDailyChannelMetrics").mockResolvedValueOnce([]);

    const emptyRes = await getDashboardOverviewData({
      preset: "latest_month",
      compare: "none",
    });
    expect(emptyRes.status).toBe("empty");
    if (emptyRes.status === "empty") {
      expect(emptyRes.reason).toContain("2026-11-01 to 2026-11-30");
    }

    vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValueOnce(true);
    vi.spyOn(reportingQueries, "fetchDatasetContext").mockRejectedValueOnce(
      new Error('PostgREST detail: column "internal_secret" missing')
    );
    const errRes = await getDashboardOverviewData({});
    expect(errRes.status).toBe("unavailable");
    if (errRes.status === "unavailable") {
      expect(errRes.reason).not.toContain("PostgREST");
      expect(errRes.reason).not.toContain("internal_secret");
    }
  });

  it("handles negative COGS/payment reversals without '--' Decimal crash, renders OpEx section header, and normalizes RiskSignal NGN formatting", () => {
    const parsed = parseOverviewSearchParams(
      { preset: "latest_month", granularity: "daily", compare: "none" },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      granularity: "daily",
      compareMode: "none",
    });

    // Net COGS = 10000 - 30000 = -20000.00; Net gateway fee = 1000 - 5000 = -4000.00
    const reversalDay = makeDaily("2026-11-12", "500000.00", "10000.00", "0.00", {
      cogs_reversed_restocked: "30000.00",
      payment_gateway_fee: "1000.00",
      payment_fee_reversed: "5000.00",
    });
    const pnlReport = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [reversalDay],
    });
    const inventoryReport = buildProductInventoryAnalytics({ period, rows: [] });
    const marketingReport = buildMarketingAnalyticsFromRows({ period, rows: [] });

    const composed = composeDashboardOverviewPayload({
      metadata: META,
      params: parsed,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
      pnlReport,
      inventoryReport,
      marketingReport,
      riskSignals: [],
      previousInventoryValuation: null,
    });

    const cogsRow = composed.pnlBreakdownRows.find((r) => r.lineKey === "cogs")!;
    expect(cogsRow.current).toBe("20000.00");
    expect(
      composed.pnlBreakdownRows.some(
        (r) => r.lineKey === "opex_section_header" && r.isSectionHeader
      )
    ).toBe(true);

    const pnlHtml = renderToStaticMarkup(
      React.createElement(ProfitabilityBreakdown, {
        rows: composed.pnlBreakdownRows,
        summary: composed.pnlSummary,
        comparisonSummary: composed.pnlComparisonSummary,
        period: composed.overview.period,
        disclosures: composed.overview.disclosures,
      })
    );
    expect(pnlHtml).toContain("Less: Operating Expenses");
    expect(pnlHtml).toContain("₦20,000.00");

    expect(formatRiskCurrencyText("₦750000.00")).toBe("₦750,000.00");
    expect(formatRiskCurrencyText("2.11x (₦-983530.82)")).toBe("2.11x ((₦983,530.82))");
    expect(formatRiskCurrencyText("-₦4971117.16 (53.67% unrecovered)")).toBe(
      "(₦4,971,117.16) (53.67% unrecovered)"
    );
  });
});
