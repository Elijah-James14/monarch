import { z } from "zod";

export const PeriodPresetSchema = z.enum([
  "latest_month",
  "last_30_days",
  "qtd",
  "ytd",
  "last_12_months",
  "all_24_months",
  "custom",
]);
export type PeriodPreset = z.infer<typeof PeriodPresetSchema>;

export const GranularitySchema = z.enum(["daily", "weekly", "monthly", "quarterly"]);
export type TimeGranularity = z.infer<typeof GranularitySchema>;

export const CompareModeSchema = z.enum(["pop", "yoy", "none"]);
export type CompareMode = z.infer<typeof CompareModeSchema>;

export interface DatasetDateBounds {
  earliestDate: string; // YYYY-MM-DD (WAT)
  asOfDate: string; // YYYY-MM-DD (WAT)
}

export interface TimeBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  isPartial: boolean;
}

export interface ResolvedComparisonWindow {
  mode: CompareMode;
  available: boolean;
  label: string;
  startDate: string | null;
  endDate: string | null;
  isEquivalentElapsedSpan: boolean;
  unavailableReason: string | null;
}

export interface ResolvedReportingPeriod {
  preset: PeriodPreset;
  granularity: TimeGranularity;
  startDate: string;
  endDate: string;
  dayCount: number;
  isIncompletePeriod: boolean;
  incompleteReason: string | null;
  wasClamped: boolean;
  buckets: TimeBucket[];
  comparison: ResolvedComparisonWindow;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertIsoDate(dateStr: string, label = "date"): void {
  if (!ISO_DATE_RE.test(dateStr)) {
    throw new RangeError(`Invalid ${label} "${dateStr}"; expected YYYY-MM-DD`);
  }
  const [y, m, d] = dateStr.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new RangeError(`Calendar invalid ${label} "${dateStr}"`);
  }
}

export function parseUtcDate(dateStr: string): Date {
  assertIsoDate(dateStr);
  const [y, m, d] = dateStr.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, deltaDays: number): string {
  const dt = parseUtcDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDate(dt);
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const startMs = parseUtcDate(startDate).getTime();
  const endMs = parseUtcDate(endDate).getTime();
  return Math.round((endMs - startMs) / 86400000) + 1;
}

/**
 * Resolves the canonical trailing-12-month inclusive date window ending on anchorEndDate
 * (e.g., 2025-12-01..2026-11-30 = 365 days), clamped to earliestDate.
 */
export function resolveTrailing12MonthWindow(
  anchorEndDate: string,
  earliestDate: string
): { windowStart: string; windowEnd: string; daysCovered: number } {
  assertIsoDate(anchorEndDate, "anchorEndDate");
  assertIsoDate(earliestDate, "earliestDate");
  const oneYearBack = addDays(shiftDateByMonthsClamped(anchorEndDate, -12), 1);
  const windowStart = oneYearBack < earliestDate ? earliestDate : oneYearBack;
  const daysCovered = Math.max(1, diffDaysInclusive(windowStart, anchorEndDate));
  return { windowStart, windowEnd: anchorEndDate, daysCovered };
}

export function monthStart(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

export function monthEnd(dateStr: string): string {
  const [y, m] = dateStr.slice(0, 7).split("-").map(Number) as [number, number];
  return formatUtcDate(new Date(Date.UTC(y, m, 0)));
}

export function addCalendarMonths(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split("-").map(Number) as [number, number];
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function shiftDateByMonthsClamped(dateStr: string, deltaMonths: number): string {
  const [y, m, d] = dateStr.split("-").map(Number) as [number, number, number];
  const targetFirst = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const lastDay = new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return formatUtcDate(
    new Date(
      Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), Math.min(d, lastDay))
    )
  );
}

