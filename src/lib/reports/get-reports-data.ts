import { hasPublicSupabaseEnv } from "@/lib/config/env";
import {
  buildPnlBreakdownRows,
  type PnlBreakdownDisplayRow,
} from "@/lib/dashboard/get-dashboard-overview-data";
import {
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import { fetchDatasetContext, type DatasetContextInfo } from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import type { MarginPctDelta } from "@/lib/finance/overview";
import { resolveReportingPeriod, type ResolvedReportingPeriod } from "@/lib/finance/period";
import { computeMetricDelta, getProfitAndLossReport, type MetricDelta, type ProfitAndLossReport } from "@/lib/finance/pnl";
import { d, pctOf, round2, ZERO } from "@/lib/finance/precision";

export interface ReportsHeadlineDeltas {
  totalOperatingRevenue: MetricDelta;
  merchandiseGrossProfit: MetricDelta;
  merchandiseGrossMarginPct: MarginPctDelta;
  operatingProfitEbit: MetricDelta;
  operatingMarginPct: MarginPctDelta;
  netProfitAfterTax: MetricDelta;
  netMarginPct: MarginPctDelta;
}

export interface OpexCompositionItem {
  key: string;
  label: string;
  amount: string;
  shareOfOpexPct: string;
  shareOfOperatingRevenuePct: string;
}

export interface RevenueCompositionSlice {
  key: string;
  label: string;
  amount: string;
  shareOfOperatingRevenuePct: string;
}

export interface RevenueCompositionBreakdown {
  totalOperatingRevenue: string;
  grossMerchandiseSales: string;
  discounts: string;
  merchandiseReturnsAndRefunds: string;
  netMerchandiseSales: string;
  deliveryFeeIncome: string;
  discountRateOfGrossPct: string;
  refundRateOfGrossPct: string;
  netRealizationOfGrossPct: string;
  slices: RevenueCompositionSlice[];
}

export interface PeriodComparisonSeriesPoint {
  lineKey: string;
  label: string;
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
  inverseDirection: boolean;
}

export interface ReportsReadyData {
  status: "ready";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: ProfitAndLossReport;
  headlineDeltas: ReportsHeadlineDeltas;
  pnlBreakdownRows: PnlBreakdownDisplayRow[];
  opexComposition: OpexCompositionItem[];
  revenueComposition: RevenueCompositionBreakdown;
  periodComparisonSeries: PeriodComparisonSeriesPoint[];
}

export interface ReportsEmptyData {
  status: "empty";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  period: ResolvedReportingPeriod;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  reason: string;
}

export interface ReportsUnavailableData {
  status: "unavailable";
  metadata: WorkspaceMetadata;
  reason: string;
}

export type ReportsData = ReportsReadyData | ReportsEmptyData | ReportsUnavailableData;

function buildReportMarginDelta(
  currentPct: string,
  previousPct: string | null
): MarginPctDelta {
  if (previousPct === null) {
    return {
      currentPct,
      previousPct: null,
      deltaPercentagePoints: null,
    };
  }
  return {
    currentPct,
    previousPct,
    deltaPercentagePoints: round2(d(currentPct).minus(d(previousPct))).toFixed(2),
  };
}

export function composeReportsPayload(input: {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: ProfitAndLossReport;
}): ReportsReadyData {
  const { metadata, params, comparisonCapabilities, report } = input;
  const pnlBreakdownRows = buildPnlBreakdownRows(report.variances, report.summary);

  const opex = report.summary.operatingExpenses;
  const totalOpexDec = d(opex.totalOperatingExpenses);
  const totalOpRevDec = d(report.summary.totalOperatingRevenue);

  const opexItems: Array<{ key: string; label: string; amount: string }> = [
    { key: "opex_marketing", label: "Marketing & Advertising", amount: opex.marketingAndAdvertising },
    { key: "opex_fulfillment", label: "Fulfillment & Courier", amount: opex.fulfillmentAndCourier },
    { key: "opex_payroll", label: "Payroll & Operations", amount: opex.payrollAndOperations },
    { key: "opex_gateway", label: "Payment Processing Fees", amount: opex.paymentProcessingFees },
    { key: "opex_rent", label: "Rent & Utilities", amount: opex.rentAndUtilities },
    { key: "opex_software", label: "Software & Platform", amount: opex.softwareAndPlatform },
    { key: "opex_writeoff", label: "Inventory Write-offs", amount: opex.inventoryWriteoffs },
  ];

  const opexComposition: OpexCompositionItem[] = opexItems
    .filter((item) => d(item.amount).gt(ZERO))
    .map((item) => ({
      key: item.key,
      label: item.label,
      amount: item.amount,
      shareOfOpexPct: totalOpexDec.gt(ZERO) ? pctOf(d(item.amount), totalOpexDec) : "0.00",
      shareOfOperatingRevenuePct: totalOpRevDec.gt(ZERO)
        ? pctOf(d(item.amount), totalOpRevDec)
        : "0.00",
    }))
    .sort((a, b) => d(b.amount).cmp(d(a.amount)));

  const grossDec = d(report.summary.grossMerchandiseSales);
  const discountsDec = d(report.summary.discounts);
  const refundsDec = d(report.summary.merchandiseReturnsAndRefunds);
  const netMerchDec = d(report.summary.netMerchandiseSales);
  const deliveryDec = d(report.summary.deliveryFeeIncome);

  const revenueSlices: RevenueCompositionSlice[] = [
    {
      key: "rev_net_merchandise",
      label: "Net Merchandise Sales",
      amount: report.summary.netMerchandiseSales,
      shareOfOperatingRevenuePct: totalOpRevDec.gt(ZERO)
        ? pctOf(netMerchDec, totalOpRevDec)
        : "0.00",
    },
    {
      key: "rev_delivery_income",
      label: "Delivery Fee Income",
      amount: report.summary.deliveryFeeIncome,
      shareOfOperatingRevenuePct: totalOpRevDec.gt(ZERO)
        ? pctOf(deliveryDec, totalOpRevDec)
        : "0.00",
    },
  ].filter((item) => d(item.amount).gt(ZERO));

  const revenueComposition: RevenueCompositionBreakdown = {
    totalOperatingRevenue: report.summary.totalOperatingRevenue,
    grossMerchandiseSales: report.summary.grossMerchandiseSales,
    discounts: report.summary.discounts,
    merchandiseReturnsAndRefunds: report.summary.merchandiseReturnsAndRefunds,
    netMerchandiseSales: report.summary.netMerchandiseSales,
    deliveryFeeIncome: report.summary.deliveryFeeIncome,
    discountRateOfGrossPct: grossDec.gt(ZERO) ? pctOf(discountsDec, grossDec) : "0.00",
    refundRateOfGrossPct: grossDec.gt(ZERO) ? pctOf(refundsDec, grossDec) : "0.00",
    netRealizationOfGrossPct: grossDec.gt(ZERO) ? pctOf(netMerchDec, grossDec) : "0.00",
    slices: revenueSlices,
  };

  const comp = report.comparisonSummary;
  const headlineDeltas: ReportsHeadlineDeltas = {
    totalOperatingRevenue: computeMetricDelta(
      report.summary.totalOperatingRevenue,
      comp ? comp.totalOperatingRevenue : null
    ),
    merchandiseGrossProfit: computeMetricDelta(
      report.summary.merchandiseGrossProfit,
      comp ? comp.merchandiseGrossProfit : null
    ),
    merchandiseGrossMarginPct: buildReportMarginDelta(
      report.summary.merchandiseGrossMarginPct,
      comp ? comp.merchandiseGrossMarginPct : null
    ),
    operatingProfitEbit: computeMetricDelta(
      report.summary.operatingProfitEbit,
      comp ? comp.operatingProfitEbit : null
    ),
    operatingMarginPct: buildReportMarginDelta(
      report.summary.operatingMarginPct,
      comp ? comp.operatingMarginPct : null
    ),
    netProfitAfterTax: computeMetricDelta(
      report.summary.netProfitAfterTax,
      comp ? comp.netProfitAfterTax : null
    ),
    netMarginPct: buildReportMarginDelta(
      report.summary.netMarginPct,
      comp ? comp.netMarginPct : null
    ),
  };

  const periodComparisonSeries: PeriodComparisonSeriesPoint[] = [
    {
      lineKey: "net_merchandise_sales",
      label: "Net Merch. Sales",
      ...computeMetricDelta(
        report.summary.netMerchandiseSales,
        comp ? comp.netMerchandiseSales : null
      ),
      inverseDirection: false,
    },
    {
      lineKey: "merchandise_gross_profit",
      label: "Gross Profit",
      ...computeMetricDelta(
        report.summary.merchandiseGrossProfit,
        comp ? comp.merchandiseGrossProfit : null
      ),
      inverseDirection: false,
    },
    {
      lineKey: "total_operating_expenses",
      label: "Operating Exp.",
      ...computeMetricDelta(
        report.summary.operatingExpenses.totalOperatingExpenses,
        comp ? comp.operatingExpenses.totalOperatingExpenses : null
      ),
      inverseDirection: true,
    },
    {
      lineKey: "operating_profit_ebit",
      label: "EBIT",
      ...computeMetricDelta(
        report.summary.operatingProfitEbit,
        comp ? comp.operatingProfitEbit : null
      ),
      inverseDirection: false,
    },
    {
      lineKey: "net_profit_after_tax",
      label: "NPAT (Illus.)",
      ...computeMetricDelta(
        report.summary.netProfitAfterTax,
        comp ? comp.netProfitAfterTax : null
      ),
      inverseDirection: false,
    },
  ];

  return {
    status: "ready",
    metadata,
    params,
    comparisonCapabilities,
    report,
    headlineDeltas,
    pnlBreakdownRows,
    opexComposition,
    revenueComposition,
    periodComparisonSeries,
  };
}

function toWorkspaceMetadata(context: DatasetContextInfo): WorkspaceMetadata {
  return {
    connected: true,
    businessName: context.businessName,
    currencyCode: context.currencyCode,
    timezone: context.timezone,
    earliestDate: context.earliestDate,
    asOfDate: context.asOfDate,
    seedVersion: context.seedVersion,
  };
}

export async function getFinancialReportsData(
  rawSearchParams: RawSearchParams = {}
): Promise<ReportsData> {
  if (!hasPublicSupabaseEnv()) {
    return {
      status: "unavailable",
      metadata: {
        connected: false,
        businessName: "MONARCH MENSWEAR",
        currencyCode: "NGN",
        timezone: "Africa/Lagos",
        earliestDate: null,
        asOfDate: null,
        seedVersion: null,
      },
      reason:
        "Supabase read-only public environment variables are not configured in this runtime.",
    };
  }

  let metadata: WorkspaceMetadata = {
    connected: false,
    businessName: "MONARCH MENSWEAR",
    currencyCode: "NGN",
    timezone: "Africa/Lagos",
    earliestDate: null,
    asOfDate: null,
    seedVersion: null,
  };

  try {
    const context = await fetchDatasetContext();
    metadata = toWorkspaceMetadata(context);

    const bounds = {
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    };
    const params = parseOverviewSearchParams(rawSearchParams, bounds);
    const yoyCheck = resolveReportingPeriod({
      preset: params.preset,
      startDate: params.startDate,
      endDate: params.endDate,
      granularity: params.granularity,
      compareMode: "yoy",
      bounds,
    }).comparison;
    const comparisonCapabilities = {
      yoyAvailable: yoyCheck.available,
      yoyUnavailableReason: yoyCheck.unavailableReason,
    };

    const report = await getProfitAndLossReport({
      preset: params.preset,
      startDate: params.startDate,
      endDate: params.endDate,
      granularity: params.granularity,
      compareMode: params.compareMode,
      context,
    });

    if (
      report.summary.orderCount === 0 &&
      d(report.summary.grossMerchandiseSales).isZero() &&
      d(report.summary.operatingExpenses.totalOperatingExpenses).isZero()
    ) {
      return {
        status: "empty",
        metadata,
        params,
        period: report.period,
        comparisonCapabilities,
        reason: `No ledger entries were recorded between ${report.period.startDate} and ${report.period.endDate}.`,
      };
    }

    return composeReportsPayload({
      metadata,
      params,
      comparisonCapabilities,
      report,
    });
  } catch (error) {
    console.error("Failed to retrieve MONARCH Financial Reports:", error);
    return {
      status: "unavailable",
      metadata,
      reason:
        "Unable to retrieve the MONARCH financial reporting ledger right now. No accounting or tax records were modified. Please retry shortly.",
    };
  }
}
