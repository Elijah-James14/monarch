import { describe, expect, it } from "vitest";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingDailyChannelDbRow,
  MarketingPeriodDbRow,
  SalesCompDailyDbRow,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import { buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import { buildMarketingAnalyticsFromRows } from "../../../src/lib/finance/marketing";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildSalesAnalyticsFromData } from "../../../src/lib/finance/sales";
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

const PERIOD = resolveReportingPeriod({
  bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
  preset: "latest_month",
  compareMode: "none",
});

function makeVariantRow(
  overrides: Partial<VariantPeriodDbRow> & Pick<VariantPeriodDbRow, "variant_id" | "sku">
): VariantPeriodDbRow {
  return {
    product_id: "00000000-0000-4000-8000-000000000101",
    sku_prefix: "MNR-TST-001",
    product_name: "Test Product",
    collection_name: "Core Tailored",
    season_tag: "All-Season",
    category_slug: "shirts",
    category_name: "Shirts",
    category_sort_order: 1,
    return_alert_threshold: "0.0900",
    size: "M",
    color: "Ivory",
    retail_price_vat_incl: "26500.00",
    reorder_point: 10,
    units_sold: 0,
    gross_sales_ex_vat: "0.00",
    discounts_ex_vat: "0.00",
    net_sales_before_refunds_ex_vat: "0.00",
    gross_cogs: "0.00",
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
    on_hand_qty_as_of_end: 0,
    moving_avg_cost_as_of_end: "0.0000",
    inventory_value_as_of_end: "0.00",
    first_stock_date_wat: "2024-12-01",
    trailing_30d_units_sold: 0,
    trailing_60d_units_sold: 0,
    trailing_90d_units_sold: 0,
    ...overrides,
  };
}

