import { hasPublicSupabaseEnv } from "@/lib/config/env";
import type { ParsedOverviewParams, RawSearchParams } from "@/lib/dashboard/overview-params";
import {
  fetchDatasetContext,
  fetchMarketingChannelOptions,
  type DatasetContextInfo,
  type MarketingChannelOption,
} from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import {
  getProductInventoryReport,
  type CategoryRollupItem,
} from "@/lib/finance/inventory";
import { resolveReportingPeriod, type ResolvedReportingPeriod } from "@/lib/finance/period";
import { computeMetricDelta } from "@/lib/finance/pnl";
import { d, pctOf, ZERO } from "@/lib/finance/precision";
import {
  getOrdersDrilldownPage,
  getSalesAnalyticsReport,
  type OrdersDrilldownPage,
  type SalesAnalyticsReport,
  type StateSalesRow,
} from "@/lib/finance/sales";
import {
  parseSalesSearchParams,
  toDeductionDisplay,
  type ExplorerFilterParams,
  type ParsedSalesParams,
} from "./sales-params";

export interface GrossToNetBridgeRow {
  lineKey: string;
  label: string;
  basisBadge: string;
  note: string;
  rowVariant: "default" | "subtotal" | "total";
  accountingParens: boolean;
  varianceDirection: "positive-good" | "negative-good";
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
  shareOfGrossPct: string;
}

export interface RegionalSalesHighlights {
  leadingState: StateSalesRow | null;
  weakestState: StateSalesRow | null;
  leadingStateNetSharePct: string | null;
  topTwoNetSharePct: string | null;
  totalOrders: number;
  totalFreeShippingOrders: number;
  totalPaidShippingOrders: number;
  totalGrossMerchandiseSales: string;
  totalDiscounts: string;
  totalNetBeforeRefunds: string;
  totalRefundsInPeriod: string;
  totalNetMerchandiseSales: string;
  totalDeliveryFeeIncome: string;
}

export interface CategorySalesCompositionItem {
  categorySlug: string;
  categoryName: string;
  unitsSold: number;
  netMerchandiseSales: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  shareOfNetPct: string;
}

export interface SalesAnalyticsReadyData {
  status: "ready";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  explorer: ExplorerFilterParams;
  explorerNotices: string[];
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: SalesAnalyticsReport;
  grossToNetRows: GrossToNetBridgeRow[];
  regionalHighlights: RegionalSalesHighlights;
  categoryComposition: CategorySalesCompositionItem[];
  channelOptions: MarketingChannelOption[];
  stateOptions: string[];
  ordersPage: OrdersDrilldownPage;
  totalPages: number;
  isPageOutOfRange: boolean;
}

