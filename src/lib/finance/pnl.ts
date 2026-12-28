import type Decimal from "decimal.js";
import {
  fetchDatasetContext,
  fetchDailyPnlSeries,
  type DailyPnlDbRow,
  type DatasetContextInfo,
} from "../db/queries/reporting";
import {
  resolveReportingPeriod,
  resolveTrailing12MonthWindow,
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
  type TimeGranularity,
} from "./period";
import { d, pctOf, round2, toMoneyString, ZERO } from "./precision";
import {
  allocateKoboBySignedWeights,
  annualizeRevenue,
  decimalToKoboBigInt,
  illustrativeTaxCalculator,
  koboBigIntToDecimal,
  slicePeriodByTaxProfiles,
  type TaxEstimationOutput,
  type TaxProfileRecord,
} from "./vat-and-tax";

export interface MetricDelta {
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
}

export interface PnlOperatingExpensesBlock {
  marketingAndAdvertising: string;
  fulfillmentAndCourier: string;
  paymentProcessingFees: string;
  payrollAndOperations: string;
  rentAndUtilities: string;
  softwareAndPlatform: string;
  inventoryWriteoffs: string;
  totalOperatingExpenses: string;
}

export interface PnlVatMemo {
  outputVatCollected: string;
  outputVatReversed: string;
  recoverableInputVatInventory: string;
  recoverableInputVatExpensesAndMarketing: string;
  totalRecoverableInputVat: string;
  illustrativeNetVatPosition: string;
  nonRecoverableVatIncludedInCosts: string;
  disclosure: string;
}

export interface PnlStatementBlock {
  startDate: string;
  endDate: string;
  orderCount: number;
  orderItemCount: number;
  refundCount: number;
  grossMerchandiseSales: string;
  discounts: string;
  merchandiseReturnsAndRefunds: string;
  netMerchandiseSales: string;
  cogs: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  deliveryFeeIncome: string;
  operatingExpenses: PnlOperatingExpensesBlock;
  operatingProfitEbit: string;
  totalOperatingRevenue: string;
  operatingMarginPct: string;
  otherNonOperatingIncome: string;
  financeCosts: string;
  profitBeforeTax: string;
  illustrativeCorporateIncomeTax: string;
  illustrativeTertiaryEducationTax: string;
  illustrativeDevelopmentLevy: string;
  illustrativeTaxProvisions: string;
  netProfitAfterTax: string;
  netMarginPct: string;
  taxBreakdownByRegime: Array<
    TaxEstimationOutput & {
      sliceStart: string;
      sliceEnd: string;
      slicePbt: string;
      sliceAnnualizedOperatingTurnover: string;
    }
  >;
  vatReconciliationMemo: PnlVatMemo;
}

export interface PnlBucketColumn extends PnlStatementBlock {
  key: string;
  label: string;
  isPartial: boolean;
  annualizedOperatingTurnover: string;
  taxAllocationBasis: "allocated_from_period_regime";
  taxLabel: string;
  taxAllocationNote: string;
}

export interface PnlLineVariance {
  lineKey: string;
  label: string;
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
}

export interface ProfitAndLossReport {
  datasetContext: {
    businessName: string;
    currencyCode: string;
    timezone: string;
    earliestDate: string;
    asOfDate: string;
    assumedFixedAssetsValue: string;
    seedVersion: string;
  };
  period: ResolvedReportingPeriod;
  annualizedOperatingTurnover: string;
  summary: PnlStatementBlock;
  comparisonSummary: PnlStatementBlock | null;
  variances: PnlLineVariance[];
  columns: PnlBucketColumn[];
  disclosures: {
    taxMethodology: string;
    taxAllocationMethodology: string;
    vatMethodology: string;
  };
}

export const VAT_MEMO_DISCLOSURE =
  "Illustrative Net VAT Position is a simplified period reconciliation (Output VAT Collected - Output VAT Reversed - Recoverable Input VAT), not a final statutory VAT payable balance; opening VAT credits, payments, and tax-account adjustments are outside v1 scope.";

export const TAX_ESTIMATE_DISCLOSURE =
  "Illustrative management P&L and simplified tax estimation prepared from synthetic operational records. Accounting Profit Before Tax is not equivalent to statutory assessable profit for CIT, TET, or Development Levy; this report is not statutory tax compliance or a tax filing.";

