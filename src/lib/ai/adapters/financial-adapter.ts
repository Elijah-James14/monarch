import { getBusinessOverviewReport, type MarginPctDelta } from "@/lib/finance/overview";
import { resolveReportingPeriod } from "@/lib/finance/period";
import {
  buildPnlLineVariances,
  computeMetricDelta,
  getProfitAndLossReport,
  type PnlStatementBlock,
} from "@/lib/finance/pnl";
import { d, round2 } from "@/lib/finance/precision";
import {
  AI_MAX_SERIES_BUCKETS,
  type ValidatedToolArgsMap,
} from "@/lib/ai/tool-schemas";
import {
  serializePeriodSummary,
  type AdapterExecutionContext,
} from "@/lib/ai/adapters/shared";

function summarizePnlStatementBlock(block: PnlStatementBlock) {
  return {
    startDate: block.startDate,
    endDate: block.endDate,
    orderCount: block.orderCount,
    refundCount: block.refundCount,
    grossMerchandiseSales: block.grossMerchandiseSales,
    discounts: block.discounts,
    merchandiseReturnsAndRefunds: block.merchandiseReturnsAndRefunds,
    netMerchandiseSales: block.netMerchandiseSales,
    cogs: block.cogs,
    merchandiseGrossProfit: block.merchandiseGrossProfit,
    merchandiseGrossMarginPct: block.merchandiseGrossMarginPct,
    deliveryFeeIncome: block.deliveryFeeIncome,
    totalOperatingRevenue: block.totalOperatingRevenue,
    operatingExpenses: { ...block.operatingExpenses },
    operatingProfitEbit: block.operatingProfitEbit,
    operatingMarginPct: block.operatingMarginPct,
    otherNonOperatingIncome: block.otherNonOperatingIncome,
    financeCosts: block.financeCosts,
    profitBeforeTax: block.profitBeforeTax,
    illustrativeCorporateIncomeTax: block.illustrativeCorporateIncomeTax,
    illustrativeTertiaryEducationTax: block.illustrativeTertiaryEducationTax,
    illustrativeDevelopmentLevy: block.illustrativeDevelopmentLevy,
    illustrativeTaxProvisions: block.illustrativeTaxProvisions,
    netProfitAfterTax: block.netProfitAfterTax,
    netMarginPct: block.netMarginPct,
    taxBreakdownByRegime: block.taxBreakdownByRegime.map((t) => ({
      regimeCode: t.regimeCode,
      turnoverTier: t.turnoverTier,
      sliceStart: t.sliceStart,
      sliceEnd: t.sliceEnd,
      slicePbt: t.slicePbt,
      sliceAnnualizedOperatingTurnover: t.sliceAnnualizedOperatingTurnover,
      illustrativeCorporateIncomeTax: t.illustrativeCorporateIncomeTax,
      illustrativeTertiaryEducationTax: t.illustrativeTertiaryEducationTax,
      illustrativeDevelopmentLevy: t.illustrativeDevelopmentLevy,
      illustrativeTotalTaxProvision: t.illustrativeTotalTaxProvision,
    })),
    vatReconciliationMemo: {
      outputVatCollected: block.vatReconciliationMemo.outputVatCollected,
      outputVatReversed: block.vatReconciliationMemo.outputVatReversed,
      recoverableInputVatInventory: block.vatReconciliationMemo.recoverableInputVatInventory,
      recoverableInputVatExpensesAndMarketing:
        block.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing,
      totalRecoverableInputVat: block.vatReconciliationMemo.totalRecoverableInputVat,
      illustrativeNetVatPosition: block.vatReconciliationMemo.illustrativeNetVatPosition,
      nonRecoverableVatIncludedInCosts:
        block.vatReconciliationMemo.nonRecoverableVatIncludedInCosts,
    },
  };
}

function buildMarginDelta(currentPct: string, previousPct: string | null): MarginPctDelta {
  if (previousPct === null) {
    return { currentPct, previousPct: null, deltaPercentagePoints: null };
  }
  return {
    currentPct,
    previousPct,
    deltaPercentagePoints: round2(d(currentPct).minus(d(previousPct))).toFixed(2),
  };
}

export async function executeGetBusinessOverview(
  args: ValidatedToolArgsMap["get_business_overview"],
  execContext: AdapterExecutionContext
) {
  const report = await getBusinessOverviewReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    granularity: args.granularity,
    compareMode: args.compare_mode,
    context: execContext.datasetContext,
  });

  return {
    period: serializePeriodSummary(report.period),
    kpis: report.kpis,
    marginBridgeWaterfall: report.marginBridgeWaterfall,
    categoryMix: report.categoryMix.map((c) => ({
      categorySlug: c.categorySlug,
      categoryName: c.categoryName,
      unitsSold: c.unitsSold,
      netMerchandiseSales: c.netMerchandiseSales,
      merchandiseGrossProfit: c.merchandiseGrossProfit,
      merchandiseGrossMarginPct: c.merchandiseGrossMarginPct,
      inventoryValuation: c.inventoryValuation,
    })),
    riskSummaryCount: {
      total: report.riskSignals.length,
      high: report.riskSignals.filter((r) => r.severity === "high").length,
      medium: report.riskSignals.filter((r) => r.severity === "medium").length,
      info: report.riskSignals.filter((r) => r.severity === "info").length,
    },
    disclosures: {
      taxMethodology: report.disclosures.taxMethodology,
      vatMethodology: report.disclosures.vatMethodology,
    },
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}

