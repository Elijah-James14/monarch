import {
  fetchDatasetContext,
  fetchDailyPnlSeries,
  fetchSalesByState,
  fetchSalesCompositionDaily,
  fetchSalesOrdersCount,
  fetchSalesOrdersPage,
  type DailyPnlDbRow,
  type DatasetContextInfo,
  type SalesByStateDbRow,
  type SalesCompDailyDbRow,
  type SalesOrderPageDbRow,
  type SalesOrderSortKey,
} from "../db/queries/reporting";
import {
  resolveReportingPeriod,
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
  type TimeBucket,
  type TimeGranularity,
} from "./period";
import {
  buildPnlBlockFromDailyRows,
  computeAnnualizedOperatingTurnover,
  computeMetricDelta,
  type MetricDelta,
} from "./pnl";
import { d, pctOf, round2, toMoneyString, ZERO } from "./precision";

export interface SalesSummaryMetrics {
  orderCount: number;
  orderItemCount: number;
  refundCount: number;
  grossMerchandiseSales: string;
  discounts: string;
  discountRatePct: string;
  merchandiseReturnsAndRefunds: string;
  refundDateReturnRatePct: string;
  netMerchandiseSales: string;
  outputVatCollected: string;
  outputVatReversed: string;
  grossAov: string;
  netAov: string;
  freeShippingOrders: number;
  paidShippingOrders: number;
  freeShippingSharePct: string;
  deliveryFeeIncome: string;
  fulfillmentAndCourierExpense: string;
  netDeliveryRecoveryOrSubsidy: string;
  lagosCourierExpense: string;
  interstateCourierExpense: string;
  newCustomerOrders: number;
  returningCustomerOrders: number;
  newOrderSharePct: string;
  returningOrderSharePct: string;
  newCustomerNetBeforeRefunds: string;
  returningCustomerNetBeforeRefunds: string;
  newCustomerPreRefundSharePct: string;
  returningCustomerPreRefundSharePct: string;
  /** Refunds processed on refund_date_wat in period linked to new-customer orders. */
  newCustomerPeriodRefunds: string;
  /** Refunds processed on refund_date_wat in period linked to returning-customer orders. */
  returningCustomerPeriodRefunds: string;
  /** Period ledger Net Merchandise Sales (order_date_wat net minus refund_date_wat refunds); new + returning = netMerchandiseSales. */
  newCustomerPeriodNetSales: string;
  returningCustomerPeriodNetSales: string;
  newCustomerPeriodNetSalesSharePct: string;
  returningCustomerPeriodNetSalesSharePct: string;
  orderCohortRefundedOrders: number;
  orderCohortRefundsExVat: string;
  orderCohortRefundRatePct: string;
  /** Lifetime refunds (any refund_date_wat) on orders placed in period by customer status. */
  newCustomerCohortRefunds: string;
  returningCustomerCohortRefunds: string;
  newCustomerCohortNetSales: string;
  returningCustomerCohortNetSales: string;
  newCustomerCohortNetSalesSharePct: string;
  returningCustomerCohortNetSalesSharePct: string;
}

export interface SalesTrendBucket {
  key: string;
  label: string;
  isPartial: boolean;
  orderCount: number;
  grossMerchandiseSales: string;
  discounts: string;
  merchandiseReturnsAndRefunds: string;
  netMerchandiseSales: string;
  grossAov: string;
  netAov: string;
  deliveryFeeIncome: string;
  fulfillmentAndCourierExpense: string;
  newCustomerOrders: number;
  returningCustomerOrders: number;
  newCustomerNetBeforeRefunds: string;
  returningCustomerNetBeforeRefunds: string;
  newCustomerPeriodNetSales: string;
  returningCustomerPeriodNetSales: string;
  newCustomerPeriodNetSalesSharePct: string;
  returningCustomerPeriodNetSalesSharePct: string;
}