export const TAX_ALLOCATION_DISCLOSURE =
  "Authoritative illustrative taxes (CIT, TET, Development Levy) are calculated at the reporting-period level per effective-dated tax-regime slice using max(0, slice PBT) and allocated across columns (daily, weekly, monthly, quarterly) strictly in proportion to each column's signed contribution to that regime slice's PBT with largest-remainder kobo rounding. Negative allocated tax in a loss-making bucket is an analytical tax-base offset within the period, not an actual statutory refund or credit.";

export function computeMetricDelta(
  currentVal: string | Decimal,
  previousVal: string | Decimal | null
): MetricDelta {
  const cur = d(currentVal);
  if (previousVal === null) {
    return {
      current: toMoneyString(cur),
      previous: null,
      deltaAmount: null,
      deltaPct: null,
    };
  }
  const prev = d(previousVal);
  const delta = cur.minus(prev);
  const deltaPct = prev.isZero()
    ? null
    : round2(delta.mul(100).div(prev.abs())).toFixed(2);
  return {
    current: toMoneyString(cur),
    previous: toMoneyString(prev),
    deltaAmount: toMoneyString(delta),
    deltaPct,
  };
}

function sumRawDailyRows(rows: readonly DailyPnlDbRow[]) {
  let orderCount = 0;
  let orderItemCount = 0;
  let refundCount = 0;

  let grossMerch = ZERO;
  let discounts = ZERO;
  let merchRefunds = ZERO;
  let grossCogs = ZERO;
  let cogsReversed = ZERO;
  let deliveryCharged = ZERO;
  let deliveryRefunded = ZERO;
  let gatewayCharged = ZERO;
  let gatewayReversed = ZERO;
  let opexMarketing = ZERO;
  let opexFulfillment = ZERO;
  let opexPayroll = ZERO;
  let opexRent = ZERO;
  let opexSoftware = ZERO;
  let opexWriteoff = ZERO;
  let otherIncome = ZERO;
  let financeCosts = ZERO;
  let outputVatCollected = ZERO;
  let outputVatReversed = ZERO;
  let recVatInventory = ZERO;
  let recVatExpenses = ZERO;
  let nonRecVatCosts = ZERO;

  for (const r of rows) {
    orderCount += r.order_count;
    orderItemCount += r.order_item_count;
    refundCount += r.refund_count;
    grossMerch = grossMerch.plus(d(r.gross_merchandise_ex_vat));
    discounts = discounts.plus(d(r.discounts_ex_vat));
    merchRefunds = merchRefunds.plus(d(r.merchandise_refunds_ex_vat));
    grossCogs = grossCogs.plus(d(r.gross_cogs));
    cogsReversed = cogsReversed.plus(d(r.cogs_reversed_restocked));
    deliveryCharged = deliveryCharged.plus(d(r.delivery_fee_ex_vat));
    deliveryRefunded = deliveryRefunded.plus(d(r.delivery_fee_refund_ex_vat));
    gatewayCharged = gatewayCharged.plus(d(r.payment_gateway_fee));
    gatewayReversed = gatewayReversed.plus(d(r.payment_fee_reversed));
    opexMarketing = opexMarketing.plus(d(r.opex_marketing));
    opexFulfillment = opexFulfillment.plus(d(r.opex_fulfillment));
    opexPayroll = opexPayroll.plus(d(r.opex_payroll));
    opexRent = opexRent.plus(d(r.opex_rent));
    opexSoftware = opexSoftware.plus(d(r.opex_software));
    opexWriteoff = opexWriteoff.plus(d(r.opex_writeoff));
    otherIncome = otherIncome.plus(d(r.other_non_operating_income));
    financeCosts = financeCosts.plus(d(r.finance_costs));
    outputVatCollected = outputVatCollected.plus(d(r.output_vat_collected));
    outputVatReversed = outputVatReversed.plus(d(r.output_vat_reversed));
    recVatInventory = recVatInventory.plus(d(r.recoverable_input_vat_inventory));
    recVatExpenses = recVatExpenses.plus(d(r.recoverable_input_vat_expenses));
    nonRecVatCosts = nonRecVatCosts.plus(d(r.non_recoverable_vat_costs));
  }

  const netMerchSales = grossMerch.minus(discounts).minus(merchRefunds);
  const cogs = grossCogs.minus(cogsReversed);
  const merchGrossProfit = netMerchSales.minus(cogs);
  const deliveryFeeIncome = deliveryCharged.minus(deliveryRefunded);
  const opexPayment = gatewayCharged.minus(gatewayReversed);

  const totalOperatingExpenses = opexMarketing
    .plus(opexFulfillment)
    .plus(opexPayment)
    .plus(opexPayroll)
    .plus(opexRent)
    .plus(opexSoftware)
    .plus(opexWriteoff);

  const ebit = merchGrossProfit.plus(deliveryFeeIncome).minus(totalOperatingExpenses);
  const totalOperatingRevenue = netMerchSales.plus(deliveryFeeIncome);
  const pbt = ebit.plus(otherIncome).minus(financeCosts);

  const totalRecInputVat = recVatInventory.plus(recVatExpenses);
  const netVatPosition = outputVatCollected.minus(outputVatReversed).minus(totalRecInputVat);

  return {
    orderCount,
    orderItemCount,
    refundCount,
    grossMerch,
    discounts,
    merchRefunds,
    netMerchSales,
    cogs,
    merchGrossProfit,
    deliveryFeeIncome,
    opexMarketing,
    opexFulfillment,
    opexPayment,
    opexPayroll,
    opexRent,
    opexSoftware,
    opexWriteoff,
    totalOperatingExpenses,
    ebit,
    totalOperatingRevenue,
    otherIncome,
    financeCosts,
    pbt,
    outputVatCollected,
    outputVatReversed,
    recVatInventory,
    recVatExpenses,
    totalRecInputVat,
    netVatPosition,
    nonRecVatCosts,
  };
}