export async function executeGetProfitAndLoss(
  args: ValidatedToolArgsMap["get_profit_and_loss"],
  execContext: AdapterExecutionContext
) {
  const context = execContext.datasetContext;
  const bounds = { earliestDate: context.earliestDate, asOfDate: context.asOfDate };

  let effectiveGranularity = args.granularity;
  let columnsGranularityAdjustedNote: string | null = null;

  if (args.include_period_columns) {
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
      columnsGranularityAdjustedNote = `${args.granularity} granularity produced ${candidatePeriod.buckets.length} columns; automatically aggregated to monthly buckets (${AI_MAX_SERIES_BUCKETS}-column bound).`;
    }
  }

  const report = await getProfitAndLossReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    granularity: effectiveGranularity,
    compareMode: args.compare_mode,
    context,
  });

  const columns = args.include_period_columns
    ? report.columns.slice(0, AI_MAX_SERIES_BUCKETS).map((col) => ({
        key: col.key,
        label: col.label,
        isPartial: col.isPartial,
        netMerchandiseSales: col.netMerchandiseSales,
        operatingProfitEbit: col.operatingProfitEbit,
        netProfitAfterTax: col.netProfitAfterTax,
        totalOperatingExpenses: col.operatingExpenses.totalOperatingExpenses,
        illustrativeTaxProvisions: col.illustrativeTaxProvisions,
        taxLabel: col.taxLabel,
      }))
    : undefined;

  return {
    period: serializePeriodSummary(report.period),
    annualizedOperatingTurnover: report.annualizedOperatingTurnover,
    summary: summarizePnlStatementBlock(report.summary),
    comparisonSummary: report.comparisonSummary
      ? summarizePnlStatementBlock(report.comparisonSummary)
      : null,
    variances: report.variances,
    ...(columns !== undefined ? { columns } : {}),
    ...(columnsGranularityAdjustedNote ? { columnsGranularityAdjustedNote } : {}),
    disclosures: report.disclosures,
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}

