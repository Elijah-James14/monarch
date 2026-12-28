import { describe, expect, it } from "vitest";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingPeriodDbRow,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import { buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import { buildMarketingAnalyticsFromRows } from "../../../src/lib/finance/marketing";
import { buildBusinessOverviewFromReports } from "../../../src/lib/finance/overview";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildProfitAndLossFromData } from "../../../src/lib/finance/pnl";
import { evaluateDeterministicRiskSignals } from "../../../src/lib/finance/risk-signals";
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
    other_non_operating_income: "0.00",
    finance_costs: "0.00",
    output_vat_collected: "0.00",
    output_vat_reversed: "0.00",
    recoverable_input_vat_inventory: "0.00",
    recoverable_input_vat_expenses: "0.00",
    non_recoverable_vat_costs: "0.00",
    ...overrides,
  };
}

function makeVariant(
  overrides: Partial<VariantPeriodDbRow> & Pick<VariantPeriodDbRow, "variant_id" | "sku">
): VariantPeriodDbRow {
  return {
    product_id: "00000000-0000-4000-8000-000000000101",
    sku_prefix: "MNR-TST-001",
    product_name: "Test Garment",
    collection_name: "Core Tailored",
    season_tag: "All-Season",
    category_slug: "shirts",
    category_name: "Shirts",
    category_sort_order: 1,
    return_alert_threshold: "0.0900",
    size: "M",
    color: "Ivory",
    retail_price_vat_incl: "26500.00",
    reorder_point: 5,
    units_sold: 10,
    gross_sales_ex_vat: "250000.00",
    discounts_ex_vat: "0.00",
    net_sales_before_refunds_ex_vat: "250000.00",
    gross_cogs: "120000.00",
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
    on_hand_qty_as_of_end: 20,
    moving_avg_cost_as_of_end: "12000.0000",
    inventory_value_as_of_end: "240000.00",
    first_stock_date_wat: "2024-12-01",
    trailing_30d_units_sold: 10,
    trailing_60d_units_sold: 20,
    trailing_90d_units_sold: 30,
    ...overrides,
  };
}

function makeCampaign(
  overrides: Partial<MarketingPeriodDbRow> &
    Pick<MarketingPeriodDbRow, "campaign_id" | "campaign_code" | "campaign_name" | "campaign_status">
): MarketingPeriodDbRow {
  return {
    channel_id: "00000000-0000-4000-8000-000000000201",
    channel_slug: "tiktok_ads",
    channel_name: "TikTok Ads",
    is_paid_channel: true,
    campaign_objective: "Prospecting",
    campaign_start_date: "2026-10-01",
    campaign_end_date: null,
    spend_amount: "500000.00",
    impressions: 50000,
    clicks: 1000,
    attributed_orders: 10,
    attributed_gross_sales_ex_vat: "600000.00",
    attributed_discounts_ex_vat: "0.00",
    attributed_net_before_refunds_ex_vat: "600000.00",
    attributed_refunds_ex_vat: "0.00",
    attributed_gross_cogs: "300000.00",
    attributed_cogs_reversed: "0.00",
    attributed_payment_fees: "10000.00",
    cohort_refunds_ex_vat: "0.00",
    cohort_cogs_reversed: "0.00",
    cohort_payment_fees: "10000.00",
    ...overrides,
  };
}