function assembleStatementBlock(params: {
  startDate: string;
  endDate: string;
  sums: ReturnType<typeof sumRawDailyRows>;
  totalCit: Decimal;
  totalTet: Decimal;
  totalDevLevy: Decimal;
  taxBreakdownByRegime: PnlStatementBlock["taxBreakdownByRegime"];
}): PnlStatementBlock {
  const { sums, totalCit, totalTet, totalDevLevy } = params;
  const totalTax = totalCit.plus(totalTet).plus(totalDevLevy);
  const netProfitAfterTax = sums.pbt.minus(totalTax);

  return {
    startDate: params.startDate,
    endDate: params.endDate,
    orderCount: sums.orderCount,
    orderItemCount: sums.orderItemCount,
    refundCount: sums.refundCount,
    grossMerchandiseSales: toMoneyString(sums.grossMerch),
    discounts: toMoneyString(sums.discounts),
    merchandiseReturnsAndRefunds: toMoneyString(sums.merchRefunds),
    netMerchandiseSales: toMoneyString(sums.netMerchSales),
    cogs: toMoneyString(sums.cogs),
    merchandiseGrossProfit: toMoneyString(sums.merchGrossProfit),
    merchandiseGrossMarginPct: pctOf(sums.merchGrossProfit, sums.netMerchSales),
    deliveryFeeIncome: toMoneyString(sums.deliveryFeeIncome),
    operatingExpenses: {
      marketingAndAdvertising: toMoneyString(sums.opexMarketing),
      fulfillmentAndCourier: toMoneyString(sums.opexFulfillment),
      paymentProcessingFees: toMoneyString(sums.opexPayment),
      payrollAndOperations: toMoneyString(sums.opexPayroll),
      rentAndUtilities: toMoneyString(sums.opexRent),
      softwareAndPlatform: toMoneyString(sums.opexSoftware),
      inventoryWriteoffs: toMoneyString(sums.opexWriteoff),
      totalOperatingExpenses: toMoneyString(sums.totalOperatingExpenses),
    },
    operatingProfitEbit: toMoneyString(sums.ebit),
    totalOperatingRevenue: toMoneyString(sums.totalOperatingRevenue),
    operatingMarginPct: pctOf(sums.ebit, sums.totalOperatingRevenue),
    otherNonOperatingIncome: toMoneyString(sums.otherIncome),
    financeCosts: toMoneyString(sums.financeCosts),
    profitBeforeTax: toMoneyString(sums.pbt),
    illustrativeCorporateIncomeTax: toMoneyString(totalCit),
    illustrativeTertiaryEducationTax: toMoneyString(totalTet),
    illustrativeDevelopmentLevy: toMoneyString(totalDevLevy),
    illustrativeTaxProvisions: toMoneyString(totalTax),
    netProfitAfterTax: toMoneyString(netProfitAfterTax),
    netMarginPct: pctOf(netProfitAfterTax, sums.totalOperatingRevenue),
    taxBreakdownByRegime: params.taxBreakdownByRegime,
    vatReconciliationMemo: {
      outputVatCollected: toMoneyString(sums.outputVatCollected),
      outputVatReversed: toMoneyString(sums.outputVatReversed),
      recoverableInputVatInventory: toMoneyString(sums.recVatInventory),
      recoverableInputVatExpensesAndMarketing: toMoneyString(sums.recVatExpenses),
      totalRecoverableInputVat: toMoneyString(sums.totalRecInputVat),
      illustrativeNetVatPosition: toMoneyString(sums.netVatPosition),
      nonRecoverableVatIncludedInCosts: toMoneyString(sums.nonRecVatCosts),
      disclosure: VAT_MEMO_DISCLOSURE,
    },
  };
}

