import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as envMod from "../../../src/lib/config/env";
import { PeriodControlBar } from "../../../src/components/dashboard/period-control-bar";
import { CustomerShippingSection } from "../../../src/components/sales/customer-shipping-section";
import { GeographicSalesSection } from "../../../src/components/sales/geographic-sales-section";
import { GrossToNetBreakdown } from "../../../src/components/sales/gross-to-net-breakdown";
import { OrderExplorerSection } from "../../../src/components/sales/order-explorer-section";
import { SalesKpiStrip } from "../../../src/components/sales/sales-kpi-strip";
import { SalesTrendSection } from "../../../src/components/sales/sales-trend-section";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingChannelOption,
  SalesByStateDbRow,
  SalesCompDailyDbRow,
  SalesOrderPageDbRow,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildSalesAnalyticsFromData, type OrdersDrilldownPage } from "../../../src/lib/finance/sales";
import {
  composeSalesAnalyticsPayload,
  getSalesAnalyticsPageData,
} from "../../../src/lib/sales/get-sales-analytics-data";
import {
  buildSalesHref,
  DEFAULT_ORDER_PAGE_SIZE,
  parseSalesSearchParams,
  toExplorerExtraParams,
} from "../../../src/lib/sales/sales-params";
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

const CHANNELS: MarketingChannelOption[] = [
  { slug: "meta_ads", name: "Meta & Instagram Ads", is_paid_channel: true },
  { slug: "organic_direct", name: "Organic & Direct", is_paid_channel: false },
];

function makeDaily(
  report_date: string,
  grossMerch: string,
  discounts: string,
  refunds: string,
  overrides?: Partial<DailyPnlDbRow>
): DailyPnlDbRow {
  return {
    report_date,
    order_count: 10,
    order_item_count: 18,
    refund_count: refunds === "0.00" ? 0 : 1,
    gross_merchandise_ex_vat: grossMerch,
    discounts_ex_vat: discounts,
    merchandise_refunds_ex_vat: refunds,
    gross_cogs: "400000.00",
    cogs_reversed_restocked: "0.00",
    delivery_fee_ex_vat: "45000.00",
    delivery_fee_refund_ex_vat: "5000.00",
    payment_gateway_fee: "15000.00",
    payment_fee_reversed: "0.00",
    opex_marketing: "120000.00",
    opex_fulfillment: "60000.00",
    opex_payroll: "100000.00",
    opex_rent: "0.00",
    opex_software: "0.00",
    opex_writeoff: "0.00",
    other_non_operating_income: "0.00",
    finance_costs: "0.00",
    output_vat_collected: "75000.00",
    output_vat_reversed: refunds === "0.00" ? "0.00" : "3750.00",
    recoverable_input_vat_inventory: "8000.00",
    recoverable_input_vat_expenses: "2000.00",
    non_recoverable_vat_costs: "2000.00",
    ...overrides,
  };
}

function makeCompDaily(
  report_date: string,
  overrides?: Partial<SalesCompDailyDbRow>
): SalesCompDailyDbRow {
  return {
    report_date,
    new_customer_orders: 4,
    returning_customer_orders: 6,
    new_customer_net_before_refunds_ex_vat: "360000.00",
    returning_customer_net_before_refunds_ex_vat: "540000.00",
    new_customer_period_refunds_ex_vat: "20000.00",
    returning_customer_period_refunds_ex_vat: "30000.00",
    new_customer_cohort_refunds_ex_vat: "25000.00",
    returning_customer_cohort_refunds_ex_vat: "35000.00",
    free_shipping_orders: 3,
    paid_shipping_orders: 7,
    order_cohort_refunded_orders: 1,
    order_cohort_refunds_ex_vat: "60000.00",
    lagos_courier_expense: "25000.00",
    interstate_courier_expense: "35000.00",
    ...overrides,
  };
}

function makeStateRows(): SalesByStateDbRow[] {
  return [
    {
      shipping_state: "Lagos",
      order_count: 6,
      free_shipping_orders: 2,
      paid_shipping_orders: 4,
      gross_merchandise_ex_vat: "600000.00",
      discounts_ex_vat: "60000.00",
      period_refunds_ex_vat: "30000.00",
      delivery_fee_charged_ex_vat: "25000.00",
      delivery_fee_refunded_ex_vat: "3000.00",
    },
    {
      shipping_state: "FCT Abuja",
      order_count: 4,
      free_shipping_orders: 1,
      paid_shipping_orders: 3,
      gross_merchandise_ex_vat: "400000.00",
      discounts_ex_vat: "40000.00",
      period_refunds_ex_vat: "20000.00",
      delivery_fee_charged_ex_vat: "20000.00",
      delivery_fee_refunded_ex_vat: "2000.00",
    },
  ];
}

