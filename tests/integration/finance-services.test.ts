import { describe, expect, it } from "vitest";
import { hasDatabaseUrl, hasSupabaseRestKeys } from "../../src/lib/config/env";
import {
  fetchDatasetContext,
  fetchInventoryValuationAsOf,
  fetchSalesByState,
} from "../../src/lib/db/queries/reporting";
import {
  getProductInventoryReport,
  getVariantMovementLedger,
} from "../../src/lib/finance/inventory";
import { getMarketingAnalyticsReport } from "../../src/lib/finance/marketing";
import { getBusinessOverviewReport } from "../../src/lib/finance/overview";
import { getProfitAndLossReport } from "../../src/lib/finance/pnl";
import { d, ZERO } from "../../src/lib/finance/precision";
import { getRiskSignalsReport } from "../../src/lib/finance/risk-signals";
import {
  getOrdersDrilldownPage,
  getSalesAnalyticsReport,
} from "../../src/lib/finance/sales";
import { generateSyntheticDataset } from "../../supabase/seed/generate-dataset";
import { reconcileDatasetInMemory } from "../../supabase/seed/reconcile";

const liveEnabled = hasDatabaseUrl() && hasSupabaseRestKeys();

describe.runIf(liveEnabled)("Milestone 2 Live Supabase Deterministic Finance & BI Services", () => {
  it("reconciles getProfitAndLossReport over 24M, Year 1, Year 2, and Nov 2026 to exact kobo", async () => {
    const context = await fetchDatasetContext();
    expect(context.asOfDate).toBe("2026-11-30");
    expect(context.earliestDate).toBe("2024-12-01");
    expect(context.assumedFixedAssetsValue).toBe("65000000.00");
    expect(context.taxProfiles).toHaveLength(2);

    const [pnl24m, pnlNov26, pnlYear1, pnlYear2] = await Promise.all([
      getProfitAndLossReport({
        preset: "all_24_months",
        granularity: "monthly",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "latest_month",
        granularity: "daily",
        compareMode: "yoy",
        context,
      }),
      getProfitAndLossReport({
        preset: "custom",
        startDate: "2024-12-01",
        endDate: "2025-11-30",
        granularity: "quarterly",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "last_12_months",
        granularity: "monthly",
        compareMode: "yoy",
        context,
      }),
    ]);

    // Exact match against Milestone 1 verified ledger totals
    expect(pnl24m.summary.netMerchandiseSales).toBe("427004323.89");
    expect(pnl24m.summary.cogs).toBe("204913298.23");
    expect(pnl24m.summary.merchandiseGrossProfit).toBe("222091025.66");
    expect(pnl24m.summary.deliveryFeeIncome).toBe("12733946.19");
    expect(pnl24m.summary.operatingExpenses.totalOperatingExpenses).toBe("174888163.63");
    expect(pnl24m.summary.operatingProfitEbit).toBe("59936808.22");
    expect(pnl24m.summary.profitBeforeTax).toBe("59073891.22");
    expect(pnl24m.summary.illustrativeTaxProvisions).toBe("19759719.08");
    expect(pnl24m.summary.netProfitAfterTax).toBe("39314172.14");
    expect(pnl24m.summary.vatReconciliationMemo.illustrativeNetVatPosition).toBe("18085874.63");

    expect(pnl24m.columns).toHaveLength(24);
    const colSum = pnl24m.columns.reduce((s, c) => s.plus(d(c.netMerchandiseSales)), ZERO);
    expect(colSum.toFixed(2)).toBe(pnl24m.summary.netMerchandiseSales);

    expect(pnlYear1.summary.netMerchandiseSales).toBe("193038118.98");
    expect(pnlYear2.summary.netMerchandiseSales).toBe("233966204.91");
    expect(pnlNov26.summary.netMerchandiseSales).toBe("21870380.42");
    expect(pnlNov26.period.comparison.available).toBe(true);
    expect(pnlNov26.comparisonSummary).not.toBeNull();

    // Independent seed oracle parity (24M, Year 1, Year 2, Latest Month)
    const oracle = reconcileDatasetInMemory(generateSyntheticDataset());
    expect(pnl24m.summary.illustrativeTaxProvisions).toBe(
      oracle.pnlFull24Months.illustrativeTaxProvisions
    );
    expect(pnl24m.summary.netProfitAfterTax).toBe(oracle.pnlFull24Months.netProfitAfterTax);
    expect(pnlYear1.summary.netProfitAfterTax).toBe(oracle.pnlYear1.netProfitAfterTax);
    expect(pnlYear2.summary.netProfitAfterTax).toBe(oracle.pnlYear2.netProfitAfterTax);
    expect(pnlNov26.summary.illustrativeTaxProvisions).toBe(
      oracle.pnlLatestMonth.illustrativeTaxProvisions
    );
    expect(pnlNov26.summary.netProfitAfterTax).toBe(oracle.pnlLatestMonth.netProfitAfterTax);
    expect(pnl24m.summary.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover).toBe(
      oracle.pnlFull24Months.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover
    );
    expect(pnl24m.summary.taxBreakdownByRegime[1]?.sliceAnnualizedOperatingTurnover).toBe(
      oracle.pnlFull24Months.taxBreakdownByRegime[1]?.sliceAnnualizedOperatingTurnover
    );
    expect(pnlYear2.summary.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover).toBe(
      oracle.pnlYear2.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover
    );
  });

  it("reconciles daily, weekly, monthly, and quarterly column taxes and NPAT identically to summary on live data", async () => {
    const context = await fetchDatasetContext();
    const [novDaily, novWeekly, monthly24m, quarterly24m, weeklyCrossRegime] = await Promise.all([
      getProfitAndLossReport({
        preset: "latest_month",
        granularity: "daily",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "latest_month",
        granularity: "weekly",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "all_24_months",
        granularity: "monthly",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "all_24_months",
        granularity: "quarterly",
        compareMode: "none",
        context,
      }),
      getProfitAndLossReport({
        preset: "custom",
        startDate: "2025-12-22",
        endDate: "2026-01-11",
        granularity: "weekly",
        compareMode: "none",
        context,
      }),
    ]);

    // Explicitly verify Nov 2026 month-end loss week receives analytical negative allocated tax
    const novEndWeek = novWeekly.columns[novWeekly.columns.length - 1]!;
    expect(novEndWeek.key).toBe("2026-11-30_2026-11-30");
    expect(d(novEndWeek.profitBeforeTax).lt(ZERO)).toBe(true);
    expect(d(novEndWeek.illustrativeTaxProvisions).lt(ZERO)).toBe(true);
    expect(novEndWeek.taxLabel).toBe("Allocated Illustrative Tax (Estimated)");

    for (const report of [novDaily, novWeekly, monthly24m, quarterly24m, weeklyCrossRegime]) {
      const colCit = report.columns.reduce(
        (s, c) => s.plus(d(c.illustrativeCorporateIncomeTax)),
        ZERO
      );
      const colTet = report.columns.reduce(
        (s, c) => s.plus(d(c.illustrativeTertiaryEducationTax)),
        ZERO
      );
      const colDev = report.columns.reduce(
        (s, c) => s.plus(d(c.illustrativeDevelopmentLevy)),
        ZERO
      );
      const colTax = report.columns.reduce((s, c) => s.plus(d(c.illustrativeTaxProvisions)), ZERO);
      const colNpat = report.columns.reduce((s, c) => s.plus(d(c.netProfitAfterTax)), ZERO);

      expect(colCit.toFixed(2)).toBe(report.summary.illustrativeCorporateIncomeTax);
      expect(colTet.toFixed(2)).toBe(report.summary.illustrativeTertiaryEducationTax);
      expect(colDev.toFixed(2)).toBe(report.summary.illustrativeDevelopmentLevy);
      expect(colTax.toFixed(2)).toBe(report.summary.illustrativeTaxProvisions);
      expect(colNpat.toFixed(2)).toBe(report.summary.netProfitAfterTax);
    }
  });

  it("reconciles Sales Analytics, Product/Inventory, Marketing, Overview, and Risk Signals across shared totals", async () => {
    const context = await fetchDatasetContext();
    const [overview, sales, inventory, marketing, risks, ordersPage] = await Promise.all([
      getBusinessOverviewReport({
        preset: "all_24_months",
        granularity: "monthly",
        compareMode: "none",
        context,
      }),
      getSalesAnalyticsReport({
        preset: "all_24_months",
        granularity: "monthly",
        compareMode: "none",
        context,
      }),
      getProductInventoryReport({ preset: "all_24_months", context }),
      getMarketingAnalyticsReport({ preset: "all_24_months", context }),
      getRiskSignalsReport({ preset: "latest_month", compareMode: "pop", context }),
      getOrdersDrilldownPage({
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        limit: 10,
        offset: 0,
      }),
    ]);

    // 1. Overview == Sales == Product Category Rollup == Marketing Total on Net Merchandise Sales
    expect(sales.summary.netMerchandiseSales).toBe(overview.kpis.netMerchandiseSales.current);
    expect(inventory.totals.netMerchandiseSales).toBe(overview.kpis.netMerchandiseSales.current);
    expect(marketing.summary.totalAttributedNetSales).toBe(
      overview.kpis.netMerchandiseSales.current
    );

    // 2. Category rollup sum equals inventory total and has 7 categories
    expect(inventory.categories).toHaveLength(7);
    expect(inventory.variants).toHaveLength(120);
    expect(inventory.totals.totalOnHandQty).toBe(3430);
    expect(inventory.totals.totalInventoryValuation).toBe("75321234.84");
    expect(overview.kpis.inventoryAssetValuation.current).toBe("75321234.84");
    expect(inventory.totals.alertCounts.OUT_OF_STOCK).toBe(2);
    expect(inventory.totals.alertCounts.LOW_STOCK).toBe(4);
    expect(inventory.totals.alertCounts.SLOW_MOVING).toBeGreaterThan(0);

    // 3. Marketing channels reconcile 100% of orders (5,000) and spend (₦99,324,645.94)
    expect(marketing.summary.totalOrders).toBe(5000);
    expect(marketing.summary.totalPaidSpend).toBe("99324645.94");
    expect(marketing.summary.paidRoas).toBe("3.02");
    expect(marketing.summary.blendedRoas).toBe("4.30");
    expect(marketing.campaigns).toHaveLength(18);

    // 4. Sales delivery & state breakdown checks
    expect(sales.summary.freeShippingOrders + sales.summary.paidShippingOrders).toBe(5000);
    expect(sales.summary.newCustomerOrders + sales.summary.returningCustomerOrders).toBe(5000);
    expect(
      d(sales.courierZoneComparison.lagos.courierExpense)
        .plus(d(sales.courierZoneComparison.interstate.courierExpense))
        .toFixed(2)
    ).toBe(sales.summary.fulfillmentAndCourierExpense);

    // 5. Paginated orders drill-down & SKU movement drawer
    expect(ordersPage.totalCount).toBe(269);
    expect(ordersPage.rows).toHaveLength(10);

    const firstVariantId = inventory.variants[0]!.variantId;
    const movements = await getVariantMovementLedger({ variantId: firstVariantId, limit: 20 });
    expect(movements.totalCount).toBeGreaterThan(0);
    expect(movements.rows.length).toBeGreaterThan(0);

    // 6. Risk signals populated deterministically for Nov 2026
    expect(risks.signals.length).toBeGreaterThan(0);
  });

  it("handles QTD/YTD incomplete periods and historical point-in-time inventory valuation", async () => {
    const context = await fetchDatasetContext();
    const [qtdOverview, ytdPnl] = await Promise.all([
      getBusinessOverviewReport({
        preset: "qtd",
        granularity: "monthly",
        compareMode: "pop",
        context,
      }),
      getProfitAndLossReport({
        preset: "ytd",
        granularity: "monthly",
        compareMode: "yoy",
        context,
      }),
    ]);

    expect(qtdOverview.period.isIncompletePeriod).toBe(true);
    expect(qtdOverview.period.comparison.isEquivalentElapsedSpan).toBe(true);
    expect(qtdOverview.kpis.inventoryAssetValuation.previous).not.toBeNull();

    expect(ytdPnl.period.isIncompletePeriod).toBe(true);
    expect(ytdPnl.period.startDate).toBe("2026-01-01");
    expect(ytdPnl.period.endDate).toBe("2026-11-30");
    expect(ytdPnl.period.comparison.startDate).toBe("2025-01-01");
    expect(ytdPnl.period.comparison.endDate).toBe("2025-11-30");
    expect(ytdPnl.summary.taxBreakdownByRegime).toHaveLength(1);
    expect(ytdPnl.summary.taxBreakdownByRegime[0]?.regimeCode).toBe("NTA_2025");
  });

  it("preserves exact pagination totalCount on out-of-range offsets, renames state period refunds, and returns strict string inventory valuations", async () => {
    const [outOfRangeOrders, filteredOutOfRangeOrders, invRows, stateRows, novSales] =
      await Promise.all([
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          limit: 10,
          offset: 500,
        }),
        getOrdersDrilldownPage({
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          state: "Lagos",
          limit: 10,
          offset: 500,
        }),
        fetchInventoryValuationAsOf("2026-11-30"),
        fetchSalesByState("2026-11-01", "2026-11-30"),
        getSalesAnalyticsReport({
          preset: "latest_month",
          granularity: "monthly",
          compareMode: "none",
        }),
      ]);

    expect(outOfRangeOrders.rows).toHaveLength(0);
    expect(outOfRangeOrders.totalCount).toBe(269);

    expect(filteredOutOfRangeOrders.rows).toHaveLength(0);
    expect(filteredOutOfRangeOrders.totalCount).toBe(140);

    expect(invRows.length).toBe(120);
    for (const row of invRows) {
      expect(typeof row.inventory_value).toBe("string");
      expect(typeof row.moving_avg_cost).toBe("string");
    }

    const firstVariantId = invRows[0]!.variant_id;
    const [inRangeMovements, outOfRangeMovements] = await Promise.all([
      getVariantMovementLedger({ variantId: firstVariantId, limit: 10, offset: 0 }),
      getVariantMovementLedger({ variantId: firstVariantId, limit: 10, offset: 5000 }),
    ]);
    expect(outOfRangeMovements.rows).toHaveLength(0);
    expect(outOfRangeMovements.totalCount).toBe(inRangeMovements.totalCount);
    expect(outOfRangeMovements.totalCount).toBeGreaterThan(0);

    expect(stateRows.length).toBeGreaterThan(0);
    expect("period_refunds_ex_vat" in stateRows[0]!).toBe(true);
    expect("cohort_refunds_ex_vat" in stateRows[0]!).toBe(false);

    const stateNetSum = novSales.regionalBreakdown.reduce(
      (s, row) => s.plus(d(row.netMerchandiseSales)),
      ZERO
    );
    expect(stateNetSum.toFixed(2)).toBe(novSales.summary.netMerchandiseSales);
  });

  it("reconciles Stage 3 BI enhancements: customer net-sales shares, marketing trends/status/fee-threshold, collection filters, cohort vs period returns, and 30/90d early-history velocity", async () => {
    const context = await fetchDatasetContext();
    const [
      salesNov,
      mkt24m,
      mktNovActive,
      invNov,
      invCoastal,
      invEarlyDay10,
    ] = await Promise.all([
      getSalesAnalyticsReport({
        preset: "latest_month",
        granularity: "weekly",
        compareMode: "pop",
        context,
      }),
      getMarketingAnalyticsReport({
        preset: "all_24_months",
        granularity: "monthly",
        compareMode: "none",
        context,
      }),
      getMarketingAnalyticsReport({
        preset: "latest_month",
        granularity: "weekly",
        compareMode: "yoy",
        campaignStatus: "active",
        context,
      }),
      getProductInventoryReport({
        preset: "latest_month",
        context,
      }),
      getProductInventoryReport({
        preset: "latest_month",
        filters: { collectionName: "Coastal Linen", sortBy: "velocity_90d" },
        context,
      }),
      getProductInventoryReport({
        preset: "custom",
        startDate: "2024-12-01",
        endDate: "2024-12-10",
        context,
      }),
    ]);

    // 1. Sales new/returning net-sales shares reconcile identically to Net Merchandise Sales & cohort refunds
    expect(
      d(salesNov.summary.newCustomerPeriodRefunds)
        .plus(d(salesNov.summary.returningCustomerPeriodRefunds))
        .toFixed(2)
    ).toBe(salesNov.summary.merchandiseReturnsAndRefunds);
    expect(
      d(salesNov.summary.newCustomerPeriodNetSales)
        .plus(d(salesNov.summary.returningCustomerPeriodNetSales))
        .toFixed(2)
    ).toBe(salesNov.summary.netMerchandiseSales);
    expect(
      d(salesNov.summary.newCustomerCohortRefunds)
        .plus(d(salesNov.summary.returningCustomerCohortRefunds))
        .toFixed(2)
    ).toBe(salesNov.summary.orderCohortRefundsExVat);

    const trendNewNet = salesNov.trend.reduce(
      (s, b) => s.plus(d(b.newCustomerPeriodNetSales)),
      ZERO
    );
    const trendRetNet = salesNov.trend.reduce(
      (s, b) => s.plus(d(b.returningCustomerPeriodNetSales)),
      ZERO
    );
    expect(trendNewNet.toFixed(2)).toBe(salesNov.summary.newCustomerPeriodNetSales);
    expect(trendRetNet.toFixed(2)).toBe(salesNov.summary.returningCustomerPeriodNetSales);

    // 2. Marketing trend reconciles 100% with 24M summary (no PostgREST 1,000-row truncation)
    expect(mkt24m.trend).toHaveLength(24);
    const mktTrendSpend = mkt24m.trend.reduce((s, b) => s.plus(d(b.totalPaidSpend)), ZERO);
    const mktTrendNet = mkt24m.trend.reduce((s, b) => s.plus(d(b.totalAttributedNetSales)), ZERO);
    expect(mktTrendSpend.toFixed(2)).toBe(mkt24m.summary.totalPaidSpend);
    expect(mktTrendNet.toFixed(2)).toBe(mkt24m.summary.totalAttributedNetSales);

    // 3. Campaign underperformance uses netContributionAfterFees <= 0
    const infWed = mkt24m.campaigns.find((c) => c.campaignCode === "CMP-25-INF-WED")!;
    const tikReels = mkt24m.campaigns.find((c) => c.campaignCode === "CMP-25-TIK-REELS")!;
    expect(d(infWed.contributionAfterCogsAndAdSpend).gt(ZERO)).toBe(true);
    expect(d(infWed.netContributionAfterFees).lt(ZERO)).toBe(true);
    expect(infWed.isUnderperforming).toBe(true);
    expect(d(tikReels.netContributionAfterFees).gt(ZERO)).toBe(true);
    expect(tikReels.isUnderperforming).toBe(false);

    // 4. Campaign status filter & YoY comparison in Nov 2026
    expect(mktNovActive.campaigns.length).toBeGreaterThan(0);
    expect(mktNovActive.campaigns.every((c) => c.status === "active")).toBe(true);
    expect(mktNovActive.comparisonSummary).not.toBeNull();
    expect(mktNovActive.trend.length).toBe(6);

    // 5. Inventory cohort vs period return semantics
    const shoeNov = invNov.variants.find((v) => v.sku === "MNR-SHO-001-ESP-43")!;
    expect(shoeNov.cohortReturnRatePct).toBe("8.33");
    expect(shoeNov.returnRatePct).toBe("8.33");
    expect(shoeNov.periodPhysicalReturnToSalesPct).toBe("16.67");
    expect(shoeNov.alerts).not.toContain("HIGH_RETURN_RISK");

    // 6. 30/90-day velocity, OOS prioritization, and collection filter
    const zero30With90 = invNov.variants.find((v) => v.sku === "MNR-SHO-004-OXB-42")!;
    expect(zero30With90.trailing30dUnitsSold).toBe(0);
    expect(zero30With90.trailing90dUnitsSold).toBe(9);
    expect(zero30With90.daysOfInventoryCover).toBeNull();
    expect(zero30With90.daysOfInventoryCover90d).not.toBeNull();

    expect(invNov.outOfStockPrioritized).toHaveLength(2);
    expect(invNov.outOfStockPrioritized[0]?.sku).toBe("MNR-TRS-001-CHA-32");
    expect(invNov.outOfStockPrioritized[1]?.sku).toBe("MNR-SHT-002-CRI-M");

    expect(invCoastal.variants.length).toBeGreaterThan(0);
    expect(invCoastal.variants.every((v) => v.collectionName === "Coastal Linen")).toBe(true);
    expect(invCoastal.totals.totalVariants).toBe(120);

    // 7. Early-history guards prevent premature Day-10 SLOW_MOVING flags
    expect(invEarlyDay10.totals.alertCounts.SLOW_MOVING).toBe(0);
    const firstEarly = invEarlyDay10.variants[0]!;
    expect(firstEarly.observedHistoryDays).toBe(10);
    expect(firstEarly.effective30dWindowDays).toBe(10);
  });

  it("verifies Stage 4 Risk Signals, damaged-cost memo parity without write-off duplication, movement ledger balance parity, and filtered drill-down pagination on live Supabase", async () => {
    const context = await fetchDatasetContext();
    const [
      risksNov,
      risks24m,
      invNov,
      inv24m,
      pnl24m,
      ordersFiltered,
    ] = await Promise.all([
      getRiskSignalsReport({ preset: "latest_month", compareMode: "pop", context }),
      getRiskSignalsReport({ preset: "all_24_months", compareMode: "none", context }),
      getProductInventoryReport({ preset: "latest_month", context }),
      getProductInventoryReport({ preset: "all_24_months", context }),
      getProfitAndLossReport({ preset: "all_24_months", granularity: "monthly", compareMode: "none", context }),
      getOrdersDrilldownPage({
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        status: "delivered",
        channelSlug: "meta_ads",
        state: "Lagos",
        limit: 999,
        offset: 0,
      }),
    ]);

    // 1. Active campaign alert in Nov 2026; 24M includes active alert plus consolidated medium mkt_historical_underperforming signal
    const novMktSignals = risksNov.signals.filter((s) => s.category === "unprofitable_marketing");
    const mkt24Signals = risks24m.signals.filter((s) => s.category === "unprofitable_marketing");
    expect(novMktSignals.map((s) => s.id)).toEqual(["mkt_underperforming_CMP-26-TIK-BROAD"]);
    expect(novMktSignals[0]?.metricValue).not.toContain("((");
    expect(mkt24Signals.map((s) => s.id)).toEqual([
      "mkt_underperforming_CMP-26-TIK-BROAD",
      "mkt_historical_underperforming",
    ]);
    expect(mkt24Signals[1]?.severity).toBe("medium");
    expect(novMktSignals[0]?.thresholdOrBaseline).toContain("breakeven");

    // 2. Delivery subsidy wording accurately reports recovery % and unrecovered %
    const novDelivery = risksNov.signals.find((s) => s.id === "delivery_net_subsidy")!;
    expect(novDelivery.summary).toContain("recovered 46.33% of courier fulfillment expense");
    expect(novDelivery.summary).toContain("leaving 53.67%");
    expect(novDelivery.summary).not.toMatch(/exceeded .* by 53\.67%/i);

    // 3. Damaged-return memo parity without write-off double-counting
    expect(invNov.totals.totalDamagedCostMemo).toBe("23981.58");
    expect(inv24m.totals.totalDamagedCostMemo).toBe("2293571.52");
    expect(inv24m.totals.totalCohortDamagedCostMemo).toBe("2293571.52");
    expect(pnl24m.summary.operatingExpenses.inventoryWriteoffs).toBe("327826.27");

    const novDmgSignal = risksNov.signals.find((s) => s.id === "sku_damaged_return_leakage")!;
    expect(novDmgSignal.severity).toBe("info");
    expect(novDmgSignal.metricValue).toBe("₦23981.58 memo");
    expect(novDmgSignal.summary).toContain("MNR-TRD-007-CHA-L");

    const novHighRet = risksNov.signals.find((s) => s.id === "sku_high_return_drag")!;
    expect(novHighRet.metricValue).toContain("cohort return rate");
    expect(novHighRet.summary).toContain("non-additive damaged COGS memo");

    // 4. Variant movement ledger full history reconciles 1:1 with variant onHandQty & inventoryValuation
    const targetVariant = invNov.variants.find((v) => v.onHandQty > 0)!;
    const ledger = await getVariantMovementLedger({
      variantId: targetVariant.variantId,
      limit: 200,
      offset: 0,
    });
    expect(ledger.rows.length).toBe(ledger.totalCount);
    const qtySum = ledger.rows.reduce((s, m) => s + m.qty_delta, 0);
    expect(qtySum).toBe(targetVariant.onHandQty);
    expect(ledger.rows[0]?.qty_after).toBe(targetVariant.onHandQty);
    expect(ledger.rows[0]?.inventory_value_after).toBe(targetVariant.inventoryValuation);

    // 5. Filtered orders drilldown respects combined filters and clamps limit to 100 max
    expect(ordersFiltered.limit).toBe(100);
    expect(ordersFiltered.rows.length).toBeGreaterThan(0);
    expect(ordersFiltered.rows.length).toBeLessThanOrEqual(ordersFiltered.totalCount);
    expect(
      ordersFiltered.rows.every(
        (r) =>
          r.status === "delivered" &&
          r.channel_slug === "meta_ads" &&
          r.shipping_state === "Lagos"
      )
    ).toBe(true);
  });

  it("reconciles historical campaign lifecycle, cross-month Order-Cohort vs Period-Ledger attribution, cohort cutoff, and zero-spend refund tails on live Supabase", async () => {
    const context = await fetchDatasetContext();
    const [may25, nov25, dec25, year1] = await Promise.all([
      getMarketingAnalyticsReport({
        preset: "custom",
        startDate: "2025-05-01",
        endDate: "2025-05-31",
        compareMode: "none",
        context,
      }),
      getMarketingAnalyticsReport({
        preset: "custom",
        startDate: "2025-11-01",
        endDate: "2025-11-30",
        compareMode: "none",
        context,
      }),
      getMarketingAnalyticsReport({
        preset: "custom",
        startDate: "2025-12-01",
        endDate: "2025-12-31",
        compareMode: "none",
        context,
      }),
      getMarketingAnalyticsReport({
        preset: "custom",
        startDate: "2024-12-01",
        endDate: "2025-11-30",
        compareMode: "none",
        context,
      }),
    ]);

    // 1. May 2025: CMP-25-TIK-REELS was active at 2025-05-31 even though later completed by 2026-11-30
    const reelsMay = may25.campaigns.find((c) => c.campaignCode === "CMP-25-TIK-REELS")!;
    expect(reelsMay.status).toBe("active");
    expect(reelsMay.datasetStatus).toBe("completed");
    expect(reelsMay.lifecycleBucket).toBe("active_at_period_end");
    expect(reelsMay.isUnderperforming).toBe(true);
    expect(d(reelsMay.cohortContributionAfterFees).lt(ZERO)).toBe(true);

    // 2. Nov 2025: Cross-month cohort refunds reverse CMP-25-META-DETTY2 from +₦5,397.32 period contrib to -₦267,406.78 cohort contrib
    const dettyNov = nov25.campaigns.find((c) => c.campaignCode === "CMP-25-META-DETTY2")!;
    expect(dettyNov.netContributionAfterFees).toBe("5397.32");
    expect(dettyNov.cohortContributionAfterFees).toBe("-267406.78");
    expect(dettyNov.isUnderperforming).toBe(true);

    // 3. Dec 2025: Ended CMP-24-GOOG-BRAND zero-spend refund tail is NOT treated as an ad failure
    const brandDec = dec25.campaigns.find((c) => c.campaignCode === "CMP-24-GOOG-BRAND")!;
    expect(brandDec.spendAmount).toBe("0.00");
    expect(brandDec.attributedNetSales).toBe("-103720.93");
    expect(brandDec.cohortNetSales).toBe("0.00");
    expect(brandDec.isZeroSpendRefundTail).toBe(true);
    expect(brandDec.roas).toBeNull();
    expect(brandDec.cohortRoas).toBeNull();
    expect(brandDec.isUnderperforming).toBe(false);

    // 4. Year 1: Completed campaign CMP-25-TIK-BROAD stays visible as ended_in_period with exact cohort loss
    const broadY1 = year1.campaigns.find((c) => c.campaignCode === "CMP-25-TIK-BROAD")!;
    expect(broadY1.lifecycleBucket).toBe("ended_in_period");
    expect(broadY1.cohortContributionAfterFees).toBe("-4418508.14");
    expect(broadY1.isUnderperforming).toBe(true);
    expect(year1.cohortCutoffDate).toBe("2026-11-30");
  });
});