export function buildPnlBlockFromDailyRows(params: {
  dailyRows: readonly DailyPnlDbRow[];
  startDate: string;
  endDate: string;
  taxProfiles: readonly TaxProfileRecord[];
  assumedFixedAssetsValue: string;
  earliestDate?: string;
  annualizedOperatingTurnover?: Decimal;
  asOfDate?: string;
}): PnlStatementBlock {
  const inRangeRows = params.dailyRows.filter(
    (r) => r.report_date >= params.startDate && r.report_date <= params.endDate
  );
  const sums = sumRawDailyRows(inRangeRows);

  const profileSlices = slicePeriodByTaxProfiles(
    params.startDate,
    params.endDate,
    params.taxProfiles
  );

  const taxBreakdownByRegime: PnlStatementBlock["taxBreakdownByRegime"] = [];
  let totalCit = ZERO;
  let totalTet = ZERO;
  let totalDevLevy = ZERO;

  for (const { taxProfile: profile, sliceStart, sliceEnd } of profileSlices) {
    const sliceRows =
      sliceStart === params.startDate && sliceEnd === params.endDate
        ? inRangeRows
        : inRangeRows.filter(
            (r) => r.report_date >= sliceStart && r.report_date <= sliceEnd
          );
    const sliceSums =
      sliceRows === inRangeRows ? sums : sumRawDailyRows(sliceRows);

    // Anchor each regime slice's annualized turnover to its own sliceEnd rather than report endDate
    // so earlier historical regimes are never classified using subsequent-period turnover.
    const sliceAnnualized =
      params.earliestDate !== undefined
        ? computeAnnualizedOperatingTurnover(params.dailyRows, sliceEnd, params.earliestDate)
        : (params.annualizedOperatingTurnover ??
          computeAnnualizedOperatingTurnover(params.dailyRows, sliceEnd, sliceStart));

    const est = illustrativeTaxCalculator.estimate({
      periodStart: sliceStart,
      periodEnd: sliceEnd,
      accountingPbt: sliceSums.pbt,
      annualizedOperatingTurnover: sliceAnnualized,
      assumedFixedAssetsValue: params.assumedFixedAssetsValue,
      taxProfile: profile,
    });

    totalCit = totalCit.plus(d(est.illustrativeCorporateIncomeTax));
    totalTet = totalTet.plus(d(est.illustrativeTertiaryEducationTax));
    totalDevLevy = totalDevLevy.plus(d(est.illustrativeDevelopmentLevy));

    taxBreakdownByRegime.push({
      ...est,
      sliceStart,
      sliceEnd,
      slicePbt: toMoneyString(sliceSums.pbt),
      sliceAnnualizedOperatingTurnover: toMoneyString(sliceAnnualized),
    });
  }

  return assembleStatementBlock({
    startDate: params.startDate,
    endDate: params.endDate,
    sums,
    totalCit,
    totalTet,
    totalDevLevy,
    taxBreakdownByRegime,
  });
}

