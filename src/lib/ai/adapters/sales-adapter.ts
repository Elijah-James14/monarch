import { resolveReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";
import { getSalesAnalyticsReport } from "@/lib/finance/sales";
import {
  AI_MAX_SERIES_BUCKETS,
  type ValidatedToolArgsMap,
} from "@/lib/ai/tool-schemas";
import {
  serializePeriodSummary,
  type AdapterExecutionContext,
} from "@/lib/ai/adapters/shared";

export async function executeGetSalesAnalytics(
  args: ValidatedToolArgsMap["get_sales_analytics"],
  execContext: AdapterExecutionContext
) {
  const context = execContext.datasetContext;
  const bounds = { earliestDate: context.earliestDate, asOfDate: context.asOfDate };

  let effectiveGranularity = args.granularity;
  let trendGranularityAdjustedNote: string | null = null;

  if (args.include_trend) {
    const candidatePeriod = resolveReportingPeriod({
      bounds,
      preset: args.preset,
      startDate: args.start_date,
      endDate: args.end_date,
      granularity: args.granularity,
      compareMode: args.compare_mode,
    });
    if (candidatePeriod.buckets.length > AI_MAX_SERIES_BUCKETS) {
      effectiveGranularity = "monthly";
      trendGranularityAdjustedNote = `${args.granularity} granularity produced ${candidatePeriod.buckets.length} buckets; auto-summarized to monthly (${AI_MAX_SERIES_BUCKETS}-bucket bound).`;
    }
  }

  const report = await getSalesAnalyticsReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    granularity: effectiveGranularity,
    compareMode: args.compare_mode,
    context,
  });

  const sortedStates = [...report.regionalBreakdown].sort(
    (a, b) =>
      d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
      b.orderCount - a.orderCount ||
      a.shippingState.localeCompare(b.shippingState)
  );

  const trend = args.include_trend
    ? report.trend.slice(0, AI_MAX_SERIES_BUCKETS).map((b) => ({
        key: b.key,
        label: b.label,
        isPartial: b.isPartial,
        orderCount: b.orderCount,
        grossMerchandiseSales: b.grossMerchandiseSales,
        discounts: b.discounts,
        merchandiseReturnsAndRefunds: b.merchandiseReturnsAndRefunds,
        netMerchandiseSales: b.netMerchandiseSales,
        netAov: b.netAov,
        deliveryFeeIncome: b.deliveryFeeIncome,
        fulfillmentAndCourierExpense: b.fulfillmentAndCourierExpense,
      }))
    : undefined;

  return {
    period: serializePeriodSummary(report.period),
    customerSplitBasisNote: report.customerSplitBasisNote,
    summary: report.summary,
    comparisonSummary: report.comparisonSummary,
    kpisWithComparison: report.kpisWithComparison,
    courierZoneComparison: report.courierZoneComparison,
    topStates: sortedStates.slice(0, args.state_limit),
    totalStatesCount: sortedStates.length,
    ...(trend !== undefined ? { trend } : {}),
    ...(trendGranularityAdjustedNote ? { trendGranularityAdjustedNote } : {}),
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}