export interface SalesAnalyticsEmptyData {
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

export interface SalesAnalyticsUnavailableData {
  status: "unavailable";
  metadata: WorkspaceMetadata;
  reason: string;
}

export type SalesAnalyticsPageData =
  | SalesAnalyticsReadyData
  | SalesAnalyticsEmptyData
  | SalesAnalyticsUnavailableData;

function safeShareOfGross(part: string, gross: string): string {
  const grossDec = d(gross);
  if (grossDec.lte(ZERO)) return "0.00";
  return pctOf(d(part), grossDec);
}

/**
 * Pure composition builder mapping Milestone 2 SalesAnalyticsReport and server-paginated
 * Order Explorer results into UI-ready structures without inventing or duplicating
 * financial formulas.
 */
export function composeSalesAnalyticsPayload(input: {
  metadata: WorkspaceMetadata;
  parsed: ParsedSalesParams;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: SalesAnalyticsReport;
  categoryRows?: CategoryRollupItem[];
  channelOptions: MarketingChannelOption[];
  stateOptions: string[];
  ordersPage: OrdersDrilldownPage;
}): SalesAnalyticsReadyData {
  const {
    metadata,
    parsed,
    comparisonCapabilities,
    report,
    categoryRows = [],
    channelOptions,
    stateOptions,
    ordersPage,
  } = input;

  const { summary, comparisonSummary, kpisWithComparison } = report;

  const currentNetBeforeRefunds = d(summary.grossMerchandiseSales)
    .minus(d(summary.discounts))
    .toFixed(2);
  const previousNetBeforeRefunds = comparisonSummary
    ? d(comparisonSummary.grossMerchandiseSales)
        .minus(d(comparisonSummary.discounts))
        .toFixed(2)
    : null;
  const netBeforeRefundsDelta = computeMetricDelta(
    currentNetBeforeRefunds,
    previousNetBeforeRefunds
  );

  const grossToNetRows: GrossToNetBridgeRow[] = [
    {
      lineKey: "gross_merchandise_sales",
      label: "Gross Merchandise Sales",
      basisBadge: "Order-date · Ex-VAT",
      note: `${summary.orderCount.toLocaleString("en-NG")} orders · ${summary.orderItemCount.toLocaleString("en-NG")} units sold before discounts and returns.`,
      rowVariant: "default",
      accountingParens: false,
      varianceDirection: "positive-good",
      current: kpisWithComparison.grossMerchandiseSales.current,
      previous: kpisWithComparison.grossMerchandiseSales.previous,
      deltaAmount: kpisWithComparison.grossMerchandiseSales.deltaAmount,
      deltaPct: kpisWithComparison.grossMerchandiseSales.deltaPct,
      shareOfGrossPct: d(summary.grossMerchandiseSales).gt(ZERO) ? "100.00" : "0.00",
    },
    {
      lineKey: "discounts",
      label: "Less: Promotional Discounts",
      basisBadge: "Order-date · Ex-VAT",
      note: "Line-level price reductions netted on checkout invoice prior to VAT extraction.",
      rowVariant: "default",
      accountingParens: true,
      varianceDirection: "negative-good",
      current: toDeductionDisplay(kpisWithComparison.discounts.current),
      previous:
        kpisWithComparison.discounts.previous !== null
          ? toDeductionDisplay(kpisWithComparison.discounts.previous)
          : null,
      deltaAmount: kpisWithComparison.discounts.deltaAmount,
      deltaPct: kpisWithComparison.discounts.deltaPct,
      shareOfGrossPct: summary.discountRatePct,
    },
    {
      lineKey: "net_before_refunds",
      label: "Net Merchandise Before Refunds",
      basisBadge: "Order-date · Invoiced",
      note: "Invoiced merchandise sales realized at checkout prior to refund-date deductions.",
      rowVariant: "subtotal",
      accountingParens: false,
      varianceDirection: "positive-good",
      current: netBeforeRefundsDelta.current,
      previous: netBeforeRefundsDelta.previous,
      deltaAmount: netBeforeRefundsDelta.deltaAmount,
      deltaPct: netBeforeRefundsDelta.deltaPct,
      shareOfGrossPct: safeShareOfGross(currentNetBeforeRefunds, summary.grossMerchandiseSales),
    },
    {
      lineKey: "merchandise_returns_and_refunds",
      label: "Less: Merchandise Returns & Refunds",
      basisBadge: "Refund-date ledger",
      note: `${summary.refundCount.toLocaleString("en-NG")} refund transactions posted on refund_date_wat during this window (authoritative P&L basis).`,
      rowVariant: "default",
      accountingParens: true,
      varianceDirection: "negative-good",
      current: toDeductionDisplay(kpisWithComparison.merchandiseReturnsAndRefunds.current),
      previous:
        kpisWithComparison.merchandiseReturnsAndRefunds.previous !== null
          ? toDeductionDisplay(kpisWithComparison.merchandiseReturnsAndRefunds.previous)
          : null,
      deltaAmount: kpisWithComparison.merchandiseReturnsAndRefunds.deltaAmount,
      deltaPct: kpisWithComparison.merchandiseReturnsAndRefunds.deltaPct,
      shareOfGrossPct: summary.refundDateReturnRatePct,
    },
    {
      lineKey: "net_merchandise_sales",
      label: "Equals: Net Merchandise Sales",
      basisBadge: "P&L Reconciled · Ex-VAT",
      note: "Matches Net Merchandise Sales in the Overview Dashboard and Operating P&L statement.",
      rowVariant: "total",
      accountingParens: false,
      varianceDirection: "positive-good",
      current: kpisWithComparison.netMerchandiseSales.current,
      previous: kpisWithComparison.netMerchandiseSales.previous,
      deltaAmount: kpisWithComparison.netMerchandiseSales.deltaAmount,
      deltaPct: kpisWithComparison.netMerchandiseSales.deltaPct,
      shareOfGrossPct: safeShareOfGross(
        summary.netMerchandiseSales,
        summary.grossMerchandiseSales
      ),
    },
  ];

  const rankedStates = [...report.regionalBreakdown].sort(
    (a, b) =>
      d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
      b.orderCount - a.orderCount ||
      a.shippingState.localeCompare(b.shippingState)
  );
  const leadingState = rankedStates[0] ?? null;
  const weakestState =
    rankedStates.length > 1 ? rankedStates[rankedStates.length - 1]! : leadingState;
  const topTwoSum = rankedStates
    .slice(0, 2)
    .reduce((acc, s) => acc.plus(d(s.netMerchandiseSales)), d(0));
  const netMerchDec = d(summary.netMerchandiseSales);

  const regionalHighlights: RegionalSalesHighlights = {
    leadingState,
    weakestState,
    leadingStateNetSharePct:
      leadingState && netMerchDec.gt(ZERO)
        ? pctOf(d(leadingState.netMerchandiseSales), netMerchDec)
        : null,
    topTwoNetSharePct:
      rankedStates.length >= 2 && netMerchDec.gt(ZERO)
        ? pctOf(topTwoSum, netMerchDec)
        : null,
    totalOrders: summary.orderCount,
    totalFreeShippingOrders: summary.freeShippingOrders,
    totalPaidShippingOrders: summary.paidShippingOrders,
    totalGrossMerchandiseSales: summary.grossMerchandiseSales,
    totalDiscounts: summary.discounts,
    totalNetBeforeRefunds: currentNetBeforeRefunds,
    totalRefundsInPeriod: summary.merchandiseReturnsAndRefunds,
    totalNetMerchandiseSales: summary.netMerchandiseSales,
    totalDeliveryFeeIncome: summary.deliveryFeeIncome,
  };

  const categoryComposition: CategorySalesCompositionItem[] = [...categoryRows]
    .sort((a, b) => d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)))
    .map((cat) => ({
      categorySlug: cat.categorySlug,
      categoryName: cat.categoryName,
      unitsSold: cat.unitsSold,
      netMerchandiseSales: cat.netMerchandiseSales,
      merchandiseGrossProfit: cat.merchandiseGrossProfit,
      merchandiseGrossMarginPct: cat.merchandiseGrossMarginPct,
      shareOfNetPct: netMerchDec.gt(ZERO)
        ? pctOf(d(cat.netMerchandiseSales), netMerchDec)
        : "0.00",
    }));

  const totalPages = Math.max(1, Math.ceil(ordersPage.totalCount / parsed.explorer.pageSize));
  const isPageOutOfRange =
    ordersPage.totalCount > 0 && parsed.explorer.page > totalPages;

  return {
    status: "ready",
    metadata,
    params: parsed.periodParams,
    explorer: parsed.explorer,
    explorerNotices: parsed.explorerNotices,
    comparisonCapabilities,
    report,
    grossToNetRows,
    regionalHighlights,
    categoryComposition,
    channelOptions,
    stateOptions,
    ordersPage,
    totalPages,
    isPageOutOfRange,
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

export async function getSalesAnalyticsPageData(
  rawSearchParams: RawSearchParams = {}
): Promise<SalesAnalyticsPageData> {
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
    const [context, channelOptions] = await Promise.all([
      fetchDatasetContext(),
      fetchMarketingChannelOptions(),
    ]);
    metadata = toWorkspaceMetadata(context);
    const bounds = {
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    };

    const parsed = parseSalesSearchParams(rawSearchParams, {
      bounds,
      allowedChannels: channelOptions.map((c) => c.slug),
    });

    const yoyCheck = resolveReportingPeriod({
      bounds,
      preset: parsed.periodParams.preset,
      startDate: parsed.periodParams.startDate,
      endDate: parsed.periodParams.endDate,
      granularity: parsed.periodParams.granularity,
      compareMode: "yoy",
    }).comparison;

    const comparisonCapabilities = {
      yoyAvailable: yoyCheck.available,
      yoyUnavailableReason: yoyCheck.unavailableReason,
    };

    const [report, inventoryReport] = await Promise.all([
      getSalesAnalyticsReport({
        preset: parsed.periodParams.preset,
        startDate: parsed.periodParams.startDate,
        endDate: parsed.periodParams.endDate,
        granularity: parsed.periodParams.granularity,
        compareMode: parsed.periodParams.compareMode,
        context,
      }),
      getProductInventoryReport({
        preset: parsed.periodParams.preset,
        startDate: parsed.periodParams.startDate,
        endDate: parsed.periodParams.endDate,
        context,
      }),
    ]);

    const isPeriodEmpty =
      report.summary.orderCount === 0 &&
      d(report.summary.merchandiseReturnsAndRefunds).isZero() &&
      d(report.summary.deliveryFeeIncome).isZero();

    if (isPeriodEmpty) {
      return {
        status: "empty",
        metadata,
        params: parsed.periodParams,
        period: report.period,
        comparisonCapabilities,
        reason: `No orders, refunds, or delivery income exist within ${report.period.startDate} to ${report.period.endDate}.`,
      };
    }

    const stateOptions = [...report.regionalBreakdown]
      .map((r) => r.shippingState)
      .sort((a, b) => a.localeCompare(b));

    const validStateFilter =
      parsed.explorer.state && stateOptions.includes(parsed.explorer.state)
        ? parsed.explorer.state
        : undefined;
    if (parsed.explorer.state && !validStateFilter) {
      parsed.explorerNotices.push(
        `No orders in ${report.period.startDate} to ${report.period.endDate} matched state "${parsed.explorer.state}"; state filter was cleared.`
      );
      parsed.explorer.state = undefined;
    }

    const ordersPage = await getOrdersDrilldownPage({
      startDate: report.period.startDate,
      endDate: report.period.endDate,
      status: parsed.explorer.status !== "all" ? parsed.explorer.status : null,
      channelSlug: parsed.explorer.channel ?? null,
      state: validStateFilter ?? null,
      customerType:
        parsed.explorer.customerType !== "all" ? parsed.explorer.customerType : null,
      shippingType:
        parsed.explorer.shippingType !== "all" ? parsed.explorer.shippingType : null,
      search: parsed.explorer.search ?? null,
      sortBy: parsed.explorer.sortBy,
      limit: parsed.explorer.pageSize,
      offset: (parsed.explorer.page - 1) * parsed.explorer.pageSize,
    });

    return composeSalesAnalyticsPayload({
      metadata,
      parsed,
      comparisonCapabilities,
      report,
      categoryRows: inventoryReport.categories,
      channelOptions,
      stateOptions,
      ordersPage,
    });
  } catch (err) {
    console.error("Failed to retrieve MONARCH Sales Analytics:", err);
    return {
      status: "unavailable",
      metadata,
      reason:
        "Unable to retrieve the MONARCH sales ledger right now. No financial or database records were modified. Please retry shortly.",
    };
  }
}