export function computeAnnualizedOperatingTurnover(
  allDailyRows: readonly DailyPnlDbRow[],
  anchorEndDate: string,
  earliestDate: string
): Decimal {
  const { windowStart, daysCovered } = resolveTrailing12MonthWindow(anchorEndDate, earliestDate);
  const rows = allDailyRows.filter(
    (r) => r.report_date >= windowStart && r.report_date <= anchorEndDate
  );
  const sums = sumRawDailyRows(rows);
  return annualizeRevenue(sums.totalOperatingRevenue, daysCovered);
}

export function buildPnlLineVariances(
  current: PnlStatementBlock,
  previous: PnlStatementBlock | null
): PnlLineVariance[] {
  const rows: Array<{ lineKey: string; label: string; cur: string; prev: string | null }> = [
    {
      lineKey: "gross_merchandise_sales",
      label: "Gross Merchandise Sales",
      cur: current.grossMerchandiseSales,
      prev: previous?.grossMerchandiseSales ?? null,
    },
    {
      lineKey: "discounts",
      label: "Discounts",
      cur: current.discounts,
      prev: previous?.discounts ?? null,
    },
    {
      lineKey: "merchandise_returns_and_refunds",
      label: "Merchandise Returns and Refunds",
      cur: current.merchandiseReturnsAndRefunds,
      prev: previous?.merchandiseReturnsAndRefunds ?? null,
    },
    {
      lineKey: "net_merchandise_sales",
      label: "Net Merchandise Sales",
      cur: current.netMerchandiseSales,
      prev: previous?.netMerchandiseSales ?? null,
    },
    {
      lineKey: "cogs",
      label: "Cost of Goods Sold (COGS)",
      cur: current.cogs,
      prev: previous?.cogs ?? null,
    },
    {
      lineKey: "merchandise_gross_profit",
      label: "Merchandise Gross Profit",
      cur: current.merchandiseGrossProfit,
      prev: previous?.merchandiseGrossProfit ?? null,
    },
    {
      lineKey: "delivery_fee_income",
      label: "Delivery Fee Income",
      cur: current.deliveryFeeIncome,
      prev: previous?.deliveryFeeIncome ?? null,
    },
    {
      lineKey: "total_operating_revenue",
      label: "Total Operating Revenue",
      cur: current.totalOperatingRevenue,
      prev: previous?.totalOperatingRevenue ?? null,
    },
    {
      lineKey: "opex_marketing",
      label: "Marketing and Advertising",
      cur: current.operatingExpenses.marketingAndAdvertising,
      prev: previous?.operatingExpenses.marketingAndAdvertising ?? null,
    },
    {
      lineKey: "opex_fulfillment",
      label: "Fulfillment and Courier",
      cur: current.operatingExpenses.fulfillmentAndCourier,
      prev: previous?.operatingExpenses.fulfillmentAndCourier ?? null,
    },
    {
      lineKey: "opex_payment",
      label: "Payment Processing Fees",
      cur: current.operatingExpenses.paymentProcessingFees,
      prev: previous?.operatingExpenses.paymentProcessingFees ?? null,
    },
    {
      lineKey: "opex_payroll",
      label: "Payroll and Operations",
      cur: current.operatingExpenses.payrollAndOperations,
      prev: previous?.operatingExpenses.payrollAndOperations ?? null,
    },
    {
      lineKey: "opex_rent",
      label: "Rent and Utilities",
      cur: current.operatingExpenses.rentAndUtilities,
      prev: previous?.operatingExpenses.rentAndUtilities ?? null,
    },
    {
      lineKey: "opex_software",
      label: "Software and Platform",
      cur: current.operatingExpenses.softwareAndPlatform,
      prev: previous?.operatingExpenses.softwareAndPlatform ?? null,
    },
    {
      lineKey: "opex_writeoff",
      label: "Inventory Write-offs",
      cur: current.operatingExpenses.inventoryWriteoffs,
      prev: previous?.operatingExpenses.inventoryWriteoffs ?? null,
    },
    {
      lineKey: "total_operating_expenses",
      label: "Total Operating Expenses",
      cur: current.operatingExpenses.totalOperatingExpenses,
      prev: previous?.operatingExpenses.totalOperatingExpenses ?? null,
    },
    {
      lineKey: "operating_profit_ebit",
      label: "Operating Profit (EBIT)",
      cur: current.operatingProfitEbit,
      prev: previous?.operatingProfitEbit ?? null,
    },
    {
      lineKey: "other_non_operating_income",
      label: "Other Non-operating Income",
      cur: current.otherNonOperatingIncome,
      prev: previous?.otherNonOperatingIncome ?? null,
    },
    {
      lineKey: "finance_costs",
      label: "Finance Costs",
      cur: current.financeCosts,
      prev: previous?.financeCosts ?? null,
    },
    {
      lineKey: "profit_before_tax",
      label: "Profit Before Tax (PBT)",
      cur: current.profitBeforeTax,
      prev: previous?.profitBeforeTax ?? null,
    },
    {
      lineKey: "illustrative_tax_provisions",
      label: "Illustrative Tax Provisions (Estimated)",
      cur: current.illustrativeTaxProvisions,
      prev: previous?.illustrativeTaxProvisions ?? null,
    },
    {
      lineKey: "net_profit_after_tax",
      label: "Net Profit After Tax",
      cur: current.netProfitAfterTax,
      prev: previous?.netProfitAfterTax ?? null,
    },
  ];

  return rows.map((row) => ({
    lineKey: row.lineKey,
    label: row.label,
    ...computeMetricDelta(row.cur, row.prev),
  }));
}

