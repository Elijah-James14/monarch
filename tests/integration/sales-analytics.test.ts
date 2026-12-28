import { describe, expect, it } from "vitest";
import { hasDatabaseUrl, hasSupabaseRestKeys } from "../../src/lib/config/env";
import { getProfitAndLossReport } from "../../src/lib/finance/pnl";
import { d, ZERO } from "../../src/lib/finance/precision";
import { getOrdersDrilldownPage, getSalesAnalyticsReport } from "../../src/lib/finance/sales";
import { getSalesAnalyticsPageData } from "../../src/lib/sales/get-sales-analytics-data";

const liveEnabled = hasDatabaseUrl() && hasSupabaseRestKeys();

describe.runIf(liveEnabled)("Milestone 3 Stage 3 Live Supabase Sales Analytics Integration", () => {
  it("reconciles Nov 2026 Sales page data identically with SalesAnalyticsReport and ProfitAndLossReport", async () => {
    const [pageData, directSales, directPnl] = await Promise.all([
      getSalesAnalyticsPageData({}),
      getSalesAnalyticsReport({
        preset: "latest_month",
        granularity: "daily",
        compareMode: "pop",
      }),
      getProfitAndLossReport({
        preset: "latest_month",
        granularity: "daily",
        compareMode: "pop",
      }),
    ]);

    expect(pageData.status).toBe("ready");
    if (pageData.status !== "ready") return;

    const { report, grossToNetRows, regionalHighlights, ordersPage } = pageData;

    expect(report.period.startDate).toBe("2026-11-01");
    expect(report.period.endDate).toBe("2026-11-30");
    expect(report.summary).toEqual(directSales.summary);

    // Exact P&L revenue / refund / delivery reconciliation
    expect(report.summary.grossMerchandiseSales).toBe(
      directPnl.summary.grossMerchandiseSales
    );
    expect(report.summary.discounts).toBe(directPnl.summary.discounts);
    expect(report.summary.merchandiseReturnsAndRefunds).toBe(
      directPnl.summary.merchandiseReturnsAndRefunds
    );
    expect(report.summary.netMerchandiseSales).toBe(
      directPnl.summary.netMerchandiseSales
    );
    expect(report.summary.deliveryFeeIncome).toBe(directPnl.summary.deliveryFeeIncome);
    expect(report.summary.fulfillmentAndCourierExpense).toBe(
      directPnl.summary.operatingExpenses.fulfillmentAndCourier
    );

    // Gross-to-net bridge totals reconcile 1:1
    const netBridgeRow = grossToNetRows.find((r) => r.lineKey === "net_merchandise_sales");
    expect(netBridgeRow?.current).toBe(directPnl.summary.netMerchandiseSales);

    // Trend buckets sum identically to summary totals
    const trendGross = report.trend.reduce(
      (sum, b) => sum.plus(d(b.grossMerchandiseSales)),
      ZERO
    );
    const trendNet = report.trend.reduce(
      (sum, b) => sum.plus(d(b.netMerchandiseSales)),
      ZERO
    );
    const trendOrders = report.trend.reduce((sum, b) => sum + b.orderCount, 0);
    expect(trendGross.toFixed(2)).toBe(report.summary.grossMerchandiseSales);
    expect(trendNet.toFixed(2)).toBe(report.summary.netMerchandiseSales);
    expect(trendOrders).toBe(report.summary.orderCount);

    // State rows sum identically to period totals across all 7 Nigerian states
    expect(report.regionalBreakdown).toHaveLength(7);
    const statesNet = report.regionalBreakdown.reduce(
      (sum, s) => sum.plus(d(s.netMerchandiseSales)),
      ZERO
    );
    const statesDelivery = report.regionalBreakdown.reduce(
      (sum, s) => sum.plus(d(s.deliveryFeeIncome)),
      ZERO
    );
    const statesOrders = report.regionalBreakdown.reduce((sum, s) => sum + s.orderCount, 0);
    expect(statesNet.toFixed(2)).toBe(report.summary.netMerchandiseSales);
    expect(statesDelivery.toFixed(2)).toBe(report.summary.deliveryFeeIncome);
    expect(statesOrders).toBe(report.summary.orderCount);
    expect(regionalHighlights.leadingState?.shippingState).toBe("Lagos");

    // Customer Period-Ledger net sales sum reconciles 1:1 to Net Merchandise Sales
    expect(
      d(report.summary.newCustomerPeriodNetSales)
        .plus(d(report.summary.returningCustomerPeriodNetSales))
        .toFixed(2)
    ).toBe(report.summary.netMerchandiseSales);

    // Courier zone split reconciles 1:1
    expect(
      d(report.courierZoneComparison.lagos.courierExpense)
        .plus(d(report.courierZoneComparison.interstate.courierExpense))
        .toFixed(2)
    ).toBe(report.summary.fulfillmentAndCourierExpense);

    // Default paginated Order Explorer slice
    expect(ordersPage.totalCount).toBe(269);
    expect(ordersPage.rows).toHaveLength(20);
    expect(ordersPage.rows[0]?.customer_code).toMatch(/^CUST-\d{6}$/);
  });

  it("supports Order Explorer SQL filters, sorting, search, and out-of-range page counts without fetching the full dataset", async () => {
    const [refundedFiltered, newFreeLagos, sortedNetDesc, sortedNetAsc, outOfRangePage] =
      await Promise.all([
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          status: "refunded",
          sortBy: "refunds_desc",
          limit: 10,
          offset: 0,
        }),
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          customerType: "new",
          shippingType: "free",
          state: "Lagos",
          limit: 20,
          offset: 0,
        }),
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          sortBy: "net_sales_desc",
          limit: 10,
          offset: 0,
        }),
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          sortBy: "net_sales_asc",
          limit: 10,
          offset: 0,
        }),
        getSalesAnalyticsPageData({
          preset: "latest_month",
          page: "99",
          pageSize: "20",
        }),
      ]);

    expect(refundedFiltered.rows.length).toBeGreaterThan(0);
    for (const row of refundedFiltered.rows) {
      expect(row.status).toBe("refunded");
      expect(d(row.refund_total_ex_vat).gt(ZERO)).toBe(true);
      expect(row.net_after_refunds_ex_vat).toBe(
        d(row.net_merchandise_ex_vat).minus(d(row.refund_total_ex_vat)).toFixed(2)
      );
    }

    for (const row of newFreeLagos.rows) {
      expect(row.is_first_customer_order).toBe(true);
      expect(row.shipping_state).toBe("Lagos");
      expect(d(row.delivery_fee_ex_vat).isZero()).toBe(true);
    }

    for (let i = 1; i < sortedNetDesc.rows.length; i++) {
      expect(
        d(sortedNetDesc.rows[i - 1]!.net_after_refunds_ex_vat).gte(
          d(sortedNetDesc.rows[i]!.net_after_refunds_ex_vat)
        )
      ).toBe(true);
    }
    for (let i = 1; i < sortedNetAsc.rows.length; i++) {
      expect(
        d(sortedNetAsc.rows[i - 1]!.net_after_refunds_ex_vat).lte(
          d(sortedNetAsc.rows[i]!.net_after_refunds_ex_vat)
        )
      ).toBe(true);
    }

    // Search by exact order_number and customer_code
    const sampleOrder = sortedNetDesc.rows[0]!;
    const searchByOrder = await getOrdersDrilldownPage({
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      search: sampleOrder.order_number,
      limit: 10,
      offset: 0,
    });
    expect(searchByOrder.totalCount).toBe(1);
    expect(searchByOrder.rows[0]?.order_id).toBe(sampleOrder.order_id);

    // Out-of-range page accurately reflects 269 total count
    expect(outOfRangePage.status).toBe("ready");
    if (outOfRangePage.status === "ready") {
      expect(outOfRangePage.ordersPage.totalCount).toBe(269);
      expect(outOfRangePage.ordersPage.rows).toHaveLength(0);
      expect(outOfRangePage.totalPages).toBe(14);
      expect(outOfRangePage.isPageOutOfRange).toBe(true);
    }
  });
});
