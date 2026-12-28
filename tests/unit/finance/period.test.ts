import { describe, expect, it } from "vitest";
import {
  diffDaysInclusive,
  getCurrentWatDate,
  resolveReportingPeriod,
  type DatasetDateBounds,
} from "../../../src/lib/finance/period";

const MONARCH_BOUNDS: DatasetDateBounds = {
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
};

describe("MONARCH Africa/Lagos Period & Comparison Resolver", () => {
  it("defaults to Latest Complete Calendar Month (Nov 2026) with prior complete month PoP", () => {
    const p = resolveReportingPeriod({ bounds: MONARCH_BOUNDS });
    expect(p.startDate).toBe("2026-11-01");
    expect(p.endDate).toBe("2026-11-30");
    expect(p.dayCount).toBe(30);
    expect(p.isIncompletePeriod).toBe(false);
    expect(p.comparison.available).toBe(true);
    expect(p.comparison.startDate).toBe("2026-10-01");
    expect(p.comparison.endDate).toBe("2026-10-31");
  });

  it("handles mid-month asOfDate by choosing the latest complete month for latest_month preset", () => {
    const p = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2026-12-15" },
      preset: "latest_month",
    });
    expect(p.startDate).toBe("2026-11-01");
    expect(p.endDate).toBe("2026-11-30");
    expect(p.isIncompletePeriod).toBe(false);
  });

  it("flags QTD and YTD as incomplete and computes equivalent elapsed-day PoP comparisons", () => {
    const qtd = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "qtd",
      granularity: "monthly",
      compareMode: "pop",
    });
    expect(qtd.startDate).toBe("2026-10-01");
    expect(qtd.endDate).toBe("2026-11-30");
    expect(qtd.dayCount).toBe(61);
    expect(qtd.isIncompletePeriod).toBe(true);
    expect(qtd.comparison.isEquivalentElapsedSpan).toBe(true);
    expect(qtd.comparison.startDate).toBe("2026-07-01");
    expect(qtd.comparison.endDate).toBe("2026-08-30");

    const ytd = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "ytd",
      compareMode: "yoy",
    });
    expect(ytd.startDate).toBe("2026-01-01");
    expect(ytd.endDate).toBe("2026-11-30");
    expect(ytd.isIncompletePeriod).toBe(true);
    expect(ytd.comparison.available).toBe(true);
    expect(ytd.comparison.startDate).toBe("2025-01-01");
    expect(ytd.comparison.endDate).toBe("2025-11-30");
  });

  it("disables YoY gracefully when prior-year window precedes earliestDate", () => {
    const p = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2025-10-01",
      endDate: "2025-10-31",
      compareMode: "yoy",
    });
    expect(p.comparison.available).toBe(false);
    expect(p.comparison.unavailableReason).toContain("12+ months");
  });

  it("clamps out-of-range custom dates and marks partial quarterly buckets", () => {
    const p = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2024-01-01",
      endDate: "2024-12-07",
      granularity: "quarterly",
    });
    expect(p.wasClamped).toBe(true);
    expect(p.startDate).toBe("2024-12-01");
    expect(p.endDate).toBe("2024-12-07");
    expect(p.buckets).toHaveLength(1);
    expect(p.buckets[0]?.isPartial).toBe(true);
  });

  it("formats Africa/Lagos (UTC+1) date deterministically across midnight UTC boundary", () => {
    // 2026-11-30T23:30:00Z is already 2026-12-01 00:30 WAT
    expect(getCurrentWatDate(new Date("2026-11-30T23:30:00Z"))).toBe("2026-12-01");
    expect(getCurrentWatDate(new Date("2026-11-30T22:59:59Z"))).toBe("2026-11-30");
  });

  it("detects incomplete multi-month custom ranges and partial quarters consistently across granularities", () => {
    for (const granularity of ["daily", "weekly", "monthly", "quarterly"] as const) {
      const multiMonthPartial = resolveReportingPeriod({
        bounds: MONARCH_BOUNDS,
        preset: "custom",
        startDate: "2026-10-01",
        endDate: "2026-11-15",
        granularity,
        compareMode: "pop",
      });
      expect(multiMonthPartial.isIncompletePeriod).toBe(true);
      expect(multiMonthPartial.dayCount).toBe(46);
      // Multi-month custom partial span must NOT truncate PoP to a 30-day September window
      expect(multiMonthPartial.comparison.startDate).toBe("2026-08-16");
      expect(multiMonthPartial.comparison.endDate).toBe("2026-09-30");
      expect(
        diffDaysInclusive(
          multiMonthPartial.comparison.startDate!,
          multiMonthPartial.comparison.endDate!
        )
      ).toBe(46);

      const multiMonthYoy = resolveReportingPeriod({
        bounds: MONARCH_BOUNDS,
        preset: "custom",
        startDate: "2026-10-01",
        endDate: "2026-11-15",
        granularity,
        compareMode: "yoy",
      });
      expect(multiMonthYoy.comparison.startDate).toBe("2025-10-01");
      expect(multiMonthYoy.comparison.endDate).toBe("2025-11-15");
      expect(multiMonthYoy.comparison.isEquivalentElapsedSpan).toBe(true);
    }

    // Whole-month partial quarter (Oct+Nov) is complete on monthly granularity, partial on quarterly, and always incomplete as QTD
    const twoMonthMonthly = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2026-10-01",
      endDate: "2026-11-30",
      granularity: "monthly",
    });
    expect(twoMonthMonthly.isIncompletePeriod).toBe(false);

    const twoMonthQuarterly = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2026-10-01",
      endDate: "2026-11-30",
      granularity: "quarterly",
    });
    expect(twoMonthQuarterly.isIncompletePeriod).toBe(true);

    // Front-clamped QTD near earliestDate is detected as incomplete
    const frontClampedQtd = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2024-12-31" },
      preset: "qtd",
      granularity: "monthly",
      compareMode: "pop",
    });
    expect(frontClampedQtd.startDate).toBe("2024-12-01");
    expect(frontClampedQtd.endDate).toBe("2024-12-31");
    expect(frontClampedQtd.isIncompletePeriod).toBe(true);
    expect(frontClampedQtd.comparison.available).toBe(false);
  });

  it("keeps last_30_days PoP comparisons symmetric (30 vs 30 days) across month-end boundaries", () => {
    const nov30 = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "last_30_days",
      granularity: "daily",
      compareMode: "pop",
    });
    expect(nov30.startDate).toBe("2026-11-01");
    expect(nov30.endDate).toBe("2026-11-30");
    expect(nov30.dayCount).toBe(30);
    expect(nov30.isIncompletePeriod).toBe(false);
    expect(nov30.comparison.startDate).toBe("2026-10-02");
    expect(nov30.comparison.endDate).toBe("2026-10-31");
    expect(diffDaysInclusive(nov30.comparison.startDate!, nov30.comparison.endDate!)).toBe(30);

    const oct31 = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2026-10-31" },
      preset: "last_30_days",
      granularity: "monthly",
      compareMode: "pop",
    });
    expect(oct31.startDate).toBe("2026-10-02");
    expect(oct31.endDate).toBe("2026-10-31");
    expect(oct31.isIncompletePeriod).toBe(false);
    expect(oct31.comparison.startDate).toBe("2026-09-02");
    expect(oct31.comparison.endDate).toBe("2026-10-01");
    expect(diffDaysInclusive(oct31.comparison.startDate!, oct31.comparison.endDate!)).toBe(30);

    const oct31Yoy = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2026-10-31" },
      preset: "last_30_days",
      granularity: "monthly",
      compareMode: "yoy",
    });
    expect(oct31Yoy.comparison.startDate).toBe("2025-10-02");
    expect(oct31Yoy.comparison.endDate).toBe("2025-10-31");
    expect(oct31Yoy.comparison.isEquivalentElapsedSpan).toBe(false);
  });

  it("handles complete quarter/year PoP and month-end / leap-year YoY comparisons accurately", () => {
    const completeQ3 = resolveReportingPeriod({
      bounds: { earliestDate: "2024-12-01", asOfDate: "2026-09-30" },
      preset: "qtd",
      granularity: "monthly",
      compareMode: "pop",
    });
    expect(completeQ3.isIncompletePeriod).toBe(false);
    expect(completeQ3.comparison.startDate).toBe("2026-04-01");
    expect(completeQ3.comparison.endDate).toBe("2026-06-30");

    const completeYtd2025 = resolveReportingPeriod({
      bounds: { earliestDate: "2023-01-01", asOfDate: "2025-12-31" },
      preset: "ytd",
      granularity: "monthly",
      compareMode: "pop",
    });
    expect(completeYtd2025.isIncompletePeriod).toBe(false);
    expect(completeYtd2025.comparison.startDate).toBe("2024-01-01");
    expect(completeYtd2025.comparison.endDate).toBe("2024-12-31");

    // Same-month 30-day MTD ending Mar 30 clamps PoP cleanly to Feb 28 (never spilling into March)
    const marMtd = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2026-03-01",
      endDate: "2026-03-30",
      compareMode: "pop",
    });
    expect(marMtd.isIncompletePeriod).toBe(true);
    expect(marMtd.comparison.startDate).toBe("2026-02-01");
    expect(marMtd.comparison.endDate).toBe("2026-02-28");
    expect(marMtd.comparison.isEquivalentElapsedSpan).toBe(true);

    // Complete Feb 2025 YoY aligns to complete leap-year Feb 2024 (29 days), while partial Feb 1..15 aligns to 15 days
    const fullFeb2025Yoy = resolveReportingPeriod({
      bounds: { earliestDate: "2024-01-01", asOfDate: "2025-02-28" },
      preset: "latest_month",
      compareMode: "yoy",
    });
    expect(fullFeb2025Yoy.comparison.startDate).toBe("2024-02-01");
    expect(fullFeb2025Yoy.comparison.endDate).toBe("2024-02-29");
    expect(fullFeb2025Yoy.comparison.isEquivalentElapsedSpan).toBe(false);

    const partialFeb2025Yoy = resolveReportingPeriod({
      bounds: { earliestDate: "2024-01-01", asOfDate: "2025-02-28" },
      preset: "custom",
      startDate: "2025-02-01",
      endDate: "2025-02-15",
      compareMode: "yoy",
    });
    expect(partialFeb2025Yoy.comparison.startDate).toBe("2024-02-01");
    expect(partialFeb2025Yoy.comparison.endDate).toBe("2024-02-15");
    expect(partialFeb2025Yoy.comparison.isEquivalentElapsedSpan).toBe(true);
  });

  it("rejects non-existent calendar dates and normalizes inverted custom bounds with wasClamped", () => {
    expect(() =>
      resolveReportingPeriod({
        bounds: MONARCH_BOUNDS,
        preset: "custom",
        startDate: "2025-02-29", // 2025 is not a leap year
        endDate: "2025-03-05",
      })
    ).toThrow(RangeError);

    const swapped = resolveReportingPeriod({
      bounds: MONARCH_BOUNDS,
      preset: "custom",
      startDate: "2026-11-20",
      endDate: "2026-11-10",
    });
    expect(swapped.wasClamped).toBe(true);
    expect(swapped.startDate).toBe("2026-11-10");
    expect(swapped.endDate).toBe("2026-11-20");
  });
});
