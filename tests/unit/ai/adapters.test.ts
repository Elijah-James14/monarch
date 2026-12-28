import { describe, expect, it, vi } from "vitest";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingPeriodDbRow,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import * as reportingMod from "../../../src/lib/db/queries/reporting";
import { buildProductRollups, buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import {
  applyCampaignSubFilters,
  buildMarketingAnalyticsFromRows,
} from "../../../src/lib/finance/marketing";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import {
  buildPnlLineVariances,
  buildProfitAndLossFromData,
} from "../../../src/lib/finance/pnl";
import { evaluateDeterministicRiskSignals } from "../../../src/lib/finance/risk-signals";
import { executeCompareReportingPeriods, executeGetProfitAndLoss } from "../../../src/lib/ai/adapters/financial-adapter";
import { executeGetProductProfitability } from "../../../src/lib/ai/adapters/inventory-adapter";
import { executeGetCampaignContribution } from "../../../src/lib/ai/adapters/marketing-adapter";
import { executeGetRiskSignals } from "../../../src/lib/ai/adapters/risk-adapter";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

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

function makeDaily(report_date: string, grossMerch: string, cogs: string, mkt: string): DailyPnlDbRow {
  return {
    report_date,
    order_count: 50,
    order_item_count: 75,
    refund_count: 2,
    gross_merchandise_ex_vat: grossMerch,
    discounts_ex_vat: "100000.00",
    merchandise_refunds_ex_vat: "50000.00",
    gross_cogs: cogs,
    cogs_reversed_restocked: "20000.00",
    delivery_fee_ex_vat: "150000.00",
    delivery_fee_refund_ex_vat: "0.00",
    payment_gateway_fee: "45000.00",
    payment_fee_reversed: "0.00",
    opex_marketing: mkt,
    opex_fulfillment: "400000.00",
    opex_payroll: "800000.00",
    opex_rent: "100000.00",
    opex_software: "50000.00",
    opex_writeoff: "0.00",
    other_non_operating_income: "10000.00",
    finance_costs: "20000.00",
    output_vat_collected: "300000.00",
    output_vat_reversed: "3750.00",
    recoverable_input_vat_inventory: "90000.00",
    recoverable_input_vat_expenses: "25000.00",
    non_recoverable_vat_costs: "10000.00",
  };
}

describe("MONARCH Stage 2 BI Adapters Parity & Bounding", () => {
  it("computes arbitrary two-period comparison identically to Milestone 2 P&L deltas", async () => {
    const janDaily = makeDaily("2026-01-15", "8000000.00", "3200000.00", "400000.00");
    const novDaily = makeDaily("2026-11-15", "11000000.00", "4900000.00", "1100000.00");
    const spy = vi
      .spyOn(reportingMod, "fetchDailyPnlSeries")
      .mockImplementation(async (start, end) =>
        [janDaily, novDaily].filter((r) => r.report_date >= start && r.report_date <= end)
      );

    try {
      const comparison = await executeCompareReportingPeriods(
        {
          mode: "arbitrary_windows",
          preset: "latest_month",
          compare_mode: "pop",
          primary_start_date: "2026-11-01",
          primary_end_date: "2026-11-30",
          baseline_start_date: "2026-01-01",
          baseline_end_date: "2026-01-31",
        },
        { datasetContext: CTX }
      );

      // Direct reference Milestone 2 P&L evaluation
      const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
      const pNov = resolveReportingPeriod({
        bounds,
        preset: "custom",
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        compareMode: "none",
      });
      const pJan = resolveReportingPeriod({
        bounds,
        preset: "custom",
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        compareMode: "none",
      });
      const pnlNov = buildProfitAndLossFromData({
        context: CTX,
        period: pNov,
        dailyRows: [janDaily, novDaily],
      });
      const pnlJan = buildProfitAndLossFromData({
        context: CTX,
        period: pJan,
        dailyRows: [janDaily, novDaily],
      });
      const expectedVariances = buildPnlLineVariances(pnlNov.summary, pnlJan.summary);

      expect(comparison.lineVariances).toEqual(expectedVariances);
      expect(comparison.equalDurationNote).toContain("30 days");
      expect(comparison.equalDurationNote).toContain("31 days");
      expect(comparison.topOpexMovers[0]?.lineKey).toBe("opex_marketing");
      expect(comparison.topOpexMovers[0]?.deltaAmount).toBe("700000.00");
    } finally {
      spy.mockRestore();
    }
  });

  it("caps P&L trend columns to <= 24 monthly buckets when daily 24-month query would return 730 buckets", async () => {
    const spy = vi
      .spyOn(reportingMod, "fetchDailyPnlSeries")
      .mockResolvedValue([makeDaily("2025-06-15", "5000000.00", "2000000.00", "300000.00")]);

    try {
      const res = await executeGetProfitAndLoss(
        {
          preset: "all_24_months",
          granularity: "daily",
          compare_mode: "none",
          include_period_columns: true,
        },
        { datasetContext: CTX }
      );
      expect(res.columns).toHaveLength(24);
      expect(res.columnsGranularityAdjustedNote).toContain("730 columns");
      expect(res.columnsGranularityAdjustedNote).toContain("monthly");
    } finally {
      spy.mockRestore();
    }
  });

  it("reuses shared buildProductRollups for parent-product profitability and bounds outputs to <= 20", async () => {
    const rows: VariantPeriodDbRow[] = Array.from({ length: 25 }, (_, i) => ({
      variant_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      sku: `MNR-SHT-${String(i + 1).padStart(3, "0")}-M-BLK`,
      product_id: `00000000-0000-4000-8000-${String(i + 101).padStart(12, "0")}`,
      sku_prefix: `MNR-SHT-${String(i + 1).padStart(3, "0")}`,
      product_name: `Lagos Shirt ${i + 1}`,
      collection_name: "Core Tailored",
      season_tag: "All-Season",
      category_slug: "shirts",
      category_name: "Shirts",
      category_sort_order: 1,
      return_alert_threshold: "0.0900",
      size: "M",
      color: "Black",
      retail_price_vat_incl: "30000.00",
      reorder_point: 5,
      units_sold: 10 + i,
      gross_sales_ex_vat: `${(10 + i) * 30000}.00`,
      discounts_ex_vat: "0.00",
      net_sales_before_refunds_ex_vat: `${(10 + i) * 30000}.00`,
      gross_cogs: `${(10 + i) * 12000}.00`,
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
      on_hand_qty_as_of_end: 15,
      moving_avg_cost_as_of_end: "12000.0000",
      inventory_value_as_of_end: "180000.00",
      first_stock_date_wat: "2024-12-01",
      trailing_30d_units_sold: 10,
      trailing_60d_units_sold: 20,
      trailing_90d_units_sold: 30,
    }));

    const spy = vi
      .spyOn(reportingMod, "fetchVariantPeriodMetrics")
      .mockResolvedValue(rows);

    try {
      const adapterRes = await executeGetProductProfitability(
        {
          preset: "latest_month",
          grain: "product",
          sort_by: "gross_profit",
          sort_dir: "desc",
          limit: 20,
        },
        { datasetContext: CTX }
      );

      const period = resolveReportingPeriod({
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        preset: "latest_month",
        compareMode: "none",
      });
      const baseInv = buildProductInventoryAnalytics({
        period,
        rows,
        earliestDate: CTX.earliestDate,
        asOfDate: CTX.asOfDate,
      });
      const directRollups = buildProductRollups(
        baseInv.variants,
        baseInv.totals.totalInventoryValuation
      ).rollups;

      expect(adapterRes.products).toHaveLength(20);
      expect(adapterRes.totalMatchingProductsCount).toBe(25);
      expect(adapterRes.products?.[0]?.merchandiseGrossProfit).toBe(
        directRollups.sort((a, b) => Number(b.merchandiseGrossProfit) - Number(a.merchandiseGrossProfit))[0]
          ?.merchandiseGrossProfit
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("reuses shared applyCampaignSubFilters, preserves summary totals when truncated, and normalizes risk routes", async () => {
    const campaignRows: MarketingPeriodDbRow[] = Array.from({ length: 12 }, (_, idx) => ({
      channel_id: "00000000-0000-4000-8000-000000000201",
      channel_slug: "meta_ads",
      channel_name: "Meta & Instagram Ads",
      is_paid_channel: true,
      campaign_id: `00000000-0000-4000-8000-${String(idx + 301).padStart(12, "0")}`,
      campaign_code: `CMP-${idx + 1}`,
      campaign_name: `Campaign ${idx + 1}`,
      campaign_objective: "Conversions",
      campaign_status: "active",
      campaign_start_date: "2026-10-01",
      campaign_end_date: null,
      spend_amount: "500000.00",
      impressions: 50000,
      clicks: 900,
      attributed_orders: 8,
      attributed_gross_sales_ex_vat: "600000.00",
      attributed_discounts_ex_vat: "0.00",
      attributed_net_before_refunds_ex_vat: "600000.00",
      attributed_refunds_ex_vat: "0.00",
      attributed_gross_cogs: "350000.00",
      attributed_cogs_reversed: "0.00",
      attributed_payment_fees: "15000.00",
      cohort_refunds_ex_vat: "0.00",
      cohort_cogs_reversed: "0.00",
      cohort_payment_fees: "15000.00",
    }));

    const mktSpy = vi
      .spyOn(reportingMod, "fetchMarketingPeriodMetrics")
      .mockResolvedValue(campaignRows);
    const dailyMktSpy = vi
      .spyOn(reportingMod, "fetchMarketingDailyChannelMetrics")
      .mockResolvedValue([]);
    const pnlSpy = vi
      .spyOn(reportingMod, "fetchDailyPnlSeries")
      .mockResolvedValue([
        makeDaily("2026-10-15", "20000000.00", "8000000.00", "500000.00"),
        makeDaily("2026-11-15", "20000000.00", "11000000.00", "3000000.00"),
      ]);
    const invSpy = vi
      .spyOn(reportingMod, "fetchVariantPeriodMetrics")
      .mockResolvedValue([]);

    try {
      const adapterCamp = await executeGetCampaignContribution(
        {
          preset: "latest_month",
          campaign_status: "all",
          performance_filter: "underperforming",
          sort_by: "net_contribution",
          limit: 5,
        },
        { datasetContext: CTX }
      );

      const period = resolveReportingPeriod({
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        preset: "latest_month",
        compareMode: "none",
      });
      const expectedFiltered = applyCampaignSubFilters(
        buildMarketingAnalyticsFromRows({
          period,
          rows: campaignRows,
          cohortCutoffDate: CTX.asOfDate,
        }),
        { performanceFilter: "underperforming" }
      );

      expect(adapterCamp.campaigns).toHaveLength(5);
      expect(adapterCamp.totalMatchingCampaignsCount).toBe(12);
      expect(adapterCamp.filteredSummary).toEqual(expectedFiltered.filteredCampaignSummary);

      const riskRes = await executeGetRiskSignals(
        { preset: "latest_month", compare_mode: "pop", severity: "all" },
        { datasetContext: CTX }
      );
      const rawSignals = evaluateDeterministicRiskSignals({
        pnlReport: buildProfitAndLossFromData({
          context: CTX,
          period: resolveReportingPeriod({
            bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
            preset: "latest_month",
            compareMode: "pop",
          }),
          dailyRows: [
            makeDaily("2026-10-15", "20000000.00", "8000000.00", "500000.00"),
            makeDaily("2026-11-15", "20000000.00", "11000000.00", "3000000.00"),
          ],
        }),
        inventoryReport: buildProductInventoryAnalytics({
          period,
          rows: [],
          earliestDate: CTX.earliestDate,
          asOfDate: CTX.asOfDate,
        }),
        marketingReport: expectedFiltered,
      });

      expect(rawSignals.some((s) => s.recommendedRoute === "/reports/pnl")).toBe(true);
      expect(riskRes.signals.every((s) => s.routeHref !== ("/reports/pnl" as never))).toBe(true);
      expect(riskRes.signals.some((s) => s.routeHref === "/reports")).toBe(true);
    } finally {
      mktSpy.mockRestore();
      dailyMktSpy.mockRestore();
      pnlSpy.mockRestore();
      invSpy.mockRestore();
    }
  });
});
