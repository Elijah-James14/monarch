import { z } from "zod";
import {
  assertIsoDate,
  CompareModeSchema,
  diffDaysInclusive,
  GranularitySchema,
  PeriodPresetSchema,
  type CompareMode,
  type DatasetDateBounds,
  type PeriodPreset,
  type TimeGranularity,
} from "@/lib/finance/period";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export interface PresetOption {
  value: PeriodPreset;
  label: string;
  shortLabel: string;
}

export const PERIOD_PRESET_OPTIONS: readonly PresetOption[] = [
  { value: "latest_month", label: "Latest Complete Month", shortLabel: "Latest Month" },
  { value: "last_30_days", label: "Last 30 Days", shortLabel: "Last 30d" },
  { value: "qtd", label: "Quarter to Date", shortLabel: "QTD" },
  { value: "ytd", label: "Year to Date", shortLabel: "YTD" },
  { value: "last_12_months", label: "Last 12 Months", shortLabel: "Last 12M" },
  { value: "all_24_months", label: "All 24 Months", shortLabel: "All 24M" },
  { value: "custom", label: "Custom Range", shortLabel: "Custom" },
] as const;

export const GRANULARITY_OPTIONS: ReadonlyArray<{
  value: TimeGranularity;
  label: string;
}> = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
] as const;

export const COMPARE_MODE_OPTIONS: ReadonlyArray<{
  value: CompareMode;
  label: string;
  shortLabel: string;
}> = [
  { value: "pop", label: "Previous Period (PoP)", shortLabel: "Previous Period" },
  { value: "yoy", label: "Previous Year (YoY)", shortLabel: "Previous Year" },
  { value: "none", label: "No Comparison", shortLabel: "None" },
] as const;

export interface ParsedOverviewParams {
  preset: PeriodPreset;
  granularity: TimeGranularity;
  granularitySource: "auto" | "explicit";
  compareMode: CompareMode;
  startDate?: string;
  endDate?: string;
  paramNotices: string[];
}

