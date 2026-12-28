import { fetchDatasetContext, type DatasetContextInfo } from "../db/queries/reporting";
import { getProductInventoryReport, type ProductInventoryReport } from "./inventory";
import { getMarketingAnalyticsReport, type MarketingAnalyticsReport } from "./marketing";
import {
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
} from "./period";
import { getProfitAndLossReport, type ProfitAndLossReport } from "./pnl";
import { d, round2, toMoneyString } from "./precision";

export type RiskSeverity = "high" | "medium" | "info";

export type RiskSignalCategory =
  | "margin_compression"
  | "inventory_stockout"
  | "deadstock_capital"
  | "high_return_sku"
  | "damaged_return_leakage"
  | "unprofitable_marketing"
  | "delivery_subsidy";

export interface RiskSignal {
  id: string;
  severity: RiskSeverity;
  category: RiskSignalCategory;
  title: string;
  summary: string;
  affectedEntityLabel: string;
  metricValue: string;
  thresholdOrBaseline: string;
  recommendedRoute: "/reports/pnl" | "/products" | "/marketing" | "/sales";
}

export type NormalizedWorkspaceRoute =
  | "/reports"
  | "/inventory"
  | "/marketing"
  | "/sales";

const RECOMMENDED_ROUTE_MAP: Record<RiskSignal["recommendedRoute"], NormalizedWorkspaceRoute> = {
  "/reports/pnl": "/reports",
  "/products": "/inventory",
  "/marketing": "/marketing",
  "/sales": "/sales",
};

/** Normalizes historical internal risk-signal route identifiers to live Next.js App Router paths. */
export function normalizeRecommendedRoute(
  recommendedRoute: RiskSignal["recommendedRoute"]
): NormalizedWorkspaceRoute {
  return RECOMMENDED_ROUTE_MAP[recommendedRoute];
}

export interface RiskSignalsReport {
  period: ResolvedReportingPeriod;
  signals: RiskSignal[];
  countsBySeverity: Record<RiskSeverity, number>;
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  high: 0,
  medium: 1,
  info: 2,
};