function allocateColumnsFromSummaryTax(params: {
  context: DatasetContextInfo;
  period: ResolvedReportingPeriod;
  dailyRows: readonly DailyPnlDbRow[];
  summary: PnlStatementBlock;
}): PnlBucketColumn[] {
  const { context, period, dailyRows, summary } = params;
  const buckets = period.buckets;
  if (buckets.length === 0) {
    return [];
  }

  const colData = buckets.map((b) => {
    const colRows = dailyRows.filter(
      (r) => r.report_date >= b.startDate && r.report_date <= b.endDate
    );
    const sums = sumRawDailyRows(colRows);
    const annualized = computeAnnualizedOperatingTurnover(
      dailyRows,
      b.endDate,
      context.earliestDate
    );
    return {
      bucket: b,
      rows: colRows,
      sums,
      annualized: toMoneyString(annualized),
      citKobo: 0n,
      tetKobo: 0n,
      devLevyKobo: 0n,
      regimes: [] as PnlStatementBlock["taxBreakdownByRegime"],
    };
  });

  // Allocate each summary regime slice independently across columns by signed PBT share
  for (const summarySlice of summary.taxBreakdownByRegime) {
    const intersections = colData.map((cd) => {
      const subStart =
        cd.bucket.startDate > summarySlice.sliceStart
          ? cd.bucket.startDate
          : summarySlice.sliceStart;
      const subEnd =
        cd.bucket.endDate < summarySlice.sliceEnd
          ? cd.bucket.endDate
          : summarySlice.sliceEnd;

      if (subStart > subEnd) {
        return { intersects: false as const, sliceStart: subStart, sliceEnd: subEnd, pbt: ZERO };
      }
      const subRows =
        subStart === cd.bucket.startDate && subEnd === cd.bucket.endDate
          ? cd.rows
          : cd.rows.filter((r) => r.report_date >= subStart && r.report_date <= subEnd);
      const subSums = subRows === cd.rows ? cd.sums : sumRawDailyRows(subRows);
      return { intersects: true as const, sliceStart: subStart, sliceEnd: subEnd, pbt: subSums.pbt };
    });

    const weightsKobo = intersections.map((it) =>
      it.intersects ? decimalToKoboBigInt(it.pbt) : 0n
    );
    const citAllocs = allocateKoboBySignedWeights(
      decimalToKoboBigInt(d(summarySlice.illustrativeCorporateIncomeTax)),
      weightsKobo
    );
    const tetAllocs = allocateKoboBySignedWeights(
      decimalToKoboBigInt(d(summarySlice.illustrativeTertiaryEducationTax)),
      weightsKobo
    );
    const devAllocs = allocateKoboBySignedWeights(
      decimalToKoboBigInt(d(summarySlice.illustrativeDevelopmentLevy)),
      weightsKobo
    );

    const allocationDisclaimer =
      `${summarySlice.disclaimer} Column figure is an allocated illustrative tax based on signed contribution to the ${summarySlice.sliceStart} to ${summarySlice.sliceEnd} period regime PBT, not a standalone daily/weekly statutory tax liability or refund.`;

    for (let i = 0; i < colData.length; i += 1) {
      const inter = intersections[i]!;
      if (!inter.intersects) continue;

      const cKobo = citAllocs[i] ?? 0n;
      const tKobo = tetAllocs[i] ?? 0n;
      const dKobo = devAllocs[i] ?? 0n;
      const col = colData[i]!;

      col.citKobo += cKobo;
      col.tetKobo += tKobo;
      col.devLevyKobo += dKobo;

      const sliceTotalKobo = cKobo + tKobo + dKobo;
      col.regimes.push({
        isIllustrativeEstimate: true,
        regimeCode: summarySlice.regimeCode,
        profileName: summarySlice.profileName,
        turnoverTier: summarySlice.turnoverTier,
        illustrativeCorporateIncomeTax: toMoneyString(koboBigIntToDecimal(cKobo)),
        illustrativeTertiaryEducationTax: toMoneyString(koboBigIntToDecimal(tKobo)),
        illustrativeDevelopmentLevy: toMoneyString(koboBigIntToDecimal(dKobo)),
        illustrativeTotalTaxProvision: toMoneyString(koboBigIntToDecimal(sliceTotalKobo)),
        methodologyNotes: summarySlice.methodologyNotes,
        disclaimer: allocationDisclaimer,
        sliceStart: inter.sliceStart,
        sliceEnd: inter.sliceEnd,
        slicePbt: toMoneyString(inter.pbt),
        sliceAnnualizedOperatingTurnover: summarySlice.sliceAnnualizedOperatingTurnover,
      });
    }
  }

  const isSubMonthly = period.granularity === "daily" || period.granularity === "weekly";
  const taxLabel = isSubMonthly
    ? "Allocated Illustrative Tax (Estimated)"
    : "Allocated Illustrative Tax (Period-Reconciled)";
  const taxAllocationNote = isSubMonthly
    ? "Allocated illustrative tax prorated from reporting-period regime slice PBT; negative values indicate analytical loss-offset allocation within the period, not a statutory daily/weekly tax refund."
    : "Allocated illustrative tax prorated from reporting-period regime slice PBT so columns reconcile exactly to the period summary.";

  return colData.map((cd) => ({
    key: cd.bucket.key,
    label: cd.bucket.label,
    isPartial: cd.bucket.isPartial,
    annualizedOperatingTurnover: cd.annualized,
    taxAllocationBasis: "allocated_from_period_regime",
    taxLabel,
    taxAllocationNote,
    ...assembleStatementBlock({
      startDate: cd.bucket.startDate,
      endDate: cd.bucket.endDate,
      sums: cd.sums,
      totalCit: koboBigIntToDecimal(cd.citKobo),
      totalTet: koboBigIntToDecimal(cd.tetKobo),
      totalDevLevy: koboBigIntToDecimal(cd.devLevyKobo),
      taxBreakdownByRegime: cd.regimes,
    }),
  }));
}