describe("Product/Inventory, Sales & Marketing BI Services", () => {
  it("computes Days of Cover, Deadstock, Low Stock, Out of Stock, and Cohort High Return alerts safely with zero-division guards", () => {
    const rows: VariantPeriodDbRow[] = [
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000001",
        sku: "MNR-SHT-001-IVO-M",
        product_name: "Test Hero Shirt",
        collection_name: "Core",
        units_sold: 20,
        gross_sales_ex_vat: "500000.00",
        discounts_ex_vat: "20000.00",
        net_sales_before_refunds_ex_vat: "480000.00",
        gross_cogs: "220000.00",
        units_restocked: 2,
        units_damaged_non_restock: 1,
        refunds_ex_vat: "72000.00",
        cogs_reversed: "22000.00",
        cohort_units_restocked: 2,
        cohort_units_damaged_non_restock: 1,
        cohort_refunds_ex_vat: "72000.00",
        on_hand_qty_as_of_end: 0,
        trailing_30d_units_sold: 20,
        trailing_60d_units_sold: 35,
        trailing_90d_units_sold: 50,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000002",
        sku: "MNR-JKT-007-BUR-XXL",
        product_id: "00000000-0000-4000-8000-000000000102",
        sku_prefix: "MNR-JKT-007",
        product_name: "Slow Velvet Jacket",
        collection_name: "Black Tie",
        season_tag: "Festive",
        category_slug: "jackets",
        category_name: "Jackets",
        category_sort_order: 4,
        return_alert_threshold: "0.1300",
        size: "XXL",
        color: "Burgundy",
        retail_price_vat_incl: "103500.00",
        reorder_point: 4,
        on_hand_qty_as_of_end: 15,
        moving_avg_cost_as_of_end: "49500.0000",
        inventory_value_as_of_end: "742500.00",
      }),
    ];

    const report = buildProductInventoryAnalytics({
      period: PERIOD,
      rows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });
    expect(report.totals.netMerchandiseSales).toBe("408000.00");
    expect(report.totals.cogs).toBe("198000.00");
    expect(report.totals.merchandiseGrossProfit).toBe("210000.00");
    expect(report.totals.deadstockCapitalValue).toBe("742500.00");
    expect(report.totals.alertCounts.OUT_OF_STOCK).toBe(1);
    expect(report.totals.alertCounts.HIGH_RETURN_RISK).toBe(1);
    expect(report.totals.alertCounts.SLOW_MOVING).toBe(1);

    const slowItem = report.variants.find((v) => v.sku === "MNR-JKT-007-BUR-XXL")!;
    expect(slowItem.daysOfInventoryCover).toBeNull();
    expect(slowItem.daysOfInventoryCover90d).toBeNull();
    expect(slowItem.merchandiseGrossMarginPct).toBe("0.00");
  });

  it("distinguishes cohort return rate from period physical returns and filters by collection", () => {
    const rows: VariantPeriodDbRow[] = [
      // Prior-order period returns (3/10 = 30%) should NOT trigger HIGH_RETURN_RISK when true cohort rate is 1/10 = 10% (< 14%)
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000011",
        sku: "MNR-SHO-001-ESP-43",
        collection_name: "Artisan Footwear",
        category_slug: "shoes",
        category_name: "Shoes",
        return_alert_threshold: "0.1400",
        units_sold: 10,
        units_restocked: 2,
        units_damaged_non_restock: 1,
        cohort_units_restocked: 1,
        cohort_units_damaged_non_restock: 0,
        on_hand_qty_as_of_end: 12,
        trailing_30d_units_sold: 10,
        trailing_60d_units_sold: 20,
        trailing_90d_units_sold: 30,
      }),
      // Zero period sales with 2 prior-order returns: cohortReturnRate = "0.00", period activity = null
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000012",
        sku: "MNR-SHT-002-WHT-L",
        collection_name: "Coastal Linen",
        units_sold: 0,
        units_restocked: 2,
        on_hand_qty_as_of_end: 0,
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 5,
        trailing_90d_units_sold: 18,
      }),
    ];

    const filtered = buildProductInventoryAnalytics({
      period: PERIOD,
      rows,
      filters: { collectionName: "Artisan Footwear" },
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });

    expect(filtered.availableCollections).toEqual(["Artisan Footwear", "Coastal Linen"]);
    expect(filtered.variants).toHaveLength(1);
    expect(filtered.variants[0]?.sku).toBe("MNR-SHO-001-ESP-43");
    expect(filtered.variants[0]?.cohortReturnRatePct).toBe("10.00");
    expect(filtered.variants[0]?.returnRatePct).toBe("10.00");
    expect(filtered.variants[0]?.periodPhysicalReturnToSalesPct).toBe("30.00");
    expect(filtered.variants[0]?.alerts).not.toContain("HIGH_RETURN_RISK");

    const full = buildProductInventoryAnalytics({
      period: PERIOD,
      rows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });
    const zeroSalesItem = full.variants.find((v) => v.sku === "MNR-SHT-002-WHT-L")!;
    expect(zeroSalesItem.cohortReturnRatePct).toBe("0.00");
    expect(zeroSalesItem.periodPhysicalReturnToSalesPct).toBeNull();
    expect(zeroSalesItem.daysOfInventoryCover).toBeNull();
    expect(zeroSalesItem.trailingDailyVelocity90d).toBe("0.20");
    expect(zeroSalesItem.daysOfInventoryCover90d).toBe("0.00");
  });

  it("normalizes early-history velocity windows and guards Day <14 and Day <60 SLOW_MOVING alerts", () => {
    const day10Period = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2024-12-10" },
      preset: "custom",
      startDate: "2024-12-01",
      endDate: "2024-12-10",
      compareMode: "none",
    });

    const rows: VariantPeriodDbRow[] = [
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000021",
        sku: "MNR-SHT-001-EARLY",
        first_stock_date_wat: "2024-12-01",
        on_hand_qty_as_of_end: 50,
        trailing_30d_units_sold: 5, // 5 units in 10 days = 0.50/day -> 100d cover (NOT 5/30 = 0.166 -> 300d)
        trailing_60d_units_sold: 5,
        trailing_90d_units_sold: 5,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000022",
        sku: "MNR-SHT-002-ZERO10D",
        first_stock_date_wat: "2024-12-01",
        on_hand_qty_as_of_end: 30,
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 0,
        trailing_90d_units_sold: 0,
      }),
    ];

    const day10Report = buildProductInventoryAnalytics({
      period: day10Period,
      rows,
      earliestDate: "2024-12-01",
      asOfDate: "2024-12-10",
    });

    const activeEarly = day10Report.variants.find((v) => v.sku === "MNR-SHT-001-EARLY")!;
    expect(activeEarly.observedHistoryDays).toBe(10);
    expect(activeEarly.effective30dWindowDays).toBe(10);
    expect(activeEarly.trailingDailyVelocity30d).toBe("0.50");
    expect(activeEarly.daysOfInventoryCover).toBe("100.00");
    expect(activeEarly.alerts).not.toContain("SLOW_MOVING");

    const zero10d = day10Report.variants.find((v) => v.sku === "MNR-SHT-002-ZERO10D")!;
    expect(zero10d.alerts).not.toContain("SLOW_MOVING");
    expect(day10Report.totals.alertCounts.SLOW_MOVING).toBe(0);

    // Day 20: zero sales still suppressed (<60d), while >180d cover (>=14d observed) triggers SLOW_MOVING
    const day20Period = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2024-12-20" },
      preset: "custom",
      startDate: "2024-12-01",
      endDate: "2024-12-20",
      compareMode: "none",
    });
    const overstockedRow = makeVariantRow({
      variant_id: "00000000-0000-4000-8000-000000000023",
      sku: "MNR-JKT-OVER20D",
      first_stock_date_wat: "2024-12-01",
      on_hand_qty_as_of_end: 200,
      inventory_value_as_of_end: "1000000.00",
      trailing_30d_units_sold: 2, // 2/20 = 0.10/day -> 2000d cover > 180d
      trailing_60d_units_sold: 2,
      trailing_90d_units_sold: 2,
    });
    const day20Report = buildProductInventoryAnalytics({
      period: day20Period,
      rows: [rows[1]!, overstockedRow],
      earliestDate: "2024-12-01",
      asOfDate: "2024-12-20",
    });
    expect(day20Report.variants.find((v) => v.sku === "MNR-SHT-002-ZERO10D")?.alerts).not.toContain(
      "SLOW_MOVING"
    );
    expect(day20Report.variants.find((v) => v.sku === "MNR-JKT-OVER20D")?.alerts).toContain(
      "SLOW_MOVING"
    );
  });

  it("evaluates marketing underperformance after payment fees, filters by status, and computes trend + comparison", () => {
    const periodPop = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "latest_month",
      granularity: "monthly",
      compareMode: "pop",
    });

    const rows: MarketingPeriodDbRow[] = [
      // Positive before fees (+50,000), NEGATIVE after fees (-15,000) -> IS underperforming!
      {
        channel_id: "00000000-0000-4000-8000-000000000201",
        channel_slug: "tiktok_ads",
        channel_name: "TikTok Ads",
        is_paid_channel: true,
        campaign_id: "00000000-0000-4000-8000-000000000301",
        campaign_code: "CMP-FEE-DRAG",
        campaign_name: "Fee Drag Campaign",
        campaign_objective: "Prospecting",
        campaign_status: "active",
        campaign_start_date: "2026-10-01",
        campaign_end_date: null,
        spend_amount: "450000.00",
        impressions: 100000,
        clicks: 1500,
        attributed_orders: 10,
        attributed_gross_sales_ex_vat: "950000.00",
        attributed_discounts_ex_vat: "50000.00",
        attributed_net_before_refunds_ex_vat: "900000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "400000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "65000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "65000.00",
      },
      // ROAS = 1.98 (< 2.00) yet cohortContributionAfterFees = +30,000 (> 0, ROAS 1.98 > breakeven 1.92) -> NOT underperforming!
      {
        channel_id: "00000000-0000-4000-8000-000000000203",
        channel_slug: "meta_ads",
        channel_name: "Meta & Instagram Ads",
        is_paid_channel: true,
        campaign_id: "00000000-0000-4000-8000-000000000302",
        campaign_code: "CMP-THIN-POS",
        campaign_name: "Completed Positive Lean",
        campaign_objective: "Retargeting",
        campaign_status: "completed",
        campaign_start_date: "2026-10-01",
        campaign_end_date: "2026-11-15",
        spend_amount: "500000.00",
        impressions: 80000,
        clicks: 1200,
        attributed_orders: 12,
        attributed_gross_sales_ex_vat: "990000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "990000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "440000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "20000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "20000.00",
      },
      {
        channel_id: "00000000-0000-4000-8000-000000000202",
        channel_slug: "organic_direct",
        channel_name: "Organic & Direct",
        is_paid_channel: false,
        campaign_id: null,
        campaign_code: null,
        campaign_name: null,
        campaign_objective: null,
        campaign_status: null,
        campaign_start_date: null,
        campaign_end_date: null,
        spend_amount: "0.00",
        impressions: 0,
        clicks: 0,
        attributed_orders: 5,
        attributed_gross_sales_ex_vat: "500000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "500000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "240000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "8000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "8000.00",
      },
    ];

    const dailyChannelRows: MarketingDailyChannelDbRow[] = [
      {
        report_date: "2026-10-15",
        channel_id: "00000000-0000-4000-8000-000000000203",
        channel_slug: "meta_ads",
        channel_name: "Meta & Instagram Ads",
        is_paid_channel: true,
        spend_amount: "400000.00",
        impressions: 50000,
        clicks: 900,
        attributed_orders: 10,
        attributed_gross_sales_ex_vat: "1600000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "1600000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "750000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "24000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "24000.00",
      },
      {
        report_date: "2026-11-10",
        channel_id: "00000000-0000-4000-8000-000000000201",
        channel_slug: "tiktok_ads",
        channel_name: "TikTok Ads",
        is_paid_channel: true,
        spend_amount: "450000.00",
        impressions: 100000,
        clicks: 1500,
        attributed_orders: 10,
        attributed_gross_sales_ex_vat: "950000.00",
        attributed_discounts_ex_vat: "50000.00",
        attributed_net_before_refunds_ex_vat: "900000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "400000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "65000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "65000.00",
      },
    ];

    const reportAll = buildMarketingAnalyticsFromRows({
      period: periodPop,
      rows,
      dailyChannelRows,
    });
    const cmpFeeDrag = reportAll.campaigns.find((c) => c.campaignCode === "CMP-FEE-DRAG")!;
    const cmpThinPos = reportAll.campaigns.find((c) => c.campaignCode === "CMP-THIN-POS")!;

    expect(cmpFeeDrag.contributionAfterCogsAndAdSpend).toBe("50000.00");
    expect(cmpFeeDrag.netContributionAfterFees).toBe("-15000.00");
    expect(cmpFeeDrag.isUnderperforming).toBe(true);
    expect(cmpFeeDrag.breakevenRoas).toBe("2.07");

    expect(cmpThinPos.roas).toBe("1.98");
    expect(cmpThinPos.netContributionAfterFees).toBe("30000.00");
    expect(cmpThinPos.isUnderperforming).toBe(false);

    expect(reportAll.comparisonSummary).not.toBeNull();
    expect(reportAll.comparisonSummary?.paidRoas).toBe("4.00");
    expect(reportAll.trend).toHaveLength(1);
    expect(reportAll.trend[0]?.totalPaidSpend).toBe("450000.00");

    const organic = reportAll.channels.find((c) => c.channelSlug === "organic_direct")!;
    expect(organic.roas).toBeNull();
    expect(organic.cpa).toBeNull();

    // Status filter preserves period summary while scoping campaign table
    const activeOnly = buildMarketingAnalyticsFromRows({
      period: periodPop,
      rows,
      campaignStatusFilter: "active",
    });
    expect(activeOnly.campaigns).toHaveLength(1);
    expect(activeOnly.campaigns[0]?.campaignCode).toBe("CMP-FEE-DRAG");
    expect(activeOnly.filteredCampaignSummary.underperformingCount).toBe(1);
    expect(activeOnly.summary.totalAttributedNetSales).toBe("2390000.00");
  });

  it("computes New vs Returning net-sales share under both period refund-date and order-cohort bases", () => {
    const dailyPnlRows: DailyPnlDbRow[] = [
      {
        report_date: "2026-11-10",
        order_count: 3,
        order_item_count: 4,
        refund_count: 1,
        gross_merchandise_ex_vat: "100000.00",
        discounts_ex_vat: "0.00",
        merchandise_refunds_ex_vat: "15000.00",
        gross_cogs: "45000.00",
        cogs_reversed_restocked: "0.00",
        delivery_fee_ex_vat: "5000.00",
        delivery_fee_refund_ex_vat: "0.00",
        payment_gateway_fee: "1500.00",
        payment_fee_reversed: "0.00",
        opex_marketing: "0.00",
        opex_fulfillment: "6000.00",
        opex_payroll: "0.00",
        opex_rent: "0.00",
        opex_software: "0.00",
        opex_writeoff: "0.00",
        other_non_operating_income: "0.00",
        finance_costs: "0.00",
        output_vat_collected: "7875.00",
        output_vat_reversed: "1125.00",
        recoverable_input_vat_inventory: "0.00",
        recoverable_input_vat_expenses: "0.00",
        non_recoverable_vat_costs: "0.00",
      },
    ];

    const compDailyRows: SalesCompDailyDbRow[] = [
      {
        report_date: "2026-11-10",
        free_shipping_orders: 1,
        paid_shipping_orders: 2,
        new_customer_orders: 1,
        returning_customer_orders: 2,
        new_customer_net_before_refunds_ex_vat: "40000.00",
        returning_customer_net_before_refunds_ex_vat: "60000.00",
        // Returning customer refund processed Nov 10 on a prior Oct order
        new_customer_period_refunds_ex_vat: "0.00",
        returning_customer_period_refunds_ex_vat: "15000.00",
        // Meanwhile, only 5,000 refund belongs to Nov 10 orders themselves
        order_cohort_refunds_ex_vat: "5000.00",
        order_cohort_refunded_orders: 1,
        new_customer_cohort_refunds_ex_vat: "5000.00",
        returning_customer_cohort_refunds_ex_vat: "0.00",
        lagos_courier_expense: "6000.00",
        interstate_courier_expense: "0.00",
      },
    ];

    const sales = buildSalesAnalyticsFromData({
      context: CTX,
      period: PERIOD,
      dailyPnlRows,
      compDailyRows,
      stateRows: [],
    });

    // Period ledger net sales = 40,000 + (60,000 - 15,000) = 85,000 = P&L netMerchandiseSales
    expect(sales.summary.netMerchandiseSales).toBe("85000.00");
    expect(sales.summary.newCustomerPeriodNetSales).toBe("40000.00");
    expect(sales.summary.returningCustomerPeriodNetSales).toBe("45000.00");
    expect(sales.summary.newCustomerPeriodNetSalesSharePct).toBe("47.06");
    expect(sales.summary.returningCustomerPeriodNetSalesSharePct).toBe("52.94");

    // Order-cohort net sales = (40,000 - 5,000) + 60,000 = 95,000 = 100,000 - 5,000 cohort refunds
    expect(sales.summary.newCustomerCohortNetSales).toBe("35000.00");
    expect(sales.summary.returningCustomerCohortNetSales).toBe("60000.00");
    expect(sales.summary.newCustomerCohortNetSalesSharePct).toBe("36.84");
    expect(sales.summary.returningCustomerCohortNetSalesSharePct).toBe("63.16");

    // Non-positive net-sales bucket share guard (refunds > orders -> "0.00" share instead of inverting signs)
    const negPeriod = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "custom",
      startDate: "2026-11-11",
      endDate: "2026-11-11",
      granularity: "daily",
      compareMode: "none",
    });
    const negSales = buildSalesAnalyticsFromData({
      context: CTX,
      period: negPeriod,
      dailyPnlRows: [
        {
          ...dailyPnlRows[0]!,
          report_date: "2026-11-11",
          order_count: 0,
          gross_merchandise_ex_vat: "0.00",
          merchandise_refunds_ex_vat: "25000.00",
        },
      ],
      compDailyRows: [
        {
          ...compDailyRows[0]!,
          report_date: "2026-11-11",
          new_customer_net_before_refunds_ex_vat: "0.00",
          returning_customer_net_before_refunds_ex_vat: "0.00",
          new_customer_period_refunds_ex_vat: "25000.00",
          returning_customer_period_refunds_ex_vat: "0.00",
        },
      ],
      stateRows: [],
    });
    expect(negSales.summary.netMerchandiseSales).toBe("-25000.00");
    expect(negSales.summary.newCustomerPeriodNetSalesSharePct).toBe("0.00");
  });

  it("enforces LOW_STOCK boundary, OUT_OF_STOCK precedence & 30d/90d ranking, damagedCostMemo aggregation, and Marketing net_contribution sorting", () => {
    const invRows: VariantPeriodDbRow[] = [
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000031",
        sku: "MNR-SHT-LOW-EQ",
        reorder_point: 5,
        on_hand_qty_as_of_end: 5, // == reorder_point -> LOW_STOCK
        trailing_30d_units_sold: 15,
        trailing_60d_units_sold: 20,
        trailing_90d_units_sold: 30,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000032",
        sku: "MNR-SHT-OK-GT",
        reorder_point: 5,
        on_hand_qty_as_of_end: 6, // > reorder_point -> OK
        trailing_30d_units_sold: 15,
        trailing_60d_units_sold: 20,
        trailing_90d_units_sold: 30,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000033",
        sku: "MNR-OOS-SECOND",
        reorder_point: 5,
        on_hand_qty_as_of_end: 0, // OUT_OF_STOCK overrides LOW_STOCK
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 2,
        trailing_90d_units_sold: 8,
        period_damaged_cost_memo: "14500.50",
        cohort_damaged_cost_memo: "14500.50",
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000034",
        sku: "MNR-OOS-FIRST",
        reorder_point: 5,
        on_hand_qty_as_of_end: 0,
        trailing_30d_units_sold: 0,
        trailing_60d_units_sold: 4,
        trailing_90d_units_sold: 19,
        period_damaged_cost_memo: "20500.25",
        cohort_damaged_cost_memo: "10000.00",
      }),
    ];

    const inv = buildProductInventoryAnalytics({
      period: PERIOD,
      rows: invRows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });

    expect(inv.variants.find((v) => v.sku === "MNR-SHT-LOW-EQ")?.alerts).toEqual(["LOW_STOCK"]);
    expect(inv.variants.find((v) => v.sku === "MNR-SHT-OK-GT")?.alerts).toEqual([]);
    expect(inv.variants.find((v) => v.sku === "MNR-OOS-FIRST")?.alerts).toEqual(["OUT_OF_STOCK"]);
    expect(inv.outOfStockPrioritized.map((v) => v.sku)).toEqual([
      "MNR-OOS-FIRST",
      "MNR-OOS-SECOND",
    ]);
    expect(inv.totals.totalDamagedCostMemo).toBe("35000.75");
    expect(inv.totals.totalCohortDamagedCostMemo).toBe("24500.50");
    expect(inv.categories[0]?.damagedCostMemo).toBe("35000.75");

    const mkt = buildMarketingAnalyticsFromRows({
      period: PERIOD,
      sortBy: "net_contribution",
      rows: [
        {
          channel_id: "00000000-0000-4000-8000-000000000201",
          channel_slug: "meta_ads",
          channel_name: "Meta & Instagram Ads",
          is_paid_channel: true,
          campaign_id: "00000000-0000-4000-8000-000000000311",
          campaign_code: "CMP-LOWER",
          campaign_name: "Lower Contrib",
          campaign_objective: "Prospecting",
          campaign_status: "active",
          campaign_start_date: "2026-10-01",
          campaign_end_date: null,
          spend_amount: "100000.00",
          impressions: 1000,
          clicks: 50,
          attributed_orders: 5,
          attributed_gross_sales_ex_vat: "400000.00",
          attributed_discounts_ex_vat: "0.00",
          attributed_net_before_refunds_ex_vat: "400000.00",
          attributed_refunds_ex_vat: "0.00",
          attributed_gross_cogs: "200000.00",
          attributed_cogs_reversed: "0.00",
          attributed_payment_fees: "50000.00", // net contrib = +50k
          cohort_refunds_ex_vat: "0.00",
          cohort_cogs_reversed: "0.00",
          cohort_payment_fees: "50000.00",
        },
        {
          channel_id: "00000000-0000-4000-8000-000000000201",
          channel_slug: "meta_ads",
          channel_name: "Meta & Instagram Ads",
          is_paid_channel: true,
          campaign_id: "00000000-0000-4000-8000-000000000312",
          campaign_code: "CMP-HIGHER",
          campaign_name: "Higher Contrib",
          campaign_objective: "Retargeting",
          campaign_status: "active",
          campaign_start_date: "2026-10-01",
          campaign_end_date: null,
          spend_amount: "100000.00",
          impressions: 1000,
          clicks: 50,
          attributed_orders: 5,
          attributed_gross_sales_ex_vat: "390000.00",
          attributed_discounts_ex_vat: "0.00",
          attributed_net_before_refunds_ex_vat: "390000.00",
          attributed_refunds_ex_vat: "0.00",
          attributed_gross_cogs: "200000.00",
          attributed_cogs_reversed: "0.00",
          attributed_payment_fees: "5000.00", // net contrib = +85k despite lower revenue
          cohort_refunds_ex_vat: "0.00",
          cohort_cogs_reversed: "0.00",
          cohort_payment_fees: "5000.00",
        },
      ],
    });
    expect(mkt.campaigns.map((c) => c.campaignCode)).toEqual(["CMP-HIGHER", "CMP-LOWER"]);
  });

  it("handles historical lifecycle dates without retroactive pause inference, keeps negative ROAS non-null, and flags zero-spend refund tails cleanly", () => {
    const histPeriod = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "custom",
      startDate: "2025-05-01",
      endDate: "2025-05-31",
      compareMode: "none",
    });

    const mkt = buildMarketingAnalyticsFromRows({
      period: histPeriod,
      cohortCutoffDate: CTX.asOfDate, // 2026-11-30
      rows: [
        // 1. Historical campaign active in May 2025 even though later paused/completed by Nov 2026
        {
          channel_id: "00000000-0000-4000-8000-000000000201",
          channel_slug: "tiktok_ads",
          channel_name: "TikTok Ads",
          is_paid_channel: true,
          campaign_id: "00000000-0000-4000-8000-000000000321",
          campaign_code: "CMP-HIST-ACTIVE-NEGATIVE",
          campaign_name: "May 2025 Active Push",
          campaign_objective: "Prospecting",
          campaign_status: "paused", // current DB status at 2026-11-30 MUST NOT be back-projected to May 2025
          campaign_start_date: "2025-01-15",
          campaign_end_date: "2025-06-30",
          spend_amount: "500000.00",
          impressions: 50000,
          clicks: 900,
          attributed_orders: 8,
          attributed_gross_sales_ex_vat: "400000.00",
          attributed_discounts_ex_vat: "0.00",
          attributed_net_before_refunds_ex_vat: "400000.00",
          attributed_refunds_ex_vat: "0.00",
          attributed_gross_cogs: "250000.00",
          attributed_cogs_reversed: "0.00",
          attributed_payment_fees: "10000.00",
          cohort_refunds_ex_vat: "150000.00",
          cohort_cogs_reversed: "75000.00",
          cohort_payment_fees: "7000.00",
        },
        // 1b. Non-positive contribution margin BEFORE ad spend -> breakeven ROAS is null, YET cohortRoas stays numeric!
        {
          channel_id: "00000000-0000-4000-8000-000000000201",
          channel_slug: "tiktok_ads",
          channel_name: "TikTok Ads",
          is_paid_channel: true,
          campaign_id: "00000000-0000-4000-8000-000000000323",
          campaign_code: "CMP-NEG-MARGIN-ROAS",
          campaign_name: "Deep Loss Negative Margin",
          campaign_objective: "Prospecting",
          campaign_status: "completed",
          campaign_start_date: "2025-05-01",
          campaign_end_date: "2025-05-20",
          spend_amount: "400000.00",
          impressions: 30000,
          clicks: 500,
          attributed_orders: 4,
          attributed_gross_sales_ex_vat: "200000.00",
          attributed_discounts_ex_vat: "0.00",
          attributed_net_before_refunds_ex_vat: "200000.00",
          attributed_refunds_ex_vat: "0.00",
          attributed_gross_cogs: "250000.00",
          attributed_cogs_reversed: "0.00",
          attributed_payment_fees: "10000.00",
          cohort_refunds_ex_vat: "0.00",
          cohort_cogs_reversed: "0.00",
          cohort_payment_fees: "10000.00",
        },
        // 2. Zero-spend refund tail from campaign that ended prior to May 2025
        {
          channel_id: "00000000-0000-4000-8000-000000000203",
          channel_slug: "google_search",
          channel_name: "Google Search",
          is_paid_channel: true,
          campaign_id: "00000000-0000-4000-8000-000000000322",
          campaign_code: "CMP-ZERO-TAIL",
          campaign_name: "Ended Brand Search",
          campaign_objective: "Search",
          campaign_status: "completed",
          campaign_start_date: "2025-01-01",
          campaign_end_date: "2025-04-30",
          spend_amount: "0.00",
          impressions: 0,
          clicks: 0,
          attributed_orders: 0,
          attributed_gross_sales_ex_vat: "0.00",
          attributed_discounts_ex_vat: "0.00",
          attributed_net_before_refunds_ex_vat: "0.00",
          attributed_refunds_ex_vat: "103720.93",
          attributed_gross_cogs: "0.00",
          attributed_cogs_reversed: "48000.00",
          attributed_payment_fees: "-1500.00",
          cohort_refunds_ex_vat: "0.00",
          cohort_cogs_reversed: "0.00",
          cohort_payment_fees: "0.00",
        },
      ],
    });

    const histCmp = mkt.campaigns.find((c) => c.campaignCode === "CMP-HIST-ACTIVE-NEGATIVE")!;
    // Must remain 'active' in May 2025 rather than projecting dataset-close 'paused' retroactively
    expect(histCmp.status).toBe("active");
    expect(histCmp.datasetStatus).toBe("paused");
    expect(histCmp.lifecycleBucket).toBe("active_at_period_end");
    // Revenue efficiency ROAS stays numeric even when profitability is negative
    expect(histCmp.cohortRoas).toBe("0.50");
    expect(histCmp.cohortContributionAfterFees).toBe("-432000.00");
    expect(histCmp.cohortBreakevenRoas).toBe("3.68");
    expect(histCmp.isUnderperforming).toBe(true);

    // Even when pre-spend margin is negative so breakeven ROAS is null, cohortRoas stays "0.50" (NOT null!)
    const negMargin = mkt.campaigns.find((c) => c.campaignCode === "CMP-NEG-MARGIN-ROAS")!;
    expect(negMargin.status).toBe("completed");
    expect(negMargin.lifecycleBucket).toBe("ended_in_period");
    expect(negMargin.cohortRoas).toBe("0.50");
    expect(negMargin.cohortBreakevenRoas).toBeNull();
    expect(negMargin.cohortContributionAfterFees).toBe("-460000.00");
    expect(negMargin.isUnderperforming).toBe(true);

    const zeroTail = mkt.campaigns.find((c) => c.campaignCode === "CMP-ZERO-TAIL")!;
    expect(zeroTail.isZeroSpendRefundTail).toBe(true);
    expect(zeroTail.lifecycleBucket).toBe("prior_campaign_refund_tail");
    expect(zeroTail.roas).toBeNull();
    expect(zeroTail.cohortRoas).toBeNull();
    expect(zeroTail.attributedNetSales).toBe("-103720.93");
    expect(zeroTail.cohortNetSales).toBe("0.00");
    expect(zeroTail.isUnderperforming).toBe(false);
    expect(mkt.cohortCutoffDate).toBe("2026-11-30");
    expect(mkt.cohortMethodologyDisclosure).toContain("2026-11-30");
  });
});