export function evaluateDeterministicRiskSignals(params: {
  pnlReport: ProfitAndLossReport;
  inventoryReport: ProductInventoryReport;
  marketingReport: MarketingAnalyticsReport;
}): RiskSignal[] {
  const signals: RiskSignal[] = [];
  const { pnlReport, inventoryReport, marketingReport } = params;

  // 1. Margin compression vs comparison baseline (>= 2.00 percentage points drop)
  if (pnlReport.comparisonSummary) {
    const curGpPct = d(pnlReport.summary.merchandiseGrossMarginPct);
    const prevGpPct = d(pnlReport.comparisonSummary.merchandiseGrossMarginPct);
    const gpDiff = round2(curGpPct.minus(prevGpPct));
    if (gpDiff.lte("-2.00")) {
      signals.push({
        id: "margin_gross_compression",
        severity: gpDiff.lte("-4.00") ? "high" : "medium",
        category: "margin_compression",
        title: "Merchandise Gross Margin Compression",
        summary: `Merchandise gross margin fell by ${gpDiff.abs().toFixed(2)} percentage points vs. ${pnlReport.period.comparison.label}.`,
        affectedEntityLabel: "Merchandise Operations",
        metricValue: `${curGpPct.toFixed(2)}%`,
        thresholdOrBaseline: `${prevGpPct.toFixed(2)}% baseline`,
        recommendedRoute: "/reports/pnl",
      });
    }

    const curOpPct = d(pnlReport.summary.operatingMarginPct);
    const prevOpPct = d(pnlReport.comparisonSummary.operatingMarginPct);
    const opDiff = round2(curOpPct.minus(prevOpPct));
    if (opDiff.lte("-2.00")) {
      signals.push({
        id: "margin_operating_compression",
        severity: opDiff.lte("-5.00") ? "high" : "medium",
        category: "margin_compression",
        title: "Operating Margin (EBIT) Compression",
        summary: `Operating margin dropped by ${opDiff.abs().toFixed(2)} percentage points vs. ${pnlReport.period.comparison.label}.`,
        affectedEntityLabel: "Total Operating P&L",
        metricValue: `${curOpPct.toFixed(2)}%`,
        thresholdOrBaseline: `${prevOpPct.toFixed(2)}% baseline`,
        recommendedRoute: "/reports/pnl",
      });
    }
  }

  // 2. Out-of-stock & low-stock SKUs (prioritized by 30d velocity, 90d velocity tie-breaker)
  const outOfStock = inventoryReport.outOfStockPrioritized;

  if (outOfStock.length > 0) {
    const top = outOfStock[0]!;
    signals.push({
      id: "inventory_out_of_stock",
      severity: outOfStock.some(
        (v) => v.trailing30dUnitsSold > 0 || v.trailing90dUnitsSold > 0
      )
        ? "high"
        : "medium",
      category: "inventory_stockout",
      title: `${outOfStock.length} SKU Variant${outOfStock.length > 1 ? "s" : ""} Out of Stock`,
      summary: `Top affected SKU ${top.sku} (${top.productName}, ${top.size}) has 0 on-hand units with ${top.trailing30dUnitsSold} units sold in last 30d (${top.trailing90dUnitsSold} in last 90d).`,
      affectedEntityLabel:
        outOfStock.length === 1
          ? top.sku
          : `${top.sku} (+${outOfStock.length - 1} others)`,
      metricValue: "0 units on hand",
      thresholdOrBaseline: `Reorder at <= ${top.reorderPoint} (30d/90d velocity priority)`,
      recommendedRoute: "/products",
    });
  }

  const lowStock = inventoryReport.variants.filter((v) => v.alerts.includes("LOW_STOCK"));
  if (lowStock.length > 0) {
    const topLow = [...lowStock].sort((a, b) => a.onHandQty - b.onHandQty)[0]!;
    signals.push({
      id: "inventory_low_stock",
      severity: "medium",
      category: "inventory_stockout",
      title: `${lowStock.length} SKU Variant${lowStock.length > 1 ? "s" : ""} Below Reorder Point`,
      summary: `${topLow.sku} (${topLow.productName}) is down to ${topLow.onHandQty} units (reorder point ${topLow.reorderPoint}).`,
      affectedEntityLabel: `${lowStock.length} low-stock SKUs`,
      metricValue: `${topLow.onHandQty} units min`,
      thresholdOrBaseline: `Reorder threshold ${topLow.reorderPoint}`,
      recommendedRoute: "/products",
    });
  }

  // 3. Slow-moving / deadstock capital traps
  const slowMoving = inventoryReport.variants.filter((v) => v.alerts.includes("SLOW_MOVING"));
  if (slowMoving.length > 0 && d(inventoryReport.totals.deadstockCapitalValue).gt(0)) {
    const totalVal = d(inventoryReport.totals.totalInventoryValuation);
    const deadVal = d(inventoryReport.totals.deadstockCapitalValue);
    const sharePct = totalVal.gt(0) ? round2(deadVal.mul(100).div(totalVal)).toFixed(2) : "0.00";
    signals.push({
      id: "inventory_deadstock_capital",
      severity: d(sharePct).gte("15.00") ? "high" : "medium",
      category: "deadstock_capital",
      title: "Capital Tied Up in Slow-Moving Inventory",
      summary: `${slowMoving.length} SKU variants show zero sales in 60+ days or >180 days cover, tying up ${sharePct}% of inventory valuation.`,
      affectedEntityLabel: `${slowMoving.length} slow-moving SKUs`,
      metricValue: `₦${toMoneyString(deadVal)}`,
      thresholdOrBaseline: "Zero 60d sales (>=60d history) or > 180d cover (>=14d history)",
      recommendedRoute: "/products",
    });
  }

  // 4. High return drag SKUs (order-cohort return rate >= category benchmark)
  const highReturnSkus = inventoryReport.variants
    .filter((v) => v.alerts.includes("HIGH_RETURN_RISK"))
    .sort(
      (a, b) =>
        d(b.cohortReturnRatePct).cmp(d(a.cohortReturnRatePct)) ||
        d(b.cohortDamagedCostMemo).cmp(d(a.cohortDamagedCostMemo))
    );
  if (highReturnSkus.length > 0) {
    const worst = highReturnSkus[0]!;
    signals.push({
      id: "sku_high_return_drag",
      severity: d(worst.cohortReturnRatePct).gte("18.00") ? "high" : "medium",
      category: "high_return_sku",
      title: `${highReturnSkus.length} SKU${highReturnSkus.length > 1 ? "s" : ""} Exceeding Category Return Benchmark`,
      summary: `${worst.sku} (${worst.productName}) recorded a ${worst.cohortReturnRatePct}% order-cohort physical return rate (${worst.cohortUnitsRestocked} restocked, ${worst.cohortUnitsDamagedNonRestock} damaged/non-restocked out of ${worst.unitsSold} units sold; ₦${worst.cohortDamagedCostMemo} non-additive damaged COGS memo).`,
      affectedEntityLabel: worst.sku,
      metricValue: `${worst.cohortReturnRatePct}% cohort return rate`,
      thresholdOrBaseline: `${worst.categoryName} >= ${worst.returnAlertThresholdPct}% benchmark (min 5 units sold)`,
      recommendedRoute: "/products",
    });
  }

  // 4b. Analytical damaged/non-restocked COGS leakage memo (refund_date_wat, zero write-off duplication)
  const totalPeriodDamagedMemo = d(inventoryReport.totals.totalDamagedCostMemo);
  if (totalPeriodDamagedMemo.gt(0)) {
    const damagedVariants = inventoryReport.variants
      .filter((v) => v.unitsDamagedNonRestock > 0 || d(v.damagedCostMemo).gt(0))
      .sort(
        (a, b) =>
          d(b.damagedCostMemo).cmp(d(a.damagedCostMemo)) ||
          b.unitsDamagedNonRestock - a.unitsDamagedNonRestock ||
          a.sku.localeCompare(b.sku)
      );
    const totalDamagedUnits = damagedVariants.reduce(
      (s, v) => s + v.unitsDamagedNonRestock,
      0
    );
    const topDamaged = damagedVariants[0];
    signals.push({
      id: "sku_damaged_return_leakage",
      severity: "info",
      category: "damaged_return_leakage",
      title: "Damaged / Non-Restocked Return Cost Leakage Memo",
      summary: `${damagedVariants.length} SKU variant${damagedVariants.length > 1 ? "s" : ""} logged ${totalDamagedUnits} damaged/non-restocked returned unit${totalDamagedUnits > 1 ? "s" : ""} on refund_date_wat (${topDamaged ? `led by ${topDamaged.sku} at ₦${topDamaged.damagedCostMemo}` : `total ₦${inventoryReport.totals.totalDamagedCostMemo}`}). Original COGS stays recognized once without duplicate inventory write-off.`,
      affectedEntityLabel: topDamaged
        ? damagedVariants.length === 1
          ? topDamaged.sku
          : `${topDamaged.sku} (+${damagedVariants.length - 1} others)`
        : "Damaged Returns",
      metricValue: `₦${toMoneyString(totalPeriodDamagedMemo)} memo`,
      thresholdOrBaseline: "Non-additive damaged/non-restock COGS memo > ₦0.00",
      recommendedRoute: "/products",
    });
  }

  // 5. Underperforming paid campaigns (Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees <= 0)
  // Active campaigns at period end remain actionable high/medium alerts (max 2);
  // ended campaigns that ran in the period summarize under one consolidated medium retrospective alert.
  const weakActiveCampaigns = marketingReport.campaigns
    .filter((c) => c.lifecycleBucket === "active_at_period_end" && c.isUnderperforming)
    .sort((a, b) =>
      d(a.cohortContributionAfterFees).cmp(d(b.cohortContributionAfterFees))
    );
  for (const cmp of weakActiveCampaigns.slice(0, 2)) {
    const isNegativeContrib = d(cmp.cohortContributionAfterFees).lt(0);
    signals.push({
      id: `mkt_underperforming_${cmp.campaignCode ?? cmp.campaignName}`,
      severity: isNegativeContrib ? "high" : "medium",
      category: "unprofitable_marketing",
      title: `Unprofitable Active Paid Campaign: ${cmp.campaignName}`,
      summary: `${cmp.channelName} active campaign (${marketingReport.period.startDate} to ${marketingReport.period.endDate}; refunds through ${marketingReport.cohortCutoffDate}) generated ${cmp.cohortRoas ?? "0.00"}x Order-Cohort ROAS${cmp.cohortBreakevenRoas ? ` (below ${cmp.cohortBreakevenRoas}x breakeven ROAS)` : ""} and Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees of ₦${cmp.cohortContributionAfterFees}.`,
      affectedEntityLabel: cmp.campaignCode ?? cmp.campaignName,
      metricValue: `${cmp.cohortRoas ?? "0.00"}x Cohort ROAS · Contrib. ₦${cmp.cohortContributionAfterFees}`,
      thresholdOrBaseline: cmp.cohortBreakevenRoas
        ? `Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees > ₦0.00 (breakeven >= ${cmp.cohortBreakevenRoas}x ROAS)`
        : "Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees > ₦0.00",
      recommendedRoute: "/marketing",
    });
  }

  const weakEndedCampaigns = marketingReport.campaigns
    .filter((c) => c.lifecycleBucket === "ended_in_period" && c.isUnderperforming)
    .sort((a, b) =>
      d(a.cohortContributionAfterFees).cmp(d(b.cohortContributionAfterFees))
    );
  if (weakEndedCampaigns.length > 0) {
    const worstEnded = weakEndedCampaigns[0]!;
    const totalEndedContrib = weakEndedCampaigns.reduce(
      (sum, c) => sum.plus(d(c.cohortContributionAfterFees)),
      d(0)
    );
    const totalEndedSpend = weakEndedCampaigns.reduce(
      (sum, c) => sum.plus(d(c.spendAmount)),
      d(0)
    );
    signals.push({
      id: "mkt_historical_underperforming",
      severity: "medium",
      category: "unprofitable_marketing",
      title: `${weakEndedCampaigns.length} Ended Paid Campaign${weakEndedCampaigns.length > 1 ? "s" : ""} Finished Unprofitable in Period`,
      summary: `${weakEndedCampaigns.length} campaign${weakEndedCampaigns.length > 1 ? "s that ran and ended within" : " that ran and ended within"} ${marketingReport.period.startDate} to ${marketingReport.period.endDate} recorded ₦${toMoneyString(totalEndedSpend)} ad spend and combined Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees of ₦${toMoneyString(totalEndedContrib)} through cutoff ${marketingReport.cohortCutoffDate}${worstEnded ? ` (largest drag: ${worstEnded.campaignName} at ₦${worstEnded.cohortContributionAfterFees})` : ""}.`,
      affectedEntityLabel:
        weakEndedCampaigns.length === 1
          ? worstEnded.campaignCode ?? worstEnded.campaignName
          : `${weakEndedCampaigns.length} ended campaigns`,
      metricValue: `₦${toMoneyString(totalEndedContrib)} cohort contrib.`,
      thresholdOrBaseline:
        "Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees > ₦0.00",
      recommendedRoute: "/marketing",
    });
  }

  // 6. Net courier / delivery subsidy signal (unrecovered share = (courierExp - delivIncome) / courierExp)
  const delivIncome = d(pnlReport.summary.deliveryFeeIncome);
  const courierExp = d(pnlReport.summary.operatingExpenses.fulfillmentAndCourier);
  if (courierExp.gt(0) && courierExp.gt(delivIncome)) {
    const subsidy = courierExp.minus(delivIncome);
    const subsidyRatio = round2(subsidy.mul(100).div(courierExp));
    const recoveryRatio = round2(delivIncome.mul(100).div(courierExp));
    if (subsidyRatio.gte("25.00")) {
      signals.push({
        id: "delivery_net_subsidy",
        severity: "info",
        category: "delivery_subsidy",
        title: "Unrecovered Courier Cost (Delivery Subsidy) Above 25%",
        summary: `Customer Delivery Fee Income (₦${toMoneyString(delivIncome)}) recovered ${recoveryRatio.toFixed(2)}% of courier fulfillment expense (₦${toMoneyString(courierExp)}), leaving ${subsidyRatio.toFixed(2)}% (₦${toMoneyString(subsidy)}) unrecovered as a net delivery subsidy.`,
        affectedEntityLabel: "Fulfillment & Delivery",
        metricValue: `-₦${toMoneyString(subsidy)} (${subsidyRatio.toFixed(2)}% unrecovered)`,
        thresholdOrBaseline: "Unrecovered share of courier expense >= 25.00%",
        recommendedRoute: "/sales",
      });
    }
  }

  return signals.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export async function getRiskSignalsReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  compareMode?: CompareMode;
  context?: DatasetContextInfo;
}): Promise<RiskSignalsReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const [pnlReport, inventoryReport, marketingReport] = await Promise.all([
    getProfitAndLossReport({
      preset: params?.preset,
      startDate: params?.startDate,
      endDate: params?.endDate,
      granularity: "monthly",
      compareMode: params?.compareMode ?? "pop",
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

  const signals = evaluateDeterministicRiskSignals({
    pnlReport,
    inventoryReport,
    marketingReport,
  });

  const countsBySeverity: Record<RiskSeverity, number> = {
    high: signals.filter((s) => s.severity === "high").length,
    medium: signals.filter((s) => s.severity === "medium").length,
    info: signals.filter((s) => s.severity === "info").length,
  };

  return {
    period: pnlReport.period,
    signals,
    countsBySeverity,
  };
}