export interface StateSalesRow {
  shippingState: string;
  orderCount: number;
  freeShippingOrders: number;
  paidShippingOrders: number;
  grossMerchandiseSales: string;
  discounts: string;
  netBeforeRefunds: string;
  refundsInPeriod: string;
  netMerchandiseSales: string;
  deliveryFeeIncome: string;
  /** Courier costs are recorded in Lagos vs Interstate batches rather than per non-Lagos state. */
  directCourierExpense: string | null;
  courierScopeNote: string;
}

export interface SalesAnalyticsReport {
  period: ResolvedReportingPeriod;
  customerSplitBasisNote: string;
  summary: SalesSummaryMetrics;
  comparisonSummary: SalesSummaryMetrics | null;
  kpisWithComparison: {
    netMerchandiseSales: MetricDelta;
    grossMerchandiseSales: MetricDelta;
    discounts: MetricDelta;
    merchandiseReturnsAndRefunds: MetricDelta;
    orderCount: { current: number; previous: number | null; delta: number | null; deltaPct: string | null };
    grossAov: MetricDelta;
    netAov: MetricDelta;
    deliveryFeeIncome: MetricDelta;
    fulfillmentAndCourierExpense: MetricDelta;
    netDeliveryRecoveryOrSubsidy: MetricDelta;
  };
  trend: SalesTrendBucket[];
  regionalBreakdown: StateSalesRow[];
  courierZoneComparison: {
    lagos: {
      deliveryFeeIncome: string;
      courierExpense: string;
      netRecoveryOrSubsidy: string;
    };
    interstate: {
      deliveryFeeIncome: string;
      courierExpense: string;
      netRecoveryOrSubsidy: string;
    };
    note: string;
  };
}

function positiveBaseSharePct(
  part: ReturnType<typeof d>,
  total: ReturnType<typeof d>
): string {
  // Guard non-positive denominators in narrow buckets so shares never invert sign
  if (total.lte(ZERO)) return "0.00";
  return pctOf(part, total);
}

