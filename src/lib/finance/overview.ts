import {
  fetchDatasetContext,
  fetchInventoryValuationAsOf,
  type DatasetContextInfo,
} from "../db/queries/reporting";
import {
  getProductInventoryReport,
  type CategoryRollupItem,
  type ProductInventoryReport,
} from "./inventory";
import { getMarketingAnalyticsReport } from "./marketing";
import {
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
  type TimeGranularity,
} from "./period";
import {
  computeMetricDelta,
  getProfitAndLossReport,
  type MetricDelta,
  type ProfitAndLossReport,
} from "./pnl";
import { d, round2, toMoneyString, ZERO } from "./precision";
import { evaluateDeterministicRiskSignals, type RiskSignal } from "./risk-signals";

export interface MarginPctDelta {
  currentPct: string;
  previousPct: string | null;
  deltaPercentagePoints: string | null;
}

export interface OverviewTrendPoint {
  key: string;
  label: string;
  isPartial: boolean;
  netMerchandiseSales: string;
  merchandiseGrossProfit: string;
  operatingProfitEbit: string;
  netProfitAfterTax: string;
}

export interface MarginBridgeStep {
  key: string;
  label: string;
  amount: string;
  type: "positive" | "deduction" | "subtotal";
}

export interface BusinessOverviewReport {
  datasetContext: ProfitAndLossReport["datasetContext"];
  period: ResolvedReportingPeriod;
  kpis: {
    netMerchandiseSales: MetricDelta;
    merchandiseGrossProfit: MetricDelta;
    merchandiseGrossMarginPct: MarginPctDelta;
    operatingProfitEbit: MetricDelta;
    operatingMarginPct: MarginPctDelta;
    netProfitAfterTax: MetricDelta;
    netMarginPct: MarginPctDelta;
    totalOrders: {
      current: number;
      previous: number | null;
      delta: number | null;
      deltaPct: string | null;
    };
    netAov: MetricDelta;
    inventoryAssetValuation: MetricDelta;
  };
  profitabilityTrend: OverviewTrendPoint[];
  marginBridgeWaterfall: MarginBridgeStep[];
  categoryMix: CategoryRollupItem[];
  riskSignals: RiskSignal[];
  disclosures: ProfitAndLossReport["disclosures"];
}

