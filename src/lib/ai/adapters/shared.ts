import type { DatasetContextInfo } from "@/lib/db/queries/reporting";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";

export interface SerializedPeriodSummary {
  preset: string;
  granularity: string;
  startDate: string;
  endDate: string;
  dayCount: number;
  isIncompletePeriod: boolean;
  incompleteReason: string | null;
  wasClamped: boolean;
  comparison: {
    mode: string;
    available: boolean;
    label: string;
    startDate: string | null;
    endDate: string | null;
    isEquivalentElapsedSpan: boolean;
    unavailableReason: string | null;
  };
}

export function serializePeriodSummary(
  period: ResolvedReportingPeriod
): SerializedPeriodSummary {
  return {
    preset: period.preset,
    granularity: period.granularity,
    startDate: period.startDate,
    endDate: period.endDate,
    dayCount: period.dayCount,
    isIncompletePeriod: period.isIncompletePeriod,
    incompleteReason: period.incompleteReason,
    wasClamped: period.wasClamped,
    comparison: { ...period.comparison },
  };
}

export interface AdapterExecutionContext {
  datasetContext: DatasetContextInfo;
  clampNotices?: readonly string[];
}
