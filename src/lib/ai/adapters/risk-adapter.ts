import {
  getRiskSignalsReport,
  normalizeRecommendedRoute,
} from "@/lib/finance/risk-signals";
import {
  serializePeriodSummary,
  type AdapterExecutionContext,
} from "@/lib/ai/adapters/shared";
import type { ValidatedToolArgsMap } from "@/lib/ai/tool-schemas";

export async function executeGetRiskSignals(
  args: ValidatedToolArgsMap["get_risk_signals"],
  execContext: AdapterExecutionContext
) {
  const report = await getRiskSignalsReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    compareMode: args.compare_mode,
    context: execContext.datasetContext,
  });

  const filtered =
    args.severity === "all"
      ? report.signals
      : report.signals.filter((sig) => sig.severity === args.severity);

  return {
    period: serializePeriodSummary(report.period),
    countsBySeverity: report.countsBySeverity,
    signals: filtered.slice(0, 20).map((sig) => ({
      id: sig.id,
      severity: sig.severity,
      category: sig.category,
      title: sig.title,
      summary: sig.summary,
      affectedEntityLabel: sig.affectedEntityLabel,
      metricValue: sig.metricValue,
      thresholdOrBaseline: sig.thresholdOrBaseline,
      routeHref: normalizeRecommendedRoute(sig.recommendedRoute),
    })),
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}
