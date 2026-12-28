import { describe, expect, it } from "vitest";
import { hasDatabaseUrl, hasSupabaseRestKeys } from "../../src/lib/config/env";
import { getDashboardOverviewData } from "../../src/lib/dashboard/get-dashboard-overview-data";
import { getBusinessOverviewReport } from "../../src/lib/finance/overview";
import { getProfitAndLossReport } from "../../src/lib/finance/pnl";
import { d, ZERO } from "../../src/lib/finance/precision";

const liveEnabled = hasDatabaseUrl() && hasSupabaseRestKeys();

describe.runIf(liveEnabled)("Milestone 3 Stage 2 Live Supabase Overview Dashboard Integration", () => {
  it("loads default Latest Complete Month (Nov 2026) in exact kobo parity with Milestone 2 finance services", async () => {
    const [dashData, directOverview, directPnl] = await Promise.all([
      getDashboardOverviewData({}),
      getBusinessOverviewReport({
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

    expect(dashData.status).toBe("ready");
    if (dashData.status !== "ready") return;

    expect(dashData.comparisonCapabilities.yoyAvailable).toBe(true);
    expect(dashData.overview.period.startDate).toBe("2026-11-01");
    expect(dashData.overview.period.endDate).toBe("2026-11-30");
    expect(dashData.overview.kpis).toEqual(directOverview.kpis);
    expect(dashData.overview.profitabilityTrend).toEqual(directOverview.profitabilityTrend);
    expect(dashData.overview.riskSignals).toEqual(directOverview.riskSignals);
    expect(dashData.pnlSummary.netProfitAfterTax).toBe(directPnl.summary.netProfitAfterTax);

    // Confirm chart trend buckets reconcile to summary NPAT and Net Sales to exact kobo
    const trendSales = dashData.overview.profitabilityTrend.reduce(
      (sum, pt) => sum.plus(d(pt.netMerchandiseSales)),
      ZERO
    );
    const trendNpat = dashData.overview.profitabilityTrend.reduce(
      (sum, pt) => sum.plus(d(pt.netProfitAfterTax)),
      ZERO
    );
    expect(trendSales.toFixed(2)).toBe(dashData.pnlSummary.netMerchandiseSales);
    expect(trendNpat.toFixed(2)).toBe(dashData.pnlSummary.netProfitAfterTax);

    // Confirm inventory highlights cover all 7 categories and capped SKU slices
    expect(dashData.inventoryHighlights.categories).toHaveLength(7);
    expect(dashData.inventoryHighlights.topPerformingVariants.length).toBeLessThanOrEqual(5);
    expect(dashData.marketingHighlights.channels.length).toBeGreaterThanOrEqual(5);
    expect(dashData.marketingHighlights.cohortCutoffDate).toBe("2026-11-30");
    expect(
      dashData.pnlBreakdownRows.some((r) => r.lineKey === "total_operating_revenue")
    ).toBe(true);
  });

  it("surfaces historical ended/active campaign losses in May 2025 & Year 1, handles Nov 2025 cross-month cohort loss, and clamps out-of-bounds custom URL granularity on live Supabase", async () => {
    const [may25, year1, nov25, clampedEarly] = await Promise.all([
      getDashboardOverviewData({
        preset: "custom",
        start: "2025-05-01",
        end: "2025-05-31",
        compare: "none",
      }),
      getDashboardOverviewData({
        preset: "custom",
        start: "2024-12-01",
        end: "2025-11-30",
        compare: "none",
      }),
      getDashboardOverviewData({
        preset: "custom",
        start: "2025-11-01",
        end: "2025-11-30",
        compare: "none",
      }),
      getDashboardOverviewData({
        preset: "custom",
        start: "2024-01-01",
        end: "2024-06-01",
        compare: "none",
      }),
    ]);

    expect(may25.status).toBe("ready");
    if (may25.status === "ready") {
      expect(may25.marketingHighlights.activeUnderperformingCount).toBe(1);
      expect(may25.marketingHighlights.flaggedActiveCampaigns[0]?.campaignCode).toBe(
        "CMP-25-TIK-REELS"
      );
    }

    expect(year1.status).toBe("ready");
    if (year1.status === "ready") {
      expect(year1.marketingHighlights.endedUnderperformingCount).toBe(3);
      expect(
        year1.overview.riskSignals.some((s) => s.id === "mkt_historical_underperforming")
      ).toBe(true);
    }

    expect(nov25.status).toBe("ready");
    if (nov25.status === "ready") {
      expect(nov25.marketingHighlights.flaggedActiveCampaigns.some(
        (c) => c.campaignCode === "CMP-25-META-DETTY2" && c.cohortContributionAfterFees === "-267406.78"
      )).toBe(true);
    }

    expect(clampedEarly.status).toBe("ready");
    if (clampedEarly.status === "ready") {
      expect(clampedEarly.overview.period.startDate).toBe("2024-12-01");
      expect(clampedEarly.overview.period.endDate).toBe("2024-12-01");
      expect(clampedEarly.overview.period.granularity).toBe("daily");
    }
  });

  it("handles period switches across All 24 Months, YTD incomplete window, Last 30 Days, and Custom Range", async () => {
    const [all24m, ytd, last30, earlyCustom] = await Promise.all([
      getDashboardOverviewData({
        preset: "all_24_months",
        granularity: "quarterly",
        compare: "none",
      }),
      getDashboardOverviewData({
        preset: "ytd",
        compare: "yoy",
      }),
      getDashboardOverviewData({
        preset: "last_30_days",
        compare: "pop",
      }),
      getDashboardOverviewData({
        preset: "custom",
        start: "2024-12-01",
        end: "2025-03-31",
        compare: "yoy",
      }),
    ]);

    expect(all24m.status).toBe("ready");
    if (all24m.status === "ready") {
      expect(all24m.comparisonCapabilities.yoyAvailable).toBe(false);
      expect(all24m.pnlSummary.netMerchandiseSales).toBe("427004323.89");
      expect(all24m.pnlSummary.netProfitAfterTax).toBe("39314172.14");
      expect(all24m.overview.profitabilityTrend.length).toBe(9);
    }

    expect(ytd.status).toBe("ready");
    if (ytd.status === "ready") {
      expect(ytd.overview.period.isIncompletePeriod).toBe(true);
      expect(ytd.overview.period.comparison.isEquivalentElapsedSpan).toBe(true);
      expect(ytd.overview.period.comparison.available).toBe(true);
    }

    expect(last30.status).toBe("ready");
    if (last30.status === "ready") {
      expect(last30.overview.period.dayCount).toBe(30);
      expect(last30.overview.period.comparison.available).toBe(true);
    }

    expect(earlyCustom.status).toBe("ready");
    if (earlyCustom.status === "ready") {
      expect(earlyCustom.comparisonCapabilities.yoyAvailable).toBe(false);
      expect(earlyCustom.overview.period.comparison.available).toBe(false);
    }
  });
});