function takeFirstParam(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

function tryValidIsoDate(val: string | undefined): string | null {
  if (!val) return null;
  try {
    assertIsoDate(val);
    return val;
  } catch {
    return null;
  }
}

/**
 * Selects a readable chart/statement bucket density when the user switches presets
 * without locking an explicit granularity override.
 */
export function resolveDefaultGranularityForPreset(
  preset: PeriodPreset,
  startDate?: string,
  endDate?: string
): TimeGranularity {
  if (preset === "latest_month" || preset === "last_30_days") {
    return "daily";
  }
  if (preset === "qtd") {
    return "weekly";
  }
  if (preset === "ytd" || preset === "last_12_months" || preset === "all_24_months") {
    return "monthly";
  }
  if (startDate && endDate) {
    const orderedStart = startDate <= endDate ? startDate : endDate;
    const orderedEnd = startDate <= endDate ? endDate : startDate;
    const spanDays = diffDaysInclusive(orderedStart, orderedEnd);
    if (spanDays <= 45) return "daily";
    if (spanDays <= 120) return "weekly";
    return "monthly";
  }
  return "daily";
}

/**
 * Validates URL query parameters against deterministic period/granularity/compare schemas
 * so malformed portfolio links normalize cleanly without triggering route failures.
 */
export function parseOverviewSearchParams(
  raw: RawSearchParams,
  bounds?: DatasetDateBounds
): ParsedOverviewParams {
  const notices: string[] = [];

  const rawPreset = takeFirstParam(raw.preset);
  let preset: PeriodPreset = "latest_month";
  if (rawPreset !== undefined) {
    const parsedPreset = PeriodPresetSchema.safeParse(rawPreset);
    if (parsedPreset.success) {
      preset = parsedPreset.data;
    } else {
      notices.push(
        `Unrecognized period preset "${rawPreset}" defaulted to Latest Complete Month.`
      );
    }
  }

  let startDate: string | undefined;
  let endDate: string | undefined;
  if (preset === "custom") {
    const parsedStart = tryValidIsoDate(takeFirstParam(raw.start));
    const parsedEnd = tryValidIsoDate(takeFirstParam(raw.end));
    if (!parsedStart || !parsedEnd) {
      preset = "latest_month";
      notices.push(
        "Custom range requires valid start and end dates; defaulted to Latest Complete Month."
      );
    } else {
      if (parsedStart > parsedEnd) {
        startDate = parsedEnd;
        endDate = parsedStart;
        notices.push("Custom range dates were swapped into chronological order.");
      } else {
        startDate = parsedStart;
        endDate = parsedEnd;
      }
      if (bounds) {
        const outOfBounds = startDate < bounds.earliestDate || endDate > bounds.asOfDate;
        const clampedStart =
          startDate < bounds.earliestDate
            ? bounds.earliestDate
            : startDate > bounds.asOfDate
              ? bounds.asOfDate
              : startDate;
        const clampedEnd =
          endDate < bounds.earliestDate
            ? bounds.earliestDate
            : endDate > bounds.asOfDate
              ? bounds.asOfDate
              : endDate;
        startDate = clampedStart <= clampedEnd ? clampedStart : clampedEnd;
        endDate = clampedStart <= clampedEnd ? clampedEnd : clampedStart;
        if (outOfBounds) {
          notices.push(
            `Custom dates outside dataset bounds (${bounds.earliestDate} to ${bounds.asOfDate}) were clamped.`
          );
        }
      }
    }
  }

  const rawGranularity = takeFirstParam(raw.granularity);
  let granularity: TimeGranularity;
  let granularitySource: "auto" | "explicit";
  if (rawGranularity !== undefined) {
    const parsedGran = GranularitySchema.safeParse(rawGranularity);
    if (parsedGran.success) {
      granularity = parsedGran.data;
      granularitySource = "explicit";
    } else {
      granularity = resolveDefaultGranularityForPreset(preset, startDate, endDate);
      granularitySource = "auto";
      notices.push(
        `Unrecognized granularity "${rawGranularity}" adjusted to ${granularity}.`
      );
    }
  } else {
    granularity = resolveDefaultGranularityForPreset(preset, startDate, endDate);
    granularitySource = "auto";
  }

  const rawCompare = takeFirstParam(raw.compare);
  let compareMode: CompareMode = "pop";
  if (rawCompare !== undefined) {
    const parsedCompare = CompareModeSchema.safeParse(rawCompare);
    if (parsedCompare.success) {
      compareMode = parsedCompare.data;
    } else {
      notices.push(
        `Unrecognized comparison mode "${rawCompare}" defaulted to Previous Period.`
      );
    }
  }

  // Validate resulting DTO shape defensively
  z.object({
    preset: PeriodPresetSchema,
    granularity: GranularitySchema,
    compareMode: CompareModeSchema,
  }).parse({ preset, granularity, compareMode });

  return {
    preset,
    granularity,
    granularitySource,
    compareMode,
    startDate,
    endDate,
    paramNotices: notices,
  };
}

export function buildModuleHref(params: {
  basePath?: string;
  preset: PeriodPreset;
  granularity?: TimeGranularity;
  compareMode: CompareMode;
  startDate?: string;
  endDate?: string;
  extraParams?: Record<string, string | undefined>;
}): string {
  const basePath = params.basePath ?? "/dashboard";
  const search = new URLSearchParams();
  if (params.preset !== "latest_month") {
    search.set("preset", params.preset);
  }
  if (params.preset === "custom" && params.startDate && params.endDate) {
    search.set("start", params.startDate);
    search.set("end", params.endDate);
  }
  if (params.granularity) {
    search.set("granularity", params.granularity);
  }
  if (params.compareMode !== "pop") {
    search.set("compare", params.compareMode);
  }
  if (params.extraParams) {
    for (const [key, value] of Object.entries(params.extraParams)) {
      if (value !== undefined && value.length > 0) {
        search.set(key, value);
      }
    }
  }
  const qs = search.toString();
  return qs.length > 0 ? `${basePath}?${qs}` : basePath;
}

export function buildDashboardHref(params: {
  preset: PeriodPreset;
  granularity?: TimeGranularity;
  compareMode: CompareMode;
  startDate?: string;
  endDate?: string;
}): string {
  return buildModuleHref({ ...params, basePath: "/dashboard" });
}