function computeSalesBlock(params: {
  context: DatasetContextInfo;
  dailyPnlRows: readonly DailyPnlDbRow[];
  compDailyRows: readonly SalesCompDailyDbRow[];
  startDate: string;
  endDate: string;
}): SalesSummaryMetrics {
  const annualized = computeAnnualizedOperatingTurnover(
    params.dailyPnlRows,
    params.endDate,
    params.context.earliestDate
  );
  // Reuse canonical P&L block so revenue, discounts, refunds, delivery income, and courier costs match 100%
  const pnl = buildPnlBlockFromDailyRows({
    dailyRows: params.dailyPnlRows,
    startDate: params.startDate,
    endDate: params.endDate,
    taxProfiles: params.context.taxProfiles,
    assumedFixedAssetsValue: params.context.assumedFixedAssetsValue,
    earliestDate: params.context.earliestDate,
    annualizedOperatingTurnover: annualized,
    asOfDate: params.context.asOfDate,
  });

  const compRows = params.compDailyRows.filter(
    (r) => r.report_date >= params.startDate && r.report_date <= params.endDate
  );

  let freeShippingOrders = 0;
  let paidShippingOrders = 0;
  let newCustomerOrders = 0;
  let returningCustomerOrders = 0;
  let newNet = ZERO;
  let retNet = ZERO;
  let newPeriodRefunds = ZERO;
  let retPeriodRefunds = ZERO;
  let cohortRefunds = ZERO;
  let newCohortRefunds = ZERO;
  let retCohortRefunds = ZERO;
  let cohortRefundedOrders = 0;
  let lagosCourier = ZERO;
  let interstateCourier = ZERO;

  for (const r of compRows) {
    freeShippingOrders += r.free_shipping_orders;
    paidShippingOrders += r.paid_shipping_orders;
    newCustomerOrders += r.new_customer_orders;
    returningCustomerOrders += r.returning_customer_orders;
    newNet = newNet.plus(d(r.new_customer_net_before_refunds_ex_vat));
    retNet = retNet.plus(d(r.returning_customer_net_before_refunds_ex_vat));
    newPeriodRefunds = newPeriodRefunds.plus(d(r.new_customer_period_refunds_ex_vat));
    retPeriodRefunds = retPeriodRefunds.plus(d(r.returning_customer_period_refunds_ex_vat));
    cohortRefunds = cohortRefunds.plus(d(r.order_cohort_refunds_ex_vat));
    newCohortRefunds = newCohortRefunds.plus(d(r.new_customer_cohort_refunds_ex_vat));
    retCohortRefunds = retCohortRefunds.plus(d(r.returning_customer_cohort_refunds_ex_vat));
    cohortRefundedOrders += r.order_cohort_refunded_orders;
    lagosCourier = lagosCourier.plus(d(r.lagos_courier_expense));
    interstateCourier = interstateCourier.plus(d(r.interstate_courier_expense));
  }

  const netBeforeRefunds = d(pnl.grossMerchandiseSales).minus(d(pnl.discounts));
  const netMerchandiseSales = d(pnl.netMerchandiseSales);
  const newPeriodNetSales = newNet.minus(newPeriodRefunds);
  const retPeriodNetSales = retNet.minus(retPeriodRefunds);

  const newCohortNetSales = newNet.minus(newCohortRefunds);
  const retCohortNetSales = retNet.minus(retCohortRefunds);
  const totalCohortNetSales = newCohortNetSales.plus(retCohortNetSales);

  const grossAov =
    pnl.orderCount > 0 ? round2(d(pnl.grossMerchandiseSales).div(pnl.orderCount)) : ZERO;
  const netAov =
    pnl.orderCount > 0 ? round2(netMerchandiseSales.div(pnl.orderCount)) : ZERO;
  const netDelivery = d(pnl.deliveryFeeIncome).minus(
    d(pnl.operatingExpenses.fulfillmentAndCourier)
  );

  return {
    orderCount: pnl.orderCount,
    orderItemCount: pnl.orderItemCount,
    refundCount: pnl.refundCount,
    grossMerchandiseSales: pnl.grossMerchandiseSales,
    discounts: pnl.discounts,
    discountRatePct: pctOf(pnl.discounts, pnl.grossMerchandiseSales),
    merchandiseReturnsAndRefunds: pnl.merchandiseReturnsAndRefunds,
    refundDateReturnRatePct: pctOf(pnl.merchandiseReturnsAndRefunds, netBeforeRefunds),
    netMerchandiseSales: pnl.netMerchandiseSales,
    outputVatCollected: pnl.vatReconciliationMemo.outputVatCollected,
    outputVatReversed: pnl.vatReconciliationMemo.outputVatReversed,
    grossAov: toMoneyString(grossAov),
    netAov: toMoneyString(netAov),
    freeShippingOrders,
    paidShippingOrders,
    freeShippingSharePct: pctOf(freeShippingOrders, pnl.orderCount),
    deliveryFeeIncome: pnl.deliveryFeeIncome,
    fulfillmentAndCourierExpense: pnl.operatingExpenses.fulfillmentAndCourier,
    netDeliveryRecoveryOrSubsidy: toMoneyString(netDelivery),
    lagosCourierExpense: toMoneyString(lagosCourier),
    interstateCourierExpense: toMoneyString(interstateCourier),
    newCustomerOrders,
    returningCustomerOrders,
    newOrderSharePct: pctOf(newCustomerOrders, pnl.orderCount),
    returningOrderSharePct: pctOf(returningCustomerOrders, pnl.orderCount),
    newCustomerNetBeforeRefunds: toMoneyString(newNet),
    returningCustomerNetBeforeRefunds: toMoneyString(retNet),
    newCustomerPreRefundSharePct: positiveBaseSharePct(newNet, netBeforeRefunds),
    returningCustomerPreRefundSharePct: positiveBaseSharePct(retNet, netBeforeRefunds),
    newCustomerPeriodRefunds: toMoneyString(newPeriodRefunds),
    returningCustomerPeriodRefunds: toMoneyString(retPeriodRefunds),
    newCustomerPeriodNetSales: toMoneyString(newPeriodNetSales),
    returningCustomerPeriodNetSales: toMoneyString(retPeriodNetSales),
    newCustomerPeriodNetSalesSharePct: positiveBaseSharePct(newPeriodNetSales, netMerchandiseSales),
    returningCustomerPeriodNetSalesSharePct: positiveBaseSharePct(
      retPeriodNetSales,
      netMerchandiseSales
    ),
    orderCohortRefundedOrders: cohortRefundedOrders,
    orderCohortRefundsExVat: toMoneyString(cohortRefunds),
    orderCohortRefundRatePct: pctOf(cohortRefunds, netBeforeRefunds),
    newCustomerCohortRefunds: toMoneyString(newCohortRefunds),
    returningCustomerCohortRefunds: toMoneyString(retCohortRefunds),
    newCustomerCohortNetSales: toMoneyString(newCohortNetSales),
    returningCustomerCohortNetSales: toMoneyString(retCohortNetSales),
    newCustomerCohortNetSalesSharePct: positiveBaseSharePct(newCohortNetSales, totalCohortNetSales),
    returningCustomerCohortNetSalesSharePct: positiveBaseSharePct(
      retCohortNetSales,
      totalCohortNetSales
    ),
  };
}