export async function executeCompareReportingPeriods(
  args: ValidatedToolArgsMap["compare_reporting_periods"],
  execContext: AdapterExecutionContext
) {
  const context = execContext.datasetContext;

  if (args.mode === "preset_comparison") {
    const report = await getProfitAndLossReport({
      preset: args.preset,
      granularity: "monthly",
      compareMode: args.compare_mode,
      context,
    });

    const cur = report.summary;
    const prev = report.comparisonSummary;
    const curNetAov =
      cur.orderCount > 0 ? round2(d(cur.netMerchandiseSales).div(cur.orderCount)).toFixed(2) : "0.00";
    const prevNetAov =
      prev !== null
        ? prev.orderCount > 0
          ? round2(d(prev.netMerchandiseSales).div(prev.orderCount)).toFixed(2)
          : "0.00"
        : null;

    const orderDelta = prev !== null ? cur.orderCount - prev.orderCount : null;
    const orderDeltaPct =
      prev !== null && prev.orderCount > 0
        ? round2(d(orderDelta!).mul(100).div(prev.orderCount)).toFixed(2)
        : null;

    const baseDays =
      report.period.comparison.startDate && report.period.comparison.endDate
        ? resolveReportingPeriod({
            bounds: { earliestDate: context.earliestDate, asOfDate: context.asOfDate },
            preset: "custom",
            startDate: report.period.comparison.startDate,
            endDate: report.period.comparison.endDate,
            granularity: "monthly",
            compareMode: "none",
          }).dayCount
        : null;

    const topOpexMovers = report.variances
      .filter((v) => v.lineKey.startsWith("opex_") && v.deltaAmount !== null)
      .sort((a, b) => d(b.deltaAmount!).abs().cmp(d(a.deltaAmount!).abs()))
      .slice(0, 5)
      .map((v) => ({
        lineKey: v.lineKey,
        label: v.label,
        deltaAmount: v.deltaAmount!,
        deltaPct: v.deltaPct,
      }));

    return {
      primaryWindow: {
        startDate: report.period.startDate,
        endDate: report.period.endDate,
        dayCount: report.period.dayCount,
        orderCount: cur.orderCount,
        netAov: curNetAov,
      },
      baselineWindow:
        prev && report.period.comparison.startDate && report.period.comparison.endDate && baseDays !== null
          ? {
              startDate: report.period.comparison.startDate,
              endDate: report.period.comparison.endDate,
              dayCount: baseDays,
              orderCount: prev.orderCount,
              netAov: prevNetAov!,
            }
          : null,
      comparisonAvailable: report.period.comparison.available,
      unavailableReason: report.period.comparison.unavailableReason,
      equalDurationNote:
        baseDays !== null && baseDays !== report.period.dayCount
          ? `Calendar comparison covers ${report.period.dayCount} days in primary window vs. ${baseDays} days in baseline window (${report.period.comparison.label}).`
          : null,
      headlineMetrics: {
        orderCount: {
          current: cur.orderCount,
          previous: prev?.orderCount ?? null,
          delta: orderDelta,
          deltaPct: orderDeltaPct,
        },
        netAov: computeMetricDelta(curNetAov, prevNetAov),
        merchandiseGrossMarginPct: buildMarginDelta(
          cur.merchandiseGrossMarginPct,
          prev?.merchandiseGrossMarginPct ?? null
        ),
        operatingMarginPct: buildMarginDelta(
          cur.operatingMarginPct,
          prev?.operatingMarginPct ?? null
        ),
        netMarginPct: buildMarginDelta(cur.netMarginPct, prev?.netMarginPct ?? null),
      },
      lineVariances: report.variances,
      topOpexMovers,
      ...(execContext.clampNotices && execContext.clampNotices.length > 0
        ? { clampNotices: [...execContext.clampNotices] }
        : {}),
    };
  }

  // Arbitrary two-window deterministic comparison
  const [primaryReport, baselineReport] = await Promise.all([
    getProfitAndLossReport({
      preset: "custom",
      startDate: args.primary_start_date,
      endDate: args.primary_end_date,
      granularity: "monthly",
      compareMode: "none",
      context,
    }),
    getProfitAndLossReport({
      preset: "custom",
      startDate: args.baseline_start_date,
      endDate: args.baseline_end_date,
      granularity: "monthly",
      compareMode: "none",
      context,
    }),
  ]);

  const cur = primaryReport.summary;
  const base = baselineReport.summary;
  const lineVariances = buildPnlLineVariances(cur, base);

  const curNetAov =
    cur.orderCount > 0 ? round2(d(cur.netMerchandiseSales).div(cur.orderCount)).toFixed(2) : "0.00";
  const baseNetAov =
    base.orderCount > 0 ? round2(d(base.netMerchandiseSales).div(base.orderCount)).toFixed(2) : "0.00";

  const orderDelta = cur.orderCount - base.orderCount;
  const orderDeltaPct =
    base.orderCount > 0 ? round2(d(orderDelta).mul(100).div(base.orderCount)).toFixed(2) : null;

  const equalDurationNote =
    primaryReport.period.dayCount !== baselineReport.period.dayCount ||
    primaryReport.period.isIncompletePeriod ||
    baselineReport.period.isIncompletePeriod
      ? `Primary window spans ${primaryReport.period.dayCount} days (${primaryReport.period.startDate} to ${primaryReport.period.endDate}) vs. ${baselineReport.period.dayCount} days in baseline (${baselineReport.period.startDate} to ${baselineReport.period.endDate}).`
      : null;

  const topOpexMovers = lineVariances
    .filter((v) => v.lineKey.startsWith("opex_") && v.deltaAmount !== null)
    .sort((a, b) => d(b.deltaAmount!).abs().cmp(d(a.deltaAmount!).abs()))
    .slice(0, 5)
    .map((v) => ({
      lineKey: v.lineKey,
      label: v.label,
      deltaAmount: v.deltaAmount!,
      deltaPct: v.deltaPct,
    }));

  return {
    primaryWindow: {
      startDate: primaryReport.period.startDate,
      endDate: primaryReport.period.endDate,
      dayCount: primaryReport.period.dayCount,
      orderCount: cur.orderCount,
      netAov: curNetAov,
    },
    baselineWindow: {
      startDate: baselineReport.period.startDate,
      endDate: baselineReport.period.endDate,
      dayCount: baselineReport.period.dayCount,
      orderCount: base.orderCount,
      netAov: baseNetAov,
    },
    comparisonAvailable: true,
    unavailableReason: null,
    equalDurationNote,
    headlineMetrics: {
      orderCount: {
        current: cur.orderCount,
        previous: base.orderCount,
        delta: orderDelta,
        deltaPct: orderDeltaPct,
      },
      netAov: computeMetricDelta(curNetAov, baseNetAov),
      merchandiseGrossMarginPct: buildMarginDelta(
        cur.merchandiseGrossMarginPct,
        base.merchandiseGrossMarginPct
      ),
      operatingMarginPct: buildMarginDelta(cur.operatingMarginPct, base.operatingMarginPct),
      netMarginPct: buildMarginDelta(cur.netMarginPct, base.netMarginPct),
    },
    lineVariances,
    topOpexMovers,
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}