function makeSampleOrder(overrides?: Partial<SalesOrderPageDbRow>): SalesOrderPageDbRow {
  return {
    total_count: 1,
    order_id: "00000000-0000-4000-8000-000000000501",
    order_number: "ORD-2026-04999",
    customer_code: "CUST-000123",
    order_date_wat: "2026-11-28",
    status: "partially_refunded",
    channel_slug: "meta_ads",
    channel_name: "Meta & Instagram Ads",
    shipping_state: "Lagos",
    is_first_customer_order: true,
    item_units: 2,
    category_summary: "Shirts, Chinos",
    gross_merchandise_ex_vat: "100000.00",
    discount_ex_vat: "10000.00",
    net_merchandise_ex_vat: "90000.00",
    delivery_fee_ex_vat: "4000.00",
    delivery_fee_charged: "4300.00",
    delivery_fee_refund_ex_vat: "500.00",
    payment_gateway_fee: "1450.00",
    merchandise_vat_amount: "6750.00",
    refund_total_ex_vat: "30000.00",
    refund_dispositions: "restocked",
    net_after_refunds_ex_vat: "60000.00",
    ...overrides,
  };
}

describe("Milestone 3 Stage 3 Sales Params & Composition", () => {
  it("parses, validates, clamps, and resets Order Explorer search params cleanly", () => {
    const parsed = parseSalesSearchParams(
      {
        preset: "custom",
        start: "2026-11-20",
        end: "2026-11-05",
        status: "partially_refunded",
        customerType: "new",
        shippingType: "paid",
        channel: "meta_ads",
        state: "Lagos",
        q: "  ORD-2026-04999  ",
        sort: "net_sales_desc",
        page: "3",
        pageSize: "25",
      },
      {
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        allowedChannels: ["meta_ads", "organic_direct"],
        allowedStates: ["Lagos", "FCT Abuja"],
      }
    );

    expect(parsed.periodParams.preset).toBe("custom");
    expect(parsed.periodParams.startDate).toBe("2026-11-05");
    expect(parsed.periodParams.endDate).toBe("2026-11-20");
    expect(parsed.explorer).toEqual({
      status: "partially_refunded",
      customerType: "new",
      shippingType: "paid",
      channel: "meta_ads",
      state: "Lagos",
      search: "ORD-2026-04999",
      sortBy: "net_sales_desc",
      page: 3,
      pageSize: 25,
    });

    // Preserved params passed to PeriodControlBar retain filters while resetting page=1
    const preserved = toExplorerExtraParams(parsed.explorer, { includePage: false });
    expect(preserved.page).toBeUndefined();
    expect(preserved.status).toBe("partially_refunded");
    expect(preserved.channel).toBe("meta_ads");

    const href = buildSalesHref({
      preset: "latest_month",
      compareMode: "pop",
      explorer: { ...parsed.explorer, pageSize: DEFAULT_ORDER_PAGE_SIZE },
      includePage: true,
    });
    expect(href).toContain("/sales?");
    expect(href).toContain("status=partially_refunded");
    expect(href).toContain("page=3");
    expect(href).not.toContain("pageSize=20");

    // Malformed values fall back safely with clear notices
    const invalid = parseSalesSearchParams(
      {
        status: "bogus_status",
        sort: "unknown_sort",
        channel: "hacked_channel",
        page: "-4",
      },
      {
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        allowedChannels: ["meta_ads"],
      }
    );
    expect(invalid.explorer.status).toBe("all");
    expect(invalid.explorer.sortBy).toBe("order_date_desc");
    expect(invalid.explorer.channel).toBeUndefined();
    expect(invalid.explorer.page).toBe(1);
    expect(invalid.explorerNotices.length).toBeGreaterThanOrEqual(4);
  });

  it("composes Sales ready payload with reconciled Gross-to-Net rows, state highlights, and out-of-range page detection", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
      preset: "custom",
      startDate: "2026-11-01",
      endDate: "2026-11-02",
      granularity: "daily",
      compareMode: "pop",
    });

    const dailyPnlRows: DailyPnlDbRow[] = [
      makeDaily("2026-10-30", "450000.00", "45000.00", "15000.00"),
      makeDaily("2026-10-31", "450000.00", "45000.00", "15000.00"),
      makeDaily("2026-11-01", "500000.00", "50000.00", "25000.00"),
      makeDaily("2026-11-02", "500000.00", "50000.00", "25000.00"),
    ];
    const compDailyRows: SalesCompDailyDbRow[] = [
      makeCompDaily("2026-10-30"),
      makeCompDaily("2026-10-31"),
      makeCompDaily("2026-11-01"),
      makeCompDaily("2026-11-02"),
    ];

    const report = buildSalesAnalyticsFromData({
      context: CTX,
      period,
      dailyPnlRows,
      compDailyRows,
      stateRows: makeStateRows(),
    });

    const parsed = parseSalesSearchParams(
      { preset: "custom", start: "2026-11-01", end: "2026-11-02", page: "5" },
      { bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate } }
    );

    const ordersPage: OrdersDrilldownPage = {
      totalCount: 1,
      limit: 20,
      offset: 80,
      rows: [],
    };

    const payload = composeSalesAnalyticsPayload({
      metadata: META,
      parsed,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
      report,
      channelOptions: CHANNELS,
      stateOptions: ["FCT Abuja", "Lagos"],
      ordersPage,
    });

    expect(payload.status).toBe("ready");
    expect(payload.totalPages).toBe(1);
    expect(payload.isPageOutOfRange).toBe(true);
    expect(payload.grossToNetRows.map((r) => r.lineKey)).toEqual([
      "gross_merchandise_sales",
      "discounts",
      "net_before_refunds",
      "merchandise_returns_and_refunds",
      "net_merchandise_sales",
    ]);
    expect(payload.grossToNetRows[1]?.current).toBe("-100000.00");
    expect(payload.grossToNetRows[3]?.current).toBe("-50000.00");
    expect(payload.grossToNetRows[4]?.current).toBe(report.summary.netMerchandiseSales);
    expect(payload.regionalHighlights.leadingState?.shippingState).toBe("Lagos");
    expect(payload.regionalHighlights.weakestState?.shippingState).toBe("FCT Abuja");

    // SSR smoke rendering of all Sales UI sections
    const fullMarkup = renderToStaticMarkup(
      React.createElement(
        "div",
        null,
        React.createElement(PeriodControlBar, {
          basePath: "/sales",
          preservedParams: toExplorerExtraParams(payload.explorer, { includePage: false }),
          period: payload.report.period,
          parsedParams: payload.params,
          bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
          comparisonCapabilities: payload.comparisonCapabilities,
        }),
        React.createElement(SalesKpiStrip, { report: payload.report }),
        React.createElement(SalesTrendSection, {
          trend: payload.report.trend,
          granularity: payload.report.period.granularity,
          period: payload.report.period,
          kpisWithComparison: payload.report.kpisWithComparison,
        }),
        React.createElement(GrossToNetBreakdown, {
          rows: payload.grossToNetRows,
          report: payload.report,
          period: payload.report.period,
          asOfDate: META.asOfDate,
        }),
        React.createElement(GeographicSalesSection, {
          rows: payload.report.regionalBreakdown,
          highlights: payload.regionalHighlights,
        }),
        React.createElement(CustomerShippingSection, {
          report: payload.report,
          asOfDate: META.asOfDate,
        }),
        React.createElement(OrderExplorerSection, {
          ordersPage: {
            totalCount: 1,
            limit: 20,
            offset: 0,
            rows: [makeSampleOrder()],
          },
          explorer: { ...payload.explorer, page: 1 },
          explorerNotices: [],
          period: payload.report.period,
          parsedParams: payload.params,
          totalPages: 1,
          isPageOutOfRange: false,
          channelOptions: CHANNELS,
          stateOptions: ["FCT Abuja", "Lagos"],
          asOfDate: META.asOfDate,
        })
      )
    );

    expect(fullMarkup).toContain("Gross Merchandise Sales");
    expect(fullMarkup).toContain("Average Order Value (Net vs. Gross AOV)");
    expect(fullMarkup).toContain("Period Ledger Refunds");
    expect(fullMarkup).toContain("Order-Cohort Refunds");
    expect(fullMarkup).toContain("Merchandise VAT Memo");
    expect(fullMarkup).toContain("Leading Market");
    expect(fullMarkup).toContain("Smallest Active Market");
    expect(fullMarkup).toContain("Period-Ledger Net Sales");
    expect(fullMarkup).toContain("Order-Cohort Net Sales");
    expect(fullMarkup).toContain("Net Delivery Subsidy");
    expect(fullMarkup).toContain("ORD-2026-04999");
    expect(fullMarkup).toContain("CUST-000123");
    expect(fullMarkup).toContain("Restocked");
    expect(fullMarkup).toContain("Invoiced:");
    expect(fullMarkup).toContain("Excludes Delivery");
    expect(fullMarkup).toContain("(₦100,000.00)");
    expect(fullMarkup).toContain("(₦50,000.00)");
    expect(fullMarkup).toContain("(₦30,000.00)");

    // Also render out-of-range recovery notice safely
    const outOfRangeMarkup = renderToStaticMarkup(
      React.createElement(OrderExplorerSection, {
        ordersPage,
        explorer: payload.explorer,
        explorerNotices: [],
        period: payload.report.period,
        parsedParams: payload.params,
        totalPages: 1,
        isPageOutOfRange: true,
        channelOptions: CHANNELS,
        stateOptions: ["FCT Abuja", "Lagos"],
        asOfDate: META.asOfDate,
      })
    );
    expect(outOfRangeMarkup).toContain("Requested page 5 exceeds available pages (1)");
  });

  it("handles missing public env gracefully as unavailable status", async () => {
    const spy = vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValue(false);
    try {
      const res = await getSalesAnalyticsPageData({});
      expect(res.status).toBe("unavailable");
      expect(res.metadata.businessName).toBe("MONARCH MENSWEAR");
    } finally {
      spy.mockRestore();
    }
  });
});