describe("Business Overview & Deterministic Risk Signals", () => {
  it("detects margin compression, accurate delivery subsidy wording, and builds unified KPI/bridge overview", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      compareMode: "pop",
    });

    const dailyRows: DailyPnlDbRow[] = [
      // Prior month (Oct 2026): high margin (60% GP, 32% EBIT)
      makeDaily("2026-10-15", "20000000.00", "8000000.00", "3000000.00"),
      // Current month (Nov 2026): compressed margin (45% GP, 11% EBIT) & 66.67% unrecovered courier share
      makeDaily("2026-11-15", "20000000.00", "11000000.00", "5200000.00"),
    ];

    const pnlReport = buildProfitAndLossFromData({ context: CTX, period, dailyRows });
    const inventoryReport = buildProductInventoryAnalytics({ period, rows: [] });
    const marketingReport = buildMarketingAnalyticsFromRows({ period, rows: [] });

    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });

    expect(riskSignals.some((s) => s.id === "margin_gross_compression")).toBe(true);
    expect(riskSignals.some((s) => s.id === "margin_operating_compression")).toBe(true);

    const deliverySignal = riskSignals.find((s) => s.id === "delivery_net_subsidy")!;
    expect(deliverySignal).toBeDefined();
    expect(deliverySignal.summary).toContain("recovered 33.33% of courier fulfillment expense");
    expect(deliverySignal.summary).toContain("leaving 66.67%");
    expect(deliverySignal.summary).not.toMatch(/exceeded .* by 66\.67%/i);

    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals,
      previousInventoryValuation: "50000000.00",
    });

    expect(overview.kpis.merchandiseGrossMarginPct.deltaPercentagePoints).toBe("-15.00");
    expect(overview.kpis.netMerchandiseSales.current).toBe(pnlReport.summary.netMerchandiseSales);
    expect(overview.marginBridgeWaterfall[0]?.amount).toBe("20000000.00");
    expect(overview.marginBridgeWaterfall[overview.marginBridgeWaterfall.length - 1]?.amount).toBe(
      pnlReport.summary.netProfitAfterTax
    );
  });

  it("restricts unprofitable_marketing alerts to active campaigns, handles subsidy/margin boundaries, and separates cohort return risk from damaged-return leakage memo", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      compareMode: "pop",
    });

    // Delivery threshold test: 24.99% unrecovered must NOT fire; 25.00% MUST fire; margin diff -1.99 pp silent vs -2.00 pp fires
    const pnlNearThreshold = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [
        makeDaily("2026-10-15", "10000000.00", "4801000.00", "1000000.00", {
          delivery_fee_ex_vat: "750100.00",
          opex_fulfillment: "1000000.00",
        }),
        makeDaily("2026-11-15", "10000000.00", "5000000.00", "1000000.00", {
          delivery_fee_ex_vat: "750100.00", // 24.99% unrecovered < 25.00%
          opex_fulfillment: "1000000.00",
        }),
      ],
    });
    const silentBoundarySignals = evaluateDeterministicRiskSignals({
      pnlReport: pnlNearThreshold,
      inventoryReport: buildProductInventoryAnalytics({ period, rows: [] }),
      marketingReport: buildMarketingAnalyticsFromRows({ period, rows: [] }),
    });
    expect(silentBoundarySignals.some((s) => s.id === "delivery_net_subsidy")).toBe(false);
    expect(silentBoundarySignals.some((s) => s.id === "margin_gross_compression")).toBe(false);

    // Exact 25.00% unrecovered + active vs completed campaigns + OOS 30/90d + cohort return risk + damaged leakage memo
    const pnlAtThreshold = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [
        makeDaily("2026-10-15", "10000000.00", "4800000.00", "1000000.00"),
        makeDaily("2026-11-15", "10000000.00", "5000000.00", "1000000.00", {
          delivery_fee_ex_vat: "750000.00", // exactly 25.00% unrecovered
          opex_fulfillment: "1000000.00",
        }),
      ],
    });

    const invRows: VariantPeriodDbRow[] = [
      // OOS SKU with 0 30d sales but 12 90d sales -> still prioritized high severity
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000001",
        sku: "MNR-OOS-90D",
        on_hand_qty_as_of_end: 0,
        moving_avg_cost_as_of_end: "0.0000",
        inventory_value_as_of_end: "0.00",
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 4,
        trailing_90d_units_sold: 12,
      }),
      // High cohort return SKU (2 restocked, 1 damaged cohort vs DIFFERENT period counts 4 restocked, 2 damaged)
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000002",
        sku: "MNR-COHORT-HIGH",
        units_sold: 10,
        units_restocked: 4,
        units_damaged_non_restock: 2,
        period_damaged_cost_memo: "24000.00",
        cohort_units_restocked: 2,
        cohort_units_damaged_non_restock: 1,
        cohort_damaged_cost_memo: "12000.00",
      }),
      // Low volume SKU (< 5 sold) with damaged period return memo (does not trigger HIGH_RETURN_RISK, DOES surface damaged memo signal)
      makeVariant({
        variant_id: "00000000-0000-4000-8000-000000000003",
        sku: "MNR-DMG-TOP",
        units_sold: 3,
        units_damaged_non_restock: 2,
        period_damaged_cost_memo: "85000.00",
        cohort_units_damaged_non_restock: 1,
        cohort_damaged_cost_memo: "42500.00",
        on_hand_qty_as_of_end: 4, // <= reorder_point 5 -> LOW_STOCK
      }),
    ];

    const mktRows: MarketingPeriodDbRow[] = [
      // Prior completed campaign ending BEFORE period -> ended_in_period inside Nov (no spend/orders vs ended) -> wait: test ended WITHIN period for consolidated alert!
      makeCampaign({
        campaign_id: "00000000-0000-4000-8000-000000000301",
        campaign_code: "CMP-ENDED-BAD",
        campaign_name: "Ended Unprofitable Campaign",
        campaign_status: "completed",
        campaign_start_date: "2026-10-01",
        campaign_end_date: "2026-11-15",
        spend_amount: "9000000.00",
      }),
      // Paused campaign at dataset close (2026-11-30) MUST be excluded from active alerts
      makeCampaign({
        campaign_id: "00000000-0000-4000-8000-000000000302",
        campaign_code: "CMP-PAUSED-BAD",
        campaign_name: "Paused Test Campaign",
        campaign_status: "paused",
        campaign_start_date: "2026-10-01",
        campaign_end_date: null,
        spend_amount: "5000000.00",
      }),
      // Active negative contribution campaign -> high severity alert without double parens
      makeCampaign({
        campaign_id: "00000000-0000-4000-8000-000000000303",
        campaign_code: "CMP-ACTIVE-BAD",
        campaign_name: "Active Fee Drag Campaign",
        campaign_status: "active",
        campaign_start_date: "2026-10-01",
        campaign_end_date: null,
        spend_amount: "350000.00",
      }),
      // Active exact breakeven (GP 300k - Fees 10k - Spend 290k = 0.00) -> medium severity alert
      makeCampaign({
        campaign_id: "00000000-0000-4000-8000-000000000304",
        campaign_code: "CMP-ACTIVE-ZERO",
        campaign_name: "Active Zero Net Campaign",
        campaign_status: "active",
        campaign_start_date: "2026-10-01",
        campaign_end_date: null,
        spend_amount: "290000.00",
      }),
    ];

    const inventoryReport = buildProductInventoryAnalytics({
      period,
      rows: invRows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });
    const marketingReport = buildMarketingAnalyticsFromRows({
      period,
      cohortCutoffDate: CTX.asOfDate,
      rows: mktRows,
    });

    const signals = evaluateDeterministicRiskSignals({
      pnlReport: pnlAtThreshold,
      inventoryReport,
      marketingReport,
    });

    expect(signals.some((s) => s.id === "margin_gross_compression")).toBe(true);
    expect(signals.some((s) => s.id === "delivery_net_subsidy")).toBe(true);

    // OOS uses 90d demand for severity and mentions 90d volume
    const oos = signals.find((s) => s.id === "inventory_out_of_stock")!;
    expect(oos.severity).toBe("high");
    expect(oos.summary).toContain("12 in last 90d");

    // High return signal uses COHORT disposition counts & cohort damaged memo, NOT period counts
    const highRet = signals.find((s) => s.id === "sku_high_return_drag")!;
    expect(highRet.summary).toContain("30.00% order-cohort physical return rate");
    expect(highRet.summary).toContain("2 restocked, 1 damaged/non-restocked out of 10 units sold");
    expect(highRet.summary).toContain("₦12000.00 non-additive damaged COGS memo");

    // Separate analytical damaged_return_leakage info memo signal
    const dmgLeak = signals.find((s) => s.id === "sku_damaged_return_leakage")!;
    expect(dmgLeak.severity).toBe("info");
    expect(dmgLeak.metricValue).toBe("₦109000.00 memo");
    expect(dmgLeak.summary).toContain("led by MNR-DMG-TOP at ₦85000.00");

    // Active alerts fire individually (excluding paused); ended-in-period losses fire consolidated medium signal
    const mktSignals = signals.filter((s) => s.category === "unprofitable_marketing");
    expect(mktSignals.map((s) => s.id)).toEqual([
      "mkt_underperforming_CMP-ACTIVE-BAD",
      "mkt_underperforming_CMP-ACTIVE-ZERO",
      "mkt_historical_underperforming",
    ]);
    expect(mktSignals[0]?.severity).toBe("high");
    expect(mktSignals[0]?.metricValue).not.toContain("(");
    expect(mktSignals[1]?.severity).toBe("medium");
    expect(mktSignals[2]?.severity).toBe("medium");
    expect(mktSignals[0]?.thresholdOrBaseline).toContain("breakeven");
    expect(mktSignals[0]?.thresholdOrBaseline).not.toContain("2.00x");
  });

  it("formats negative P&L deductions in marginBridgeWaterfall cleanly without double-minus strings (P2-2)", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      compareMode: "none",
    });
    const pnlReport = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [
        makeDaily("2026-11-12", "500000.00", "10000.00", "0.00", {
          cogs_reversed_restocked: "30000.00",
          payment_gateway_fee: "1000.00",
          payment_fee_reversed: "5000.00",
        }),
      ],
    });
    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport: buildProductInventoryAnalytics({ period, rows: [] }),
      riskSignals: [],
      previousInventoryValuation: null,
    });
    const cogsStep = overview.marginBridgeWaterfall.find((s) => s.key === "cogs")!;
    expect(cogsStep.amount).toBe("20000.00");
    for (const step of overview.marginBridgeWaterfall) {
      expect(step.amount).not.toContain("--");
    }
  });

  it("handles Business Overview cleanly with null comparisonSummary and zero orders", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      compareMode: "none",
    });

    const pnlReport = buildProfitAndLossFromData({ context: CTX, period, dailyRows: [] });
    const inventoryReport = buildProductInventoryAnalytics({ period, rows: [] });
    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals: [],
      previousInventoryValuation: null,
    });

    expect(overview.kpis.totalOrders).toEqual({
      current: 0,
      previous: null,
      delta: null,
      deltaPct: null,
    });
    expect(overview.kpis.netAov.current).toBe("0.00");
    expect(overview.kpis.netAov.previous).toBeNull();
    expect(overview.kpis.inventoryAssetValuation.previous).toBeNull();
    expect(overview.kpis.merchandiseGrossMarginPct.deltaPercentagePoints).toBeNull();
  });
});
