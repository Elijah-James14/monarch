import type { AnalystTopicKey } from "@/lib/analyst/analyst-contract";
import { buildModuleHref } from "@/lib/dashboard/overview-params";
import type { ResolvedRiskSignalItem } from "@/lib/dashboard/get-dashboard-overview-data";
import type { BusinessOverviewReport } from "@/lib/finance/overview";
import type {
  CompareMode,
  PeriodPreset,
  ResolvedReportingPeriod,
  TimeGranularity,
} from "@/lib/finance/period";
import { formatNGN } from "@/lib/finance/precision";
import type { RiskSignalCategory } from "@/lib/finance/risk-signals";

export type DashboardKpiExplainKey =
  | "net_merchandise_sales"
  | "merchandise_gross_profit"
  | "operating_profit_ebit"
  | "net_profit_after_tax"
  | "total_orders"
  | "net_aov"
  | "inventory_asset_valuation";

export interface ExplainRequestDescriptor {
  cacheKey: string;
  metricKey: string;
  topic: AnalystTopicKey;
  entityLabel: string;
  title: string;
  valueSummary: string;
  baselineSummary: string | null;
  promptMessage: string;
  period: {
    preset: PeriodPreset;
    startDate?: string;
    endDate?: string;
    granularity?: TimeGranularity;
    compareMode: CompareMode;
  };
  windowLabel: string;
  comparisonLabel: string;
}

const RISK_CATEGORY_TOPIC_MAP: Record<RiskSignalCategory, AnalystTopicKey> = {
  margin_compression: "margin_decline",
  inventory_stockout: "stockout_risk",
  deadstock_capital: "stockout_risk",
  high_return_sku: "products_gross_profit",
  damaged_return_leakage: "products_gross_profit",
  unprofitable_marketing: "marketing_campaigns",
  delivery_subsidy: "sales_geography",
};

function sanitizeKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "metric";
}