async function fetchTotalInventoryValueAsOf(asOfDate: string): Promise<string> {
  const rows = await fetchInventoryValuationAsOf(asOfDate);
  const total = rows.reduce((s, r) => s.plus(d(r.inventory_value)), ZERO);
  return toMoneyString(total);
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

export function buildBusinessOverviewFromReports(params: {
  pnlReport: ProfitAndLossReport;
  inventoryReport: ProductInventoryReport;
  riskSignals: RiskSignal[];
  previousInventoryValuation: string | null;
}): BusinessOverviewReport {
  const { pnlReport, inventoryReport, riskSignals, previousInventoryValuation } = params;
  const cur = pnlReport.summary;
  const prev = pnlReport.comparisonSummary;

  const curNetAov =
    cur.orderCount > 0 ? toMoneyString(d(cur.netMerchandiseSales).div(cur.orderCount)) : "0.00";
  const prevNetAov =
    prev && prev.orderCount > 0
      ? toMoneyString(d(prev.netMerchandiseSales).div(prev.orderCount))
      : prev
        ? "0.00"
        : null;

  const orderDelta = prev !== null ? cur.orderCount - prev.orderCount : null;
  const orderDeltaPct =
    prev !== null && prev.orderCount > 0
      ? round2(d(orderDelta!).mul(100).div(prev.orderCount)).toFixed(2)
      : null;

  const profitabilityTrend: OverviewTrendPoint[] = pnlReport.columns.map((col) => ({
    key: col.key,
    label: col.label,
    isPartial: col.isPartial,
    netMerchandiseSales: col.netMerchandiseSales,
    merchandiseGrossProfit: col.merchandiseGrossProfit,
    operatingProfitEbit: col.operatingProfitEbit,
    netProfitAfterTax: col.netProfitAfterTax,
  }));

  const marginBridgeWaterfall: MarginBridgeStep[] = [
    {
      key: "gross_merchandise_sales",
      label: "Gross Merchandise Sales",
      amount: cur.grossMerchandiseSales,
      type: "positive",
    },
    { key: "discounts", label: "Discounts", amount: toMoneyString(d(cur.discounts).negated()), type: "deduction" },
    {
      key: "merchandise_returns",
      label: "Returns & Refunds",
      amount: toMoneyString(d(cur.merchandiseReturnsAndRefunds).negated()),
      type: "deduction",
    },
    {
      key: "net_merchandise_sales",
      label: "Net Merchandise Sales",
      amount: cur.netMerchandiseSales,
      type: "subtotal",
    },
    { key: "cogs", label: "COGS", amount: toMoneyString(d(cur.cogs).negated()), type: "deduction" },
    {
      key: "merchandise_gross_profit",
      label: "Merchandise Gross Profit",
      amount: cur.merchandiseGrossProfit,
      type: "subtotal",
    },
    {
      key: "delivery_fee_income",
      label: "Delivery Fee Income",
      amount: cur.deliveryFeeIncome,
      type: "positive",
    },
    {
      key: "operating_expenses",
      label: "Operating Expenses",
      amount: toMoneyString(d(cur.operatingExpenses.totalOperatingExpenses).negated()),
      type: "deduction",
    },
    {
      key: "operating_profit_ebit",
      label: "Operating Profit (EBIT)",
      amount: cur.operatingProfitEbit,
      type: "subtotal",
    },
    {
      key: "other_non_operating_income",
      label: "Other Non-operating Income",
      amount: cur.otherNonOperatingIncome,
      type: "positive",
    },
    {
      key: "finance_costs",
      label: "Finance Costs",
      amount: toMoneyString(d(cur.financeCosts).negated()),
      type: "deduction",
    },
    {
      key: "illustrative_tax_provisions",
      label: "Illustrative Tax Provisions",
      amount: toMoneyString(d(cur.illustrativeTaxProvisions).negated()),
      type: "deduction",
    },
    {
      key: "net_profit_after_tax",
      label: "Net Profit After Tax",
      amount: cur.netProfitAfterTax,
      type: "subtotal",
    },
  ];

  return {
    datasetContext: pnlReport.datasetContext,
    period: pnlReport.period,
    kpis: {
      netMerchandiseSales: computeMetricDelta(
        cur.netMerchandiseSales,
        prev?.netMerchandiseSales ?? null
      ),
      merchandiseGrossProfit: computeMetricDelta(
        cur.merchandiseGrossProfit,
        prev?.merchandiseGrossProfit ?? null
      ),
      merchandiseGrossMarginPct: buildMarginDelta(
        cur.merchandiseGrossMarginPct,
        prev?.merchandiseGrossMarginPct ?? null
      ),
      operatingProfitEbit: computeMetricDelta(
        cur.operatingProfitEbit,
        prev?.operatingProfitEbit ?? null
      ),
      operatingMarginPct: buildMarginDelta(
        cur.operatingMarginPct,
        prev?.operatingMarginPct ?? null
      ),
      netProfitAfterTax: computeMetricDelta(cur.netProfitAfterTax, prev?.netProfitAfterTax ?? null),
      netMarginPct: buildMarginDelta(cur.netMarginPct, prev?.netMarginPct ?? null),
      totalOrders: {
        current: cur.orderCount,
        previous: prev?.orderCount ?? null,
        delta: orderDelta,
        deltaPct: orderDeltaPct,
      },
      netAov: computeMetricDelta(curNetAov, prevNetAov),
      inventoryAssetValuation: computeMetricDelta(
        inventoryReport.totals.totalInventoryValuation,
        previousInventoryValuation
      ),
    },
    profitabilityTrend,
    marginBridgeWaterfall,
    categoryMix: inventoryReport.categories,
    riskSignals,
    disclosures: pnlReport.disclosures,
  };
}

export async function getBusinessOverviewReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  granularity?: TimeGranularity;
  compareMode?: CompareMode;
  context?: DatasetContextInfo;
}): Promise<BusinessOverviewReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const [pnlReport, inventoryReport, marketingReport] = await Promise.all([
    getProfitAndLossReport({
      preset: params?.preset,
      startDate: params?.startDate,
      endDate: params?.endDate,
      granularity: params?.granularity,
      compareMode: params?.compareMode,
      context,
    }),
    getProductInventoryReport({
      preset: params?.preset,
      startDate: params?.startDate,
      endDate: params?.endDate,
      context,
    }),
    getMarketingAnalyticsReport({
      preset: params?.preset,
      startDate: params?.startDate,
      endDate: params?.endDate,
      context,
    }),
  ]);

  const previousInventoryValuation =
    pnlReport.period.comparison.available && pnlReport.period.comparison.endDate
      ? await fetchTotalInventoryValueAsOf(pnlReport.period.comparison.endDate)
      : null;

  const riskSignals = evaluateDeterministicRiskSignals({
    pnlReport,
    inventoryReport,
    marketingReport,
  });

  return buildBusinessOverviewFromReports({
    pnlReport,
    inventoryReport,
    riskSignals,
    previousInventoryValuation,
  });
}