export function buildProfitAndLossFromData(params: {
  context: DatasetContextInfo;
  period: ResolvedReportingPeriod;
  dailyRows: readonly DailyPnlDbRow[];
}): ProfitAndLossReport {
  const { context, period, dailyRows } = params;
  const currentAnnualized = computeAnnualizedOperatingTurnover(
    dailyRows,
    period.endDate,
    context.earliestDate
  );

  const summary = buildPnlBlockFromDailyRows({
    dailyRows,
    startDate: period.startDate,
    endDate: period.endDate,
    taxProfiles: context.taxProfiles,
    assumedFixedAssetsValue: context.assumedFixedAssetsValue,
    earliestDate: context.earliestDate,
    annualizedOperatingTurnover: currentAnnualized,
    asOfDate: context.asOfDate,
  });

  let comparisonSummary: PnlStatementBlock | null = null;
  if (period.comparison.available && period.comparison.startDate && period.comparison.endDate) {
    const compAnnualized = computeAnnualizedOperatingTurnover(
      dailyRows,
      period.comparison.endDate,
      context.earliestDate
    );
    comparisonSummary = buildPnlBlockFromDailyRows({
      dailyRows,
      startDate: period.comparison.startDate,
      endDate: period.comparison.endDate,
      taxProfiles: context.taxProfiles,
      assumedFixedAssetsValue: context.assumedFixedAssetsValue,
      earliestDate: context.earliestDate,
      annualizedOperatingTurnover: compAnnualized,
      asOfDate: context.asOfDate,
    });
  }

  const columns = allocateColumnsFromSummaryTax({
    context,
    period,
    dailyRows,
    summary,
  });

  return {
    datasetContext: {
      businessName: context.businessName,
      currencyCode: context.currencyCode,
      timezone: context.timezone,
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
      assumedFixedAssetsValue: context.assumedFixedAssetsValue,
      seedVersion: context.seedVersion,
    },
    period,
    annualizedOperatingTurnover: toMoneyString(currentAnnualized),
    summary,
    comparisonSummary,
    variances: buildPnlLineVariances(summary, comparisonSummary),
    columns,
    disclosures: {
      taxMethodology: TAX_ESTIMATE_DISCLOSURE,
      taxAllocationMethodology: TAX_ALLOCATION_DISCLOSURE,
      vatMethodology: VAT_MEMO_DISCLOSURE,
    },
  };
}