export function buildSalesAnalyticsFromData(params: {
  context: DatasetContextInfo;
  period: ResolvedReportingPeriod;
  dailyPnlRows: readonly DailyPnlDbRow[];
  compDailyRows: readonly SalesCompDailyDbRow[];
  stateRows: readonly SalesByStateDbRow[];
}): SalesAnalyticsReport {
  const summary = computeSalesBlock({
    context: params.context,
    dailyPnlRows: params.dailyPnlRows,
    compDailyRows: params.compDailyRows,
    startDate: params.period.startDate,
    endDate: params.period.endDate,
  });

  const comparisonSummary =
    params.period.comparison.available &&
    params.period.comparison.startDate &&
    params.period.comparison.endDate
      ? computeSalesBlock({
          context: params.context,
          dailyPnlRows: params.dailyPnlRows,
          compDailyRows: params.compDailyRows,
          startDate: params.period.comparison.startDate,
          endDate: params.period.comparison.endDate,
        })
      : null;

  const trend: SalesTrendBucket[] = params.period.buckets.map((b: TimeBucket) => {
    const blk = computeSalesBlock({
      context: params.context,
      dailyPnlRows: params.dailyPnlRows,
      compDailyRows: params.compDailyRows,
      startDate: b.startDate,
      endDate: b.endDate,
    });
    return {
      key: b.key,
      label: b.label,
      isPartial: b.isPartial,
      orderCount: blk.orderCount,
      grossMerchandiseSales: blk.grossMerchandiseSales,
      discounts: blk.discounts,
      merchandiseReturnsAndRefunds: blk.merchandiseReturnsAndRefunds,
      netMerchandiseSales: blk.netMerchandiseSales,
      grossAov: blk.grossAov,
      netAov: blk.netAov,
      deliveryFeeIncome: blk.deliveryFeeIncome,
      fulfillmentAndCourierExpense: blk.fulfillmentAndCourierExpense,
      newCustomerOrders: blk.newCustomerOrders,
      returningCustomerOrders: blk.returningCustomerOrders,
      newCustomerNetBeforeRefunds: blk.newCustomerNetBeforeRefunds,
      returningCustomerNetBeforeRefunds: blk.returningCustomerNetBeforeRefunds,
      newCustomerPeriodNetSales: blk.newCustomerPeriodNetSales,
      returningCustomerPeriodNetSales: blk.returningCustomerPeriodNetSales,
      newCustomerPeriodNetSalesSharePct: blk.newCustomerPeriodNetSalesSharePct,
      returningCustomerPeriodNetSalesSharePct: blk.returningCustomerPeriodNetSalesSharePct,
    };
  });

  let lagosDeliveryIncome = ZERO;
  let interstateDeliveryIncome = ZERO;

  const regionalBreakdown: StateSalesRow[] = params.stateRows.map((sr) => {
    const netBeforeRefunds = d(sr.gross_merchandise_ex_vat).minus(d(sr.discounts_ex_vat));
    const netMerch = netBeforeRefunds.minus(d(sr.period_refunds_ex_vat));
    const delivIncome = d(sr.delivery_fee_charged_ex_vat).minus(
      d(sr.delivery_fee_refunded_ex_vat)
    );

    const isLagos = sr.shipping_state === "Lagos";
    if (isLagos) lagosDeliveryIncome = lagosDeliveryIncome.plus(delivIncome);
    else interstateDeliveryIncome = interstateDeliveryIncome.plus(delivIncome);

    return {
      shippingState: sr.shipping_state,
      orderCount: sr.order_count,
      freeShippingOrders: sr.free_shipping_orders,
      paidShippingOrders: sr.paid_shipping_orders,
      grossMerchandiseSales: toMoneyString(sr.gross_merchandise_ex_vat),
      discounts: toMoneyString(sr.discounts_ex_vat),
      netBeforeRefunds: toMoneyString(netBeforeRefunds),
      refundsInPeriod: toMoneyString(sr.period_refunds_ex_vat),
      netMerchandiseSales: toMoneyString(netMerch),
      deliveryFeeIncome: toMoneyString(delivIncome),
      directCourierExpense: isLagos ? summary.lagosCourierExpense : null,
      courierScopeNote: isLagos
        ? "Direct Lagos rider batch ledger"
        : "Combined in Interstate courier batch ledger",
    };
  });

  const orderCountDelta =
    comparisonSummary !== null ? summary.orderCount - comparisonSummary.orderCount : null;
  const orderCountDeltaPct =
    comparisonSummary !== null && comparisonSummary.orderCount > 0
      ? round2(d(orderCountDelta!).mul(100).div(comparisonSummary.orderCount)).toFixed(2)
      : null;

  return {
    period: params.period,
    customerSplitBasisNote:
      "Period Net Sales (newCustomerPeriodNetSales / returningCustomerPeriodNetSales) deducts refund_date_wat refunds classified by the original order's customer status and reconciles identically to Net Merchandise Sales in the P&L. Order-Cohort Net Sales deducts all lifetime refunds linked to orders placed within the period regardless of refund date, matching orderCohortRefundsExVat.",
    summary,
    comparisonSummary,
    kpisWithComparison: {
      netMerchandiseSales: computeMetricDelta(
        summary.netMerchandiseSales,
        comparisonSummary?.netMerchandiseSales ?? null
      ),
      grossMerchandiseSales: computeMetricDelta(
        summary.grossMerchandiseSales,
        comparisonSummary?.grossMerchandiseSales ?? null
      ),
      discounts: computeMetricDelta(summary.discounts, comparisonSummary?.discounts ?? null),
      merchandiseReturnsAndRefunds: computeMetricDelta(
        summary.merchandiseReturnsAndRefunds,
        comparisonSummary?.merchandiseReturnsAndRefunds ?? null
      ),
      orderCount: {
        current: summary.orderCount,
        previous: comparisonSummary?.orderCount ?? null,
        delta: orderCountDelta,
        deltaPct: orderCountDeltaPct,
      },
      grossAov: computeMetricDelta(summary.grossAov, comparisonSummary?.grossAov ?? null),
      netAov: computeMetricDelta(summary.netAov, comparisonSummary?.netAov ?? null),
      deliveryFeeIncome: computeMetricDelta(
        summary.deliveryFeeIncome,
        comparisonSummary?.deliveryFeeIncome ?? null
      ),
      fulfillmentAndCourierExpense: computeMetricDelta(
        summary.fulfillmentAndCourierExpense,
        comparisonSummary?.fulfillmentAndCourierExpense ?? null
      ),
      netDeliveryRecoveryOrSubsidy: computeMetricDelta(
        summary.netDeliveryRecoveryOrSubsidy,
        comparisonSummary?.netDeliveryRecoveryOrSubsidy ?? null
      ),
    },
    trend,
    regionalBreakdown,
    courierZoneComparison: {
      lagos: {
        deliveryFeeIncome: toMoneyString(lagosDeliveryIncome),
        courierExpense: summary.lagosCourierExpense,
        netRecoveryOrSubsidy: toMoneyString(
          lagosDeliveryIncome.minus(d(summary.lagosCourierExpense))
        ),
      },
      interstate: {
        deliveryFeeIncome: toMoneyString(interstateDeliveryIncome),
        courierExpense: summary.interstateCourierExpense,
        netRecoveryOrSubsidy: toMoneyString(
          interstateDeliveryIncome.minus(d(summary.interstateCourierExpense))
        ),
      },
      note: "Courier expenses are settled by Lagos vs. Interstate zone batches; individual non-Lagos states share the Interstate batch total.",
    },
  };
}