export function quarterStart(dateStr: string): string {
  const [y, m] = dateStr.split("-").map(Number) as [number, number];
  const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(qStartMonth).padStart(2, "0")}-01`;
}

export function quarterEnd(dateStr: string): string {
  const [y, m] = dateStr.split("-").map(Number) as [number, number];
  const qEndMonth = Math.floor((m - 1) / 3) * 3 + 3;
  return formatUtcDate(new Date(Date.UTC(y, qEndMonth, 0)));
}

export function yearStart(dateStr: string): string {
  return `${dateStr.slice(0, 4)}-01-01`;
}

export function yearEnd(dateStr: string): string {
  return `${dateStr.slice(0, 4)}-12-31`;
}

/**
 * Formats current Africa/Lagos (WAT, UTC+1) date string without relying on host OS timezone.
 */
export function getCurrentWatDate(now: Date = new Date()): string {
  const watMs = now.getTime() + 60 * 60 * 1000;
  return formatUtcDate(new Date(watMs));
}

export function clampDate(dateStr: string, bounds: DatasetDateBounds): { date: string; clamped: boolean } {
  assertIsoDate(dateStr);
  if (dateStr < bounds.earliestDate) return { date: bounds.earliestDate, clamped: true };
  if (dateStr > bounds.asOfDate) return { date: bounds.asOfDate, clamped: true };
  return { date: dateStr, clamped: false };
}

function isWholeCalendarMonthsSpan(startDate: string, endDate: string): number | null {
  if (startDate !== monthStart(startDate) || endDate !== monthEnd(endDate)) {
    return null;
  }
  const [sy, sm] = startDate.slice(0, 7).split("-").map(Number) as [number, number];
  const [ey, em] = endDate.slice(0, 7).split("-").map(Number) as [number, number];
  return (ey - sy) * 12 + (em - sm) + 1;
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function buildTimeBuckets(
  startDate: string,
  endDate: string,
  granularity: TimeGranularity
): TimeBucket[] {
  const buckets: TimeBucket[] = [];

  if (granularity === "daily") {
    let cur = startDate;
    while (cur <= endDate) {
      buckets.push({
        key: cur,
        label: cur,
        startDate: cur,
        endDate: cur,
        isPartial: false,
      });
      cur = addDays(cur, 1);
    }
    return buckets;
  }

  if (granularity === "weekly") {
    let cur = startDate;
    while (cur <= endDate) {
      const dt = parseUtcDate(cur);
      const isoDay = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay(); // Mon=1..Sun=7
      const naturalWeekEnd = addDays(cur, 7 - isoDay);
      const naturalWeekStart = addDays(cur, -(isoDay - 1));
      const bEnd = naturalWeekEnd < endDate ? naturalWeekEnd : endDate;
      const isPartial = cur !== naturalWeekStart || bEnd !== naturalWeekEnd;
      buckets.push({
        key: `${cur}_${bEnd}`,
        label: `Wk ${cur.slice(5)}`,
        startDate: cur,
        endDate: bEnd,
        isPartial,
      });
      cur = addDays(bEnd, 1);
    }
    return buckets;
  }

  if (granularity === "monthly") {
    let ym = startDate.slice(0, 7);
    const endYm = endDate.slice(0, 7);
    while (ym <= endYm) {
      const naturalStart = `${ym}-01`;
      const naturalEnd = monthEnd(naturalStart);
      const bStart = naturalStart > startDate ? naturalStart : startDate;
      const bEnd = naturalEnd < endDate ? naturalEnd : endDate;
      const [y, m] = ym.split("-").map(Number) as [number, number];
      buckets.push({
        key: ym,
        label: `${MONTH_ABBR[m - 1]} ${y}`,
        startDate: bStart,
        endDate: bEnd,
        isPartial: bStart !== naturalStart || bEnd !== naturalEnd,
      });
      ym = addCalendarMonths(ym, 1);
    }
    return buckets;
  }

  // quarterly
  let cur = startDate;
  while (cur <= endDate) {
    const natStart = quarterStart(cur);
    const natEnd = quarterEnd(cur);
    const bStart = natStart > startDate ? natStart : startDate;
    const bEnd = natEnd < endDate ? natEnd : endDate;
    const [y, m] = cur.split("-").map(Number) as [number, number];
    const qNum = Math.floor((m - 1) / 3) + 1;
    buckets.push({
      key: `${y}-Q${qNum}`,
      label: `Q${qNum} ${y}`,
      startDate: bStart,
      endDate: bEnd,
      isPartial: bStart !== natStart || bEnd !== natEnd,
    });
    cur = addDays(natEnd, 1);
  }
  return buckets;
}

/**
 * Resolves a reporting period preset or custom range anchored strictly to dataset bounds
 * in Africa/Lagos (WAT), along with PoP / YoY comparison windows and incomplete-period flags.
 */
export function resolveReportingPeriod(params: {
  bounds: DatasetDateBounds;
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  granularity?: TimeGranularity;
  compareMode?: CompareMode;
}): ResolvedReportingPeriod {
  const { bounds } = params;
  assertIsoDate(bounds.earliestDate, "earliestDate");
  assertIsoDate(bounds.asOfDate, "asOfDate");

  const preset: PeriodPreset = params.preset ?? "latest_month";
  const granularity: TimeGranularity = params.granularity ?? "monthly";
  const compareMode: CompareMode = params.compareMode ?? "pop";

  let rawStart: string;
  let rawEnd: string;

  if (preset === "latest_month") {
    const asOfEndOfMonth = monthEnd(bounds.asOfDate);
    if (bounds.asOfDate === asOfEndOfMonth) {
      rawStart = monthStart(bounds.asOfDate);
      rawEnd = bounds.asOfDate;
    } else {
      const prevYm = addCalendarMonths(bounds.asOfDate.slice(0, 7), -1);
      rawStart = `${prevYm}-01`;
      rawEnd = monthEnd(rawStart);
    }
  } else if (preset === "last_30_days") {
    rawEnd = bounds.asOfDate;
    rawStart = addDays(bounds.asOfDate, -29);
  } else if (preset === "qtd") {
    rawStart = quarterStart(bounds.asOfDate);
    rawEnd = bounds.asOfDate;
  } else if (preset === "ytd") {
    rawStart = yearStart(bounds.asOfDate);
    rawEnd = bounds.asOfDate;
  } else if (preset === "last_12_months") {
    const startYm = addCalendarMonths(bounds.asOfDate.slice(0, 7), -11);
    rawStart = `${startYm}-01`;
    rawEnd = bounds.asOfDate;
  } else if (preset === "all_24_months") {
    rawStart = bounds.earliestDate;
    rawEnd = bounds.asOfDate;
  } else {
    if (!params.startDate || !params.endDate) {
      throw new RangeError("Custom period preset requires both startDate and endDate");
    }
    rawStart = params.startDate;
    rawEnd = params.endDate;
  }

  const clampedStart = clampDate(rawStart, bounds);
  const clampedEnd = clampDate(rawEnd, bounds);
  let startDate = clampedStart.date;
  let endDate = clampedEnd.date;
  let wasClamped = clampedStart.clamped || clampedEnd.clamped;

  if (startDate > endDate) {
    const tmp = startDate;
    startDate = endDate;
    endDate = tmp;
    wasClamped = true;
  }

  const dayCount = diffDaysInclusive(startDate, endDate);
  const buckets = buildTimeBuckets(startDate, endDate, granularity);

  // Incomplete period detection based on calendar boundaries (independent of daily/weekly/monthly chart granularity)
  // plus partial-quarter disclosure when viewing quarterly columns across partial quarters.
  const isMonthBoundarySpan =
    startDate === monthStart(startDate) && endDate === monthEnd(endDate);
  const isQtdTruncated =
    preset === "qtd" &&
    (startDate !== quarterStart(startDate) || endDate !== quarterEnd(endDate));
  const isYtdTruncated =
    preset === "ytd" &&
    (startDate !== yearStart(startDate) || endDate !== yearEnd(endDate));
  const isRolling30Truncated = preset === "last_30_days" && dayCount < 30;
  const isCustomPartialCalendarSpan =
    preset !== "qtd" &&
    preset !== "ytd" &&
    preset !== "last_30_days" &&
    !isMonthBoundarySpan;

  const isCalendarIncomplete =
    isQtdTruncated || isYtdTruncated || isRolling30Truncated || isCustomPartialCalendarSpan;
  const hasPartialQuarterlyBuckets =
    granularity === "quarterly" &&
    preset !== "last_30_days" &&
    buckets.some((b) => b.isPartial);

  let isIncompletePeriod = false;
  let incompleteReason: string | null = null;

  if (isQtdTruncated) {
    isIncompletePeriod = true;
    incompleteReason =
      endDate !== quarterEnd(endDate)
        ? `Incomplete quarter-to-date through ${endDate}`
        : `Truncated quarter starting ${startDate} through ${endDate}`;
  } else if (isYtdTruncated) {
    isIncompletePeriod = true;
    incompleteReason =
      endDate !== yearEnd(endDate)
        ? `Incomplete year-to-date through ${endDate}`
        : `Truncated year starting ${startDate} through ${endDate}`;
  } else if (isRolling30Truncated) {
    isIncompletePeriod = true;
    incompleteReason = `Truncated 30-day rolling window (${dayCount} days through ${endDate})`;
  } else if (isCustomPartialCalendarSpan) {
    isIncompletePeriod = true;
    incompleteReason =
      startDate === monthStart(endDate) && endDate !== monthEnd(endDate)
        ? `Incomplete month-to-date through ${endDate}`
        : `Incomplete custom calendar span (${startDate} to ${endDate})`;
  } else if (hasPartialQuarterlyBuckets) {
    isIncompletePeriod = true;
    incompleteReason = `Contains partial quarterly bucket ending ${endDate}`;
  }

  // Comparison window resolution (strictly invariant with respect to chart granularity)
  let comparison: ResolvedComparisonWindow;
  const wholeMonths = isWholeCalendarMonthsSpan(startDate, endDate);

  if (compareMode === "none") {
    comparison = {
      mode: "none",
      available: false,
      label: "No comparison",
      startDate: null,
      endDate: null,
      isEquivalentElapsedSpan: false,
      unavailableReason: null,
    };
  } else if (compareMode === "yoy") {
    let yoyStart: string;
    let yoyEnd: string;
    if (wholeMonths !== null && preset !== "last_30_days" && !isCalendarIncomplete) {
      // Complete calendar months/quarters/years align to full prior-year calendar months (e.g., Feb 2025 -> Feb 2024 29d)
      const prevStartYm = addCalendarMonths(startDate.slice(0, 7), -12);
      const prevEndYm = addCalendarMonths(endDate.slice(0, 7), -12);
      yoyStart = `${prevStartYm}-01`;
      yoyEnd = monthEnd(`${prevEndYm}-01`);
    } else {
      yoyStart = shiftDateByMonthsClamped(startDate, -12);
      yoyEnd = shiftDateByMonthsClamped(endDate, -12);
    }

    if (yoyStart < bounds.earliestDate || yoyEnd < bounds.earliestDate) {
      comparison = {
        mode: "yoy",
        available: false,
        label: "Previous Year (YoY)",
        startDate: null,
        endDate: null,
        isEquivalentElapsedSpan: false,
        unavailableReason: "Requires 12+ months prior baseline within dataset bounds",
      };
    } else {
      comparison = {
        mode: "yoy",
        available: true,
        label: `YoY (${yoyStart} to ${yoyEnd})`,
        startDate: yoyStart,
        endDate: yoyEnd,
        isEquivalentElapsedSpan: isCalendarIncomplete,
        unavailableReason: null,
      };
    }
  } else {
    // Previous Period (PoP)
    let popStart: string;
    let popEnd: string;
    let isEquivalentElapsedSpan = false;
    let labelPrefix = "Prior Period";

    if (preset === "last_30_days") {
      // Rolling 30-day window always compares to the immediately preceding equal-day span (30 days vs 30 days)
      popEnd = addDays(startDate, -1);
      popStart = addDays(popEnd, -(dayCount - 1));
      labelPrefix = dayCount === 30 ? "Prior 30 Days" : `Prior ${dayCount}-Day Window`;
    } else if (wholeMonths !== null && !isCalendarIncomplete) {
      const prevStartYm = addCalendarMonths(startDate.slice(0, 7), -wholeMonths);
      const prevEndYm = addCalendarMonths(endDate.slice(0, 7), -wholeMonths);
      popStart = `${prevStartYm}-01`;
      popEnd = monthEnd(`${prevEndYm}-01`);
      labelPrefix = wholeMonths === 1 ? "Prior Month" : `Prior ${wholeMonths} Months`;
    } else if (preset === "qtd" && isQtdTruncated && startDate === quarterStart(startDate)) {
      // Compare elapsed QTD days against equivalent elapsed days from prior quarter start, clamped to priorQEnd
      const priorQStart = quarterStart(addDays(startDate, -1));
      const priorQEnd = quarterEnd(priorQStart);
      const candidateEnd = addDays(priorQStart, dayCount - 1);
      popStart = priorQStart;
      popEnd = candidateEnd <= priorQEnd ? candidateEnd : priorQEnd;
      isEquivalentElapsedSpan = true;
      labelPrefix = `Prior Quarter (${dayCount}-day pace)`;
    } else if (preset === "ytd" && isYtdTruncated && startDate === yearStart(startDate)) {
      const priorYear = Number(startDate.slice(0, 4)) - 1;
      const priorYStart = `${priorYear}-01-01`;
      const priorYEnd = `${priorYear}-12-31`;
      const candidateEnd = addDays(priorYStart, dayCount - 1);
      popStart = priorYStart;
      popEnd = candidateEnd <= priorYEnd ? candidateEnd : priorYEnd;
      isEquivalentElapsedSpan = true;
      labelPrefix = `Prior Year (${dayCount}-day pace)`;
    } else if (startDate === monthStart(endDate) && endDate !== monthEnd(endDate)) {
      // Strictly same-month MTD partial window vs prior month equivalent elapsed days (never triggers on multi-month spans)
      const prevYm = addCalendarMonths(startDate.slice(0, 7), -1);
      popStart = `${prevYm}-01`;
      const prevMonthLast = monthEnd(popStart);
      const candidateEnd = addDays(popStart, dayCount - 1);
      popEnd = candidateEnd <= prevMonthLast ? candidateEnd : prevMonthLast;
      isEquivalentElapsedSpan = true;
      labelPrefix = `Prior Month (${dayCount}-day pace)`;
    } else {
      popEnd = addDays(startDate, -1);
      popStart = addDays(popEnd, -(dayCount - 1));
    }

    if (popStart < bounds.earliestDate || popEnd < bounds.earliestDate) {
      comparison = {
        mode: "pop",
        available: false,
        label: labelPrefix,
        startDate: null,
        endDate: null,
        isEquivalentElapsedSpan,
        unavailableReason: "Prior period falls outside dataset start date",
      };
    } else {
      comparison = {
        mode: "pop",
        available: true,
        label: `${labelPrefix} (${popStart} to ${popEnd})`,
        startDate: popStart,
        endDate: popEnd,
        isEquivalentElapsedSpan,
        unavailableReason: null,
      };
    }
  }

  return {
    preset,
    granularity,
    startDate,
    endDate,
    dayCount,
    isIncompletePeriod,
    incompleteReason,
    wasClamped,
    buckets,
    comparison,
  };
}