function clampLabel(raw: string, maxLen: number): string {
  const clean = raw.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function buildPeriodArgs(period: ResolvedReportingPeriod): ExplainRequestDescriptor["period"] {
  return {
    preset: period.preset,
    startDate: period.preset === "custom" ? period.startDate : undefined,
    endDate: period.preset === "custom" ? period.endDate : undefined,
    granularity: period.granularity,
    compareMode: period.comparison.mode,
  };
}

export function buildAnalystContinueHref(
  descriptor: ExplainRequestDescriptor,
  granularitySource: "auto" | "explicit" = "auto"
): string {
  return buildModuleHref({
    basePath: "/analyst",
    preset: descriptor.period.preset,
    startDate: descriptor.period.startDate,
    endDate: descriptor.period.endDate,
    granularity:
      granularitySource === "explicit" ? descriptor.period.granularity : undefined,
    compareMode: descriptor.period.compareMode,
    extraParams: {
      prompt: descriptor.promptMessage.slice(0, 1200),
    },
  });
}

export function buildKpiExplainDescriptor(
  key: DashboardKpiExplainKey,
  kpis: BusinessOverviewReport["kpis"],
  period: ResolvedReportingPeriod
): ExplainRequestDescriptor {
  const windowLabel = `${period.startDate} to ${period.endDate}`;
  const comparisonLabel = period.comparison.available
    ? period.comparison.label
    : period.comparison.unavailableReason ?? "Single-period view";
  const periodArgs = buildPeriodArgs(period);

  const compText =
    period.comparison.available && period.comparison.startDate && period.comparison.endDate
      ? ` vs baseline (${period.comparison.startDate} to ${period.comparison.endDate})`
      : "";

  const makeMoneyBaseline = (
    item: { previous: string | null; deltaPct: string | null },
    prefix = "Prior"
  ): string | null => {
    if (!period.comparison.available || item.previous === null) return null;
    const pct = item.deltaPct !== null ? ` (${Number(item.deltaPct) > 0 ? "+" : ""}${item.deltaPct}%)` : "";
    return `${prefix}: ${formatNGN(item.previous)}${pct}`;
  };

  let topic: AnalystTopicKey = "profitability";
  let title = "";
  let valueSummary = "";
  let baselineSummary: string | null = null;
  let promptQuestion = "";

  switch (key) {
    case "net_merchandise_sales": {
      topic = "profitability";
      title = "Net Merchandise Sales";
      valueSummary = formatNGN(kpis.netMerchandiseSales.current);
      baselineSummary = makeMoneyBaseline(kpis.netMerchandiseSales);
      promptQuestion = `Explain Net Merchandise Sales (${valueSummary}) for ${windowLabel}${compText}, including gross sales, discounts, and refund-date return impacts.`;
      break;
    }
    case "merchandise_gross_profit": {
      topic = "margin_decline";
      title = "Merchandise Gross Profit";
      valueSummary = `${formatNGN(kpis.merchandiseGrossProfit.current)} (${kpis.merchandiseGrossMarginPct.currentPct}% margin)`;
      baselineSummary = makeMoneyBaseline(kpis.merchandiseGrossProfit);
      promptQuestion = `Explain Merchandise Gross Profit (${formatNGN(kpis.merchandiseGrossProfit.current)}, ${kpis.merchandiseGrossMarginPct.currentPct}% gross margin) for ${windowLabel}${compText} across category mix, historical MWAC COGS, and returns.`;
      break;
    }
    case "operating_profit_ebit": {
      topic = "margin_decline";
      title = "Operating Profit (EBIT)";
      valueSummary = `${formatNGN(kpis.operatingProfitEbit.current)} (${kpis.operatingMarginPct.currentPct}% margin)`;
      baselineSummary = makeMoneyBaseline(kpis.operatingProfitEbit);
      promptQuestion = `Explain Operating Profit (EBIT) of ${formatNGN(kpis.operatingProfitEbit.current)} (${kpis.operatingMarginPct.currentPct}% operating margin) for ${windowLabel}${compText}, detailing Delivery Fee Income and Operating Expenses.`;
      break;
    }
    case "net_profit_after_tax": {
      topic = "profitability";
      title = "Net Profit After Tax (Illustrative)";
      valueSummary = `${formatNGN(kpis.netProfitAfterTax.current)} (${kpis.netMarginPct.currentPct}% margin)`;
      baselineSummary = makeMoneyBaseline(kpis.netProfitAfterTax);
      promptQuestion = `Explain Illustrative Net Profit After Tax (${formatNGN(kpis.netProfitAfterTax.current)}, ${kpis.netMarginPct.currentPct}% net margin) for ${windowLabel}${compText}, including non-operating items and effective-dated tax provisions.`;
      break;
    }
    case "total_orders": {
      topic = "sales_geography";
      title = "Total Paid Orders";
      valueSummary = `${kpis.totalOrders.current.toLocaleString("en-NG")} orders`;
      baselineSummary =
        period.comparison.available && kpis.totalOrders.previous !== null
          ? `Prior: ${kpis.totalOrders.previous.toLocaleString("en-NG")} orders${
              kpis.totalOrders.deltaPct !== null
                ? ` (${Number(kpis.totalOrders.deltaPct) > 0 ? "+" : ""}${kpis.totalOrders.deltaPct}%)`
                : ""
            }`
          : null;
      promptQuestion = `Explain Total Paid Orders (${kpis.totalOrders.current.toLocaleString("en-NG")} orders) for ${windowLabel}${compText}, covering new vs returning buyers, top Nigerian states, and shipping mix.`;
      break;
    }
    case "net_aov": {
      topic = "sales_geography";
      title = "Average Order Value (Net AOV)";
      valueSummary = formatNGN(kpis.netAov.current);
      baselineSummary = makeMoneyBaseline(kpis.netAov);
      promptQuestion = `Explain Net Average Order Value (${valueSummary}) for ${windowLabel}${compText}, including discounting, refund drag, and customer order composition.`;
      break;
    }
    case "inventory_asset_valuation": {
      topic = "stockout_risk";
      title = "Inventory Asset Valuation";
      valueSummary = `${formatNGN(kpis.inventoryAssetValuation.current)} (as of ${period.endDate})`;
      baselineSummary = makeMoneyBaseline(
        kpis.inventoryAssetValuation,
        `Prior close (${period.comparison.endDate ?? "baseline"})`
      );
      promptQuestion = `Explain point-in-time Inventory Asset Valuation (${formatNGN(kpis.inventoryAssetValuation.current)} as of ${period.endDate}) under Moving Weighted Average Cost, highlighting category concentration and slow-moving capital.`;
      break;
    }
  }

  const metricKey = sanitizeKey(key);
  return {
    cacheKey: `${metricKey}:${period.preset}:${period.startDate}:${period.endDate}:${period.comparison.mode}`,
    metricKey,
    topic,
    entityLabel: clampLabel(`${title} (${valueSummary})`, 120),
    title,
    valueSummary,
    baselineSummary,
    promptMessage: clampLabel(promptQuestion, 1200),
    period: periodArgs,
    windowLabel,
    comparisonLabel,
  };
}

export function buildRiskSignalExplainDescriptor(
  signal: ResolvedRiskSignalItem,
  period: ResolvedReportingPeriod
): ExplainRequestDescriptor {
  const windowLabel = `${period.startDate} to ${period.endDate}`;
  const comparisonLabel = period.comparison.available
    ? period.comparison.label
    : period.comparison.unavailableReason ?? "Single-period view";
  const metricKey = sanitizeKey(`risk_${signal.id}`);
  const topic = RISK_CATEGORY_TOPIC_MAP[signal.category] ?? "business_risks";
  const promptQuestion = `Explain the ${signal.severity.toUpperCase()} "${signal.title}" alert (${signal.categoryLabel}) for ${signal.affectedEntityLabel} during ${windowLabel}. Observed: ${signal.metricValue}; Rule: ${signal.thresholdOrBaseline}. Summarize root drivers in the ledger and concrete verification steps.`;

  return {
    cacheKey: `${metricKey}:${period.preset}:${period.startDate}:${period.endDate}:${period.comparison.mode}`,
    metricKey,
    topic,
    entityLabel: clampLabel(`${signal.title} — ${signal.affectedEntityLabel}`, 120),
    title: signal.title,
    valueSummary: signal.metricValue,
    baselineSummary: `Rule: ${signal.thresholdOrBaseline}`,
    promptMessage: clampLabel(promptQuestion, 1200),
    period: buildPeriodArgs(period),
    windowLabel,
    comparisonLabel,
  };
}