export async function getSalesAnalyticsReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  granularity?: TimeGranularity;
  compareMode?: CompareMode;
  context?: DatasetContextInfo;
}): Promise<SalesAnalyticsReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const period = resolveReportingPeriod({
    bounds: { earliestDate: context.earliestDate, asOfDate: context.asOfDate },
    preset: params?.preset,
    startDate: params?.startDate,
    endDate: params?.endDate,
    granularity: params?.granularity,
    compareMode: params?.compareMode,
  });

  const minDate =
    period.comparison.available &&
    period.comparison.startDate &&
    period.comparison.startDate < period.startDate
      ? period.comparison.startDate
      : period.startDate;
  const maxDate =
    period.comparison.available &&
    period.comparison.endDate &&
    period.comparison.endDate > period.endDate
      ? period.comparison.endDate
      : period.endDate;

  const [dailyPnlRows, compDailyRows, stateRows] = await Promise.all([
    fetchDailyPnlSeries(context.earliestDate, maxDate),
    fetchSalesCompositionDaily(minDate, maxDate),
    fetchSalesByState(period.startDate, period.endDate),
  ]);

  return buildSalesAnalyticsFromData({
    context,
    period,
    dailyPnlRows,
    compDailyRows,
    stateRows,
  });
}

export interface OrdersDrilldownPage {
  totalCount: number;
  limit: number;
  offset: number;
  rows: SalesOrderPageDbRow[];
}

export async function getOrdersDrilldownPage(params: {
  startDate: string;
  endDate: string;
  status?: string | null;
  channelSlug?: string | null;
  state?: string | null;
  customerType?: "new" | "returning" | null;
  shippingType?: "free" | "paid" | null;
  search?: string | null;
  sortBy?: SalesOrderSortKey | null;
  limit?: number;
  offset?: number;
}): Promise<OrdersDrilldownPage> {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);
  const rows = await fetchSalesOrdersPage({ ...params, limit, offset });
  const totalCount =
    rows.length > 0
      ? rows[0]!.total_count
      : offset > 0
        ? await fetchSalesOrdersCount({
            startDate: params.startDate,
            endDate: params.endDate,
            status: params.status,
            channelSlug: params.channelSlug,
            state: params.state,
            customerType: params.customerType,
            shippingType: params.shippingType,
            search: params.search,
          })
        : 0;
  return {
    totalCount,
    limit,
    offset,
    rows,
  };
}
