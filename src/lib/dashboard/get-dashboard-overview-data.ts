import { hasPublicSupabaseEnv } from "@/lib/config/env";
import {
  fetchDatasetContext,
  fetchInventoryValuationAsOf,
  type DatasetContextInfo,
} from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import {
  getProductInventoryReport,
  type CategoryRollupItem,
  type ProductInventoryReport,
  type VariantIntelligenceItem,
} from "@/lib/finance/inventory";
import {
  getMarketingAnalyticsReport,
  type ChannelPerformanceRow,
  type CampaignPerformanceRow,
  type MarketingAnalyticsReport,
} from "@/lib/finance/marketing";
import {
  buildBusinessOverviewFromReports,
  type BusinessOverviewReport,
} from "@/lib/finance/overview";
import {
  resolveReportingPeriod,
  type ResolvedReportingPeriod,
} from "@/lib/finance/period";
import {
  getProfitAndLossReport,
  type PnlLineVariance,
  type PnlStatementBlock,
  type ProfitAndLossReport,
} from "@/lib/finance/pnl";
import { d, pctOf, toMoneyString } from "@/lib/finance/precision";
import {
  evaluateDeterministicRiskSignals,
  normalizeRecommendedRoute,
  type RiskSeverity,
  type RiskSignal,
  type RiskSignalCategory,
} from "@/lib/finance/risk-signals";
import { findNavigationItemByPath } from "@/lib/navigation";
import {
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "./overview-params";

export type PnlBreakdownRowVariant = "default" | "section" | "indent" | "subtotal" | "total";

export interface PnlBreakdownDisplayRow {
  lineKey: string;
  label: string;
  group: "merchandise" | "opex" | "bottom_line";
  rowVariant: PnlBreakdownRowVariant;
  isSectionHeader?: boolean;
  accountingParens: boolean;
  varianceDirection: "positive-good" | "negative-good";
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
  sharePct: string | null;
  shareBasisLabel: string | null;
  footnote?: string;
}

export interface ResolvedRiskSignalItem extends RiskSignal {
  href: string;
  moduleLabel: string;
  categoryLabel: string;
}

export interface RiskSignalSeverityGroup {
  severity: RiskSeverity;
  label: string;
  description: string;
  signals: ResolvedRiskSignalItem[];
}

export interface DashboardOverviewReadyData {
  status: "ready";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  overview: BusinessOverviewReport;
  pnlSummary: PnlStatementBlock;
  pnlComparisonSummary: PnlStatementBlock | null;
  pnlBreakdownRows: PnlBreakdownDisplayRow[];
  inventoryHighlights: {
    totals: ProductInventoryReport["totals"];
    categories: CategoryRollupItem[];
    topPerformingVariants: VariantIntelligenceItem[];
    outOfStockTop: VariantIntelligenceItem[];
    lowStockTop: VariantIntelligenceItem[];
    slowMovingTop: VariantIntelligenceItem[];
    velocityAssumptionsDisclosure: string;
    returnRateMethodologyDisclosure: string;
  };
  marketingHighlights: {
    cohortCutoffDate: string;
    summary: MarketingAnalyticsReport["summary"];
    kpisWithComparison: MarketingAnalyticsReport["kpisWithComparison"];
    channels: ChannelPerformanceRow[];
    flaggedActiveCampaigns: CampaignPerformanceRow[];
    flaggedEndedCampaigns: CampaignPerformanceRow[];
    activeUnderperformingCount: number;
    endedUnderperformingCount: number;
    attributionConventionNotice: string;
    cohortMethodologyDisclosure: string;
    underperformanceThresholdDisclosure: string;
  };
  riskSignalGroups: RiskSignalSeverityGroup[];
}

export interface DashboardOverviewUnavailableData {
  status: "unavailable";
  metadata: WorkspaceMetadata;
  reason: string;
}

export interface DashboardOverviewEmptyData {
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

export type DashboardOverviewData =
  | DashboardOverviewReadyData
  | DashboardOverviewUnavailableData
  | DashboardOverviewEmptyData;

const RISK_CATEGORY_LABELS: Record<RiskSignalCategory, string> = {
  margin_compression: "Margin Compression",
  inventory_stockout: "Stock Availability",
  deadstock_capital: "Slow-Moving Capital",
  high_return_sku: "SKU Return Drag",
  damaged_return_leakage: "Damaged Return Cost",
  unprofitable_marketing: "Campaign Efficiency",
  delivery_subsidy: "Courier Cost Recovery",
};

const SEVERITY_GROUP_META: ReadonlyArray<{
  severity: RiskSeverity;
  label: string;
  description: string;
}> = [
  {
    severity: "high",
    label: "High Priority",
    description: "Material margin erosion, active out-of-stock top sellers, or cash-burning campaigns.",
  },
  {
    severity: "medium",
    label: "Watchlist & Reorder",
    description: "Low-stock reorder thresholds, moderate margin drift, or elevated category return rates.",
  },
  {
    severity: "info",
    label: "Operational Memos",
    description: "Non-additive cost leakage diagnostics and fulfillment subsidy disclosures.",
  },
];

export function resolveDashboardModuleTarget(
  recommendedRoute: RiskSignal["recommendedRoute"]
): { href: string; moduleLabel: string } {
  const href = normalizeRecommendedRoute(recommendedRoute);
  const nav = findNavigationItemByPath(href);
  return {
    href,
    moduleLabel: nav?.navLabel ?? "Module",
  };
}

interface PnlRowStyleSpec {
  displayLabel?: string;
  group: PnlBreakdownDisplayRow["group"];
  rowVariant: PnlBreakdownRowVariant;
  accountingParens: boolean;
  varianceDirection: "positive-good" | "negative-good";
  shareBase: "net_merch" | "total_op_rev" | "none";
  shareBasisLabel: string | null;
  footnote?: string;
}

const PNL_LINE_SPECS: Record<string, PnlRowStyleSpec> = {
  gross_merchandise_sales: {
    group: "merchandise",
    rowVariant: "default",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "net_merch",
    shareBasisLabel: "% of Net Sales",
  },
  discounts: {
    displayLabel: "Less: Discounts",
    group: "merchandise",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "net_merch",
    shareBasisLabel: "% of Net Sales",
  },
  merchandise_returns_and_refunds: {
    displayLabel: "Less: Merchandise Returns & Refunds",
    group: "merchandise",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "net_merch",
    shareBasisLabel: "% of Net Sales",
    footnote: "Recognized on refund transaction date (WAT)",
  },
  net_merchandise_sales: {
    group: "merchandise",
    rowVariant: "subtotal",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "net_merch",
    shareBasisLabel: "Base (100%)",
  },
  cogs: {
    displayLabel: "Less: Cost of Goods Sold (COGS)",
    group: "merchandise",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "net_merch",
    shareBasisLabel: "% of Net Sales",
  },
  merchandise_gross_profit: {
    group: "merchandise",
    rowVariant: "subtotal",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "net_merch",
    shareBasisLabel: "Merchandise Gross Margin",
  },
  delivery_fee_income: {
    displayLabel: "Add: Delivery Fee Income",
    group: "opex",
    rowVariant: "default",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
    footnote: "Presented above EBIT; excluded from Merchandise Gross Profit (share over Total Op. Revenue)",
  },
  total_operating_revenue: {
    displayLabel: "Memo: Total Operating Revenue (Merch. Net Sales + Delivery)",
    group: "opex",
    rowVariant: "subtotal",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "Op. Revenue Base (100%)",
    footnote: "Net Merchandise Sales + Delivery Fee Income (denominator for OpEx, EBIT, PBT & Net Margin below)",
  },
  opex_marketing: {
    displayLabel: "Marketing & Advertising",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_fulfillment: {
    displayLabel: "Fulfillment & Courier",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_payment: {
    displayLabel: "Payment Processing Fees",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_payroll: {
    displayLabel: "Payroll & Operations",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_rent: {
    displayLabel: "Rent & Utilities",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_software: {
    displayLabel: "Software & Platform",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  opex_writeoff: {
    displayLabel: "Inventory Write-offs",
    group: "opex",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
    footnote: "Excludes damaged returns whose COGS remained recognized",
  },
  total_operating_expenses: {
    displayLabel: "Less: Total Operating Expenses",
    group: "opex",
    rowVariant: "subtotal",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  operating_profit_ebit: {
    group: "bottom_line",
    rowVariant: "subtotal",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "Operating Margin (EBIT)",
  },
  other_non_operating_income: {
    displayLabel: "Add: Other Non-operating Income",
    group: "bottom_line",
    rowVariant: "indent",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  finance_costs: {
    displayLabel: "Less: Finance Costs",
    group: "bottom_line",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  profit_before_tax: {
    group: "bottom_line",
    rowVariant: "subtotal",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
  },
  illustrative_tax_provisions: {
    displayLabel: "Less: Illustrative Tax Provisions (Estimated)",
    group: "bottom_line",
    rowVariant: "indent",
    accountingParens: true,
    varianceDirection: "negative-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "% of Total Op. Revenue",
    footnote: "Simplified effective-dated tax estimate; not statutory filing",
  },
  net_profit_after_tax: {
    group: "bottom_line",
    rowVariant: "total",
    accountingParens: false,
    varianceDirection: "positive-good",
    shareBase: "total_op_rev",
    shareBasisLabel: "Net Margin (Illustrative)",
  },
};

export function buildPnlBreakdownRows(
  variances: readonly PnlLineVariance[],
  summary: PnlStatementBlock
): PnlBreakdownDisplayRow[] {
  const netSales = d(summary.netMerchandiseSales);
  const totalOpRev = d(summary.totalOperatingRevenue);
  const rows: PnlBreakdownDisplayRow[] = [];

  for (const v of variances) {
    if (v.lineKey === "opex_marketing") {
      rows.push({
        lineKey: "opex_section_header",
        label: "Less: Operating Expenses",
        group: "opex",
        rowVariant: "section",
        isSectionHeader: true,
        accountingParens: false,
        varianceDirection: "negative-good",
        current: "0.00",
        previous: null,
        deltaAmount: null,
        deltaPct: null,
        sharePct: null,
        shareBasisLabel: null,
      });
    }

    const spec = PNL_LINE_SPECS[v.lineKey] ?? {
      group: "bottom_line" as const,
      rowVariant: "default" as const,
      accountingParens: false,
      varianceDirection: "positive-good" as const,
      shareBase: "none" as const,
      shareBasisLabel: null,
    };

    const currentSigned = spec.accountingParens
      ? toMoneyString(d(v.current).negated())
      : v.current;
    const previousSigned =
      v.previous === null
        ? null
        : spec.accountingParens
          ? toMoneyString(d(v.previous).negated())
          : v.previous;

    let sharePct: string | null = null;
    if (v.lineKey === "merchandise_gross_profit") {
      sharePct = summary.merchandiseGrossMarginPct;
    } else if (v.lineKey === "operating_profit_ebit") {
      sharePct = summary.operatingMarginPct;
    } else if (v.lineKey === "net_profit_after_tax") {
      sharePct = summary.netMarginPct;
    } else if (spec.shareBase === "net_merch" && !netSales.isZero()) {
      sharePct = pctOf(d(v.current), netSales);
    } else if (spec.shareBase === "total_op_rev" && !totalOpRev.isZero()) {
      sharePct = pctOf(d(v.current), totalOpRev);
    }

    rows.push({
      lineKey: v.lineKey,
      label: spec.displayLabel ?? v.label,
      group: spec.group,
      rowVariant: spec.rowVariant,
      accountingParens: spec.accountingParens,
      varianceDirection: spec.varianceDirection,
      current: currentSigned,
      previous: previousSigned,
      deltaAmount: v.deltaAmount,
      deltaPct: v.deltaPct,
      sharePct,
      shareBasisLabel: spec.shareBasisLabel,
      footnote: spec.footnote,
    });
  }

  return rows;
}

function groupRiskSignals(riskSignals: readonly RiskSignal[]): RiskSignalSeverityGroup[] {
  const mapped: ResolvedRiskSignalItem[] = riskSignals.map((signal) => {
    const target = resolveDashboardModuleTarget(signal.recommendedRoute);
    return {
      ...signal,
      href: target.href,
      moduleLabel: target.moduleLabel,
      categoryLabel: RISK_CATEGORY_LABELS[signal.category],
    };
  });

  return SEVERITY_GROUP_META.map((group) => ({
    severity: group.severity,
    label: group.label,
    description: group.description,
    signals: mapped.filter((s) => s.severity === group.severity),
  })).filter((group) => group.signals.length > 0);
}

/**
 * Pure dashboard composition helper built strictly from Milestone 2 deterministic reports.
 * Exposed for unit and integration verification without re-calculating financial formulas.
 */
export function composeDashboardOverviewPayload(input: {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  pnlReport: ProfitAndLossReport;
  inventoryReport: ProductInventoryReport;
  marketingReport: MarketingAnalyticsReport;
  riskSignals: RiskSignal[];
  previousInventoryValuation: string | null;
}): DashboardOverviewReadyData {
  const {
    metadata,
    params,
    comparisonCapabilities,
    pnlReport,
    inventoryReport,
    marketingReport,
    riskSignals,
    previousInventoryValuation,
  } = input;

  const overview = buildBusinessOverviewFromReports({
    pnlReport,
    inventoryReport,
    riskSignals,
    previousInventoryValuation,
  });

  const sortedCategories = [...inventoryReport.categories].sort(
    (a, b) =>
      d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
      a.sortOrder - b.sortOrder
  );

  const topPerformingVariants = [...inventoryReport.variants]
    .filter((v) => v.unitsSold > 0 || !d(v.netMerchandiseSales).isZero())
    .sort(
      (a, b) =>
        d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
        b.unitsSold - a.unitsSold
    )
    .slice(0, 5);

  const outOfStockTop = inventoryReport.outOfStockPrioritized.slice(0, 5);

  const lowStockTop = inventoryReport.variants
    .filter((v) => v.alerts.includes("LOW_STOCK"))
    .sort(
      (a, b) =>
        a.onHandQty - b.onHandQty ||
        b.trailing30dUnitsSold - a.trailing30dUnitsSold
    )
    .slice(0, 5);

  const slowMovingTop = inventoryReport.variants
    .filter((v) => v.alerts.includes("SLOW_MOVING"))
    .sort((a, b) => d(b.inventoryValuation).cmp(d(a.inventoryValuation)))
    .slice(0, 5);

  const flaggedActiveCampaigns = marketingReport.campaigns
    .filter((c) => c.lifecycleBucket === "active_at_period_end" && c.isUnderperforming)
    .sort((a, b) =>
      d(a.cohortContributionAfterFees).cmp(d(b.cohortContributionAfterFees))
    );

  const flaggedEndedCampaigns = marketingReport.campaigns
    .filter((c) => c.lifecycleBucket === "ended_in_period" && c.isUnderperforming)
    .sort((a, b) =>
      d(a.cohortContributionAfterFees).cmp(d(b.cohortContributionAfterFees))
    );

  return {
    status: "ready",
    metadata,
    params,
    comparisonCapabilities,
    overview,
    pnlSummary: pnlReport.summary,
    pnlComparisonSummary: pnlReport.comparisonSummary,
    pnlBreakdownRows: buildPnlBreakdownRows(pnlReport.variances, pnlReport.summary),
    inventoryHighlights: {
      totals: inventoryReport.totals,
      categories: sortedCategories,
      topPerformingVariants,
      outOfStockTop,
      lowStockTop,
      slowMovingTop,
      velocityAssumptionsDisclosure: inventoryReport.velocityAssumptionsDisclosure,
      returnRateMethodologyDisclosure: inventoryReport.returnRateMethodologyDisclosure,
    },
    marketingHighlights: {
      cohortCutoffDate: marketingReport.cohortCutoffDate,
      summary: marketingReport.summary,
      kpisWithComparison: marketingReport.kpisWithComparison,
      channels: marketingReport.channels,
      flaggedActiveCampaigns: flaggedActiveCampaigns.slice(0, 5),
      flaggedEndedCampaigns: flaggedEndedCampaigns.slice(0, 5),
      activeUnderperformingCount: flaggedActiveCampaigns.length,
      endedUnderperformingCount: flaggedEndedCampaigns.length,
      attributionConventionNotice: marketingReport.attributionConventionNotice,
      cohortMethodologyDisclosure: marketingReport.cohortMethodologyDisclosure,
      underperformanceThresholdDisclosure:
        marketingReport.underperformanceThresholdDisclosure,
    },
    riskSignalGroups: groupRiskSignals(riskSignals),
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

/**
 * Fetches all Overview dashboard data server-side once per request by composing the
 * Milestone 2 deterministic finance services without redundant RPC calls.
 */
export async function getDashboardOverviewData(
  rawSearchParams: RawSearchParams = {}
): Promise<DashboardOverviewData> {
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
    const parsed = parseOverviewSearchParams(rawSearchParams, bounds);

    // Use period engine directly on server to report whether YoY comparison is available
    const yoyCheck = resolveReportingPeriod({
      bounds,
      preset: parsed.preset,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      granularity: parsed.granularity,
      compareMode: "yoy",
    }).comparison;

    const comparisonCapabilities = {
      yoyAvailable: yoyCheck.available,
      yoyUnavailableReason: yoyCheck.unavailableReason,
    };

    const [pnlReport, inventoryReport, marketingReport] = await Promise.all([
      getProfitAndLossReport({
        preset: parsed.preset,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        granularity: parsed.granularity,
        compareMode: parsed.compareMode,
        context,
      }),
      getProductInventoryReport({
        preset: parsed.preset,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        context,
      }),
      getMarketingAnalyticsReport({
        preset: parsed.preset,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        granularity: parsed.granularity,
        compareMode: parsed.compareMode,
        context,
      }),
    ]);

    const isPeriodEmpty =
      pnlReport.summary.orderCount === 0 &&
      pnlReport.columns.every(
        (col) =>
          d(col.netMerchandiseSales).isZero() &&
          d(col.operatingExpenses.totalOperatingExpenses).isZero() &&
          d(col.deliveryFeeIncome).isZero()
      );

    if (isPeriodEmpty) {
      return {
        status: "empty",
        metadata,
        params: parsed,
        period: pnlReport.period,
        comparisonCapabilities,
        reason: `No sales orders, operating expenses, or ledger entries exist within ${pnlReport.period.startDate} to ${pnlReport.period.endDate}.`,
      };
    }

    const previousInventoryValuation =
      pnlReport.period.comparison.available && pnlReport.period.comparison.endDate
        ? await fetchInventoryValuationAsOf(pnlReport.period.comparison.endDate)
            .then((rows) =>
              toMoneyString(rows.reduce((sum, r) => sum.plus(d(r.inventory_value)), d(0)))
            )
        : null;

    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });

    return composeDashboardOverviewPayload({
      metadata,
      params: parsed,
      comparisonCapabilities,
      pnlReport,
      inventoryReport,
      marketingReport,
      riskSignals,
      previousInventoryValuation,
    });
  } catch (err) {
    console.error("Failed to retrieve MONARCH Overview ledger:", err);
    return {
      status: "unavailable",
      metadata,
      reason:
        "Unable to retrieve the MONARCH reporting ledger right now. No financial or database records were modified. Please retry shortly.",
    };
  }
}