export function computeRequiredPnlFetchBounds(
  period: ResolvedReportingPeriod,
  context: Pick<DatasetContextInfo, "earliestDate" | "taxProfiles">
): { fetchStartDate: string; fetchEndDate: string } {
  const candidates: string[] = [
    period.startDate,
    period.comparison.startDate ?? period.startDate,
    resolveTrailing12MonthWindow(period.endDate, context.earliestDate).windowStart,
    resolveTrailing12MonthWindow(
      period.buckets[0]?.endDate ?? period.startDate,
      context.earliestDate
    ).windowStart,
  ];

  // Include every regime slice's trailing-12m lookback across current and comparison windows
  for (const slice of slicePeriodByTaxProfiles(
    period.startDate,
    period.endDate,
    context.taxProfiles
  )) {
    candidates.push(
      resolveTrailing12MonthWindow(slice.sliceEnd, context.earliestDate).windowStart
    );
  }

  if (period.comparison.available && period.comparison.startDate && period.comparison.endDate) {
    candidates.push(
      resolveTrailing12MonthWindow(period.comparison.endDate, context.earliestDate).windowStart
    );
    for (const compSlice of slicePeriodByTaxProfiles(
      period.comparison.startDate,
      period.comparison.endDate,
      context.taxProfiles
    )) {
      candidates.push(
        resolveTrailing12MonthWindow(compSlice.sliceEnd, context.earliestDate).windowStart
      );
    }
  }

  const minNeeded = candidates.reduce((min, cur) => (cur < min ? cur : min));
  const fetchStartDate = minNeeded < context.earliestDate ? context.earliestDate : minNeeded;
  const fetchEndDate =
    period.comparison.endDate && period.comparison.endDate > period.endDate
      ? period.comparison.endDate
      : period.endDate;

  return { fetchStartDate, fetchEndDate };
}

/**
 * Canonical server-side P&L service powered by Supabase read-only RPCs and decimal.js.
 */
export async function getProfitAndLossReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  granularity?: TimeGranularity;
  compareMode?: CompareMode;
  context?: DatasetContextInfo;
}): Promise<ProfitAndLossReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const period = resolveReportingPeriod({
    bounds: { earliestDate: context.earliestDate, asOfDate: context.asOfDate },
    preset: params?.preset,
    startDate: params?.startDate,
    endDate: params?.endDate,
    granularity: params?.granularity,
    compareMode: params?.compareMode,
  });

  const { fetchStartDate, fetchEndDate } = computeRequiredPnlFetchBounds(period, context);
  const dailyRows = await fetchDailyPnlSeries(fetchStartDate, fetchEndDate);

  return buildProfitAndLossFromData({ context, period, dailyRows });
}
