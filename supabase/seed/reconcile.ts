import type Decimal from "decimal.js";
import { resolveTrailing12MonthWindow } from "../../src/lib/finance/period";
import { d, round2, toMoneyString, ZERO } from "../../src/lib/finance/precision";
import {
  annualizeRevenue,
  illustrativeTaxCalculator,
  slicePeriodByTaxProfiles,
  type TaxEstimationOutput,
} from "../../src/lib/finance/vat-and-tax";
import type { GeneratedDataset } from "./generate-dataset";

export interface PeriodPnlSummary {
  periodLabel: string;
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
  operatingExpenses: {
    marketingAndAdvertising: string;
    fulfillmentAndCourier: string;
    paymentProcessingFees: string;
    payrollAndOperations: string;
    rentAndUtilities: string;
    softwareAndPlatform: string;
    inventoryWriteoffs: string;
    totalOperatingExpenses: string;
  };
  operatingProfitEbit: string;
  totalOperatingRevenue: string;
  operatingMarginPct: string;
  otherNonOperatingIncome: string;
  financeCosts: string;
  profitBeforeTax: string;
  illustrativeTaxProvisions: string;
  taxBreakdownByRegime: Array<
    TaxEstimationOutput & {
      sliceLabel: string;
      slicePbt: string;
      sliceAnnualizedOperatingTurnover: string;
    }
  >;
  netProfitAfterTax: string;
  netMarginPct: string;
  vatReconciliationMemo: {
    outputVatCollected: string;
    outputVatReversed: string;
    recoverableInputVatInventory: string;
    recoverableInputVatExpensesAndMarketing: string;
    totalRecoverableInputVat: string;
    illustrativeNetVatPosition: string;
    nonRecoverableVatIncludedInCosts: string;
  };
}

export interface DatasetReconciliationReport {
  counts: {
    categories: number;
    products: number;
    variants: number;
    customers: number;
    orders: number;
    orderItems: number;
    refunds: number;
    refundItems: number;
    inventoryReceipts: number;
    inventoryReceiptItems: number;
    inventoryMovements: number;
    marketingChannels: number;
    marketingCampaigns: number;
    marketingSpendDaily: number;
    operatingExpenses: number;
    nonOperatingEntries: number;
  };
  assertions: Array<{
    name: string;
    passed: boolean;
    details: string;
  }>;
  inventoryTotals: {
    totalOnHandQty: number;
    totalLedgerQtyDelta: number;
    totalCurrentInventoryValue: string;
    totalLedgerCostDelta: string;
    outOfStockVariants: number;
    lowStockVariants: number;
  };
  marketingTotals: {
    totalPaidSpend: string;
    totalAttributedPaidNetSales: string;
    totalAttributedOrganicNetSales: string;
    totalAttributedOrders: number;
    blendedRoas: string;
    paidRoas: string;
  };
  pnlYear1: PeriodPnlSummary;
  pnlYear2: PeriodPnlSummary;
  pnlLatestMonth: PeriodPnlSummary;
  pnlFull24Months: PeriodPnlSummary;
}

function inRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end;
}

function computeSliceBasePnl(
  dataset: GeneratedDataset,
  startDate: string,
  endDate: string
) {
  const ordersInPeriod = dataset.orders.filter((o) => inRange(o.orderDateWat, startDate, endDate));
  const orderIdSet = new Set(ordersInPeriod.map((o) => o.id));
  const orderItemsInPeriod = dataset.orderItems.filter((oi) => orderIdSet.has(oi.orderId));

  const refundsInPeriod = dataset.refunds.filter((r) => inRange(r.refundDateWat, startDate, endDate));
  const refundIdSet = new Set(refundsInPeriod.map((r) => r.id));
  const refundItemsInPeriod = dataset.refundItems.filter((ri) => refundIdSet.has(ri.refundId));

  const grossMerch = orderItemsInPeriod.reduce((s, x) => s.plus(d(x.lineGrossExVat)), ZERO);
  const discounts = orderItemsInPeriod.reduce((s, x) => s.plus(d(x.lineDiscountExVat)), ZERO);
  const merchRefunds = refundItemsInPeriod.reduce((s, x) => s.plus(d(x.lineRefundExVat)), ZERO);
  const netMerchSales = grossMerch.minus(discounts).minus(merchRefunds);

  const grossCogs = orderItemsInPeriod.reduce((s, x) => s.plus(d(x.lineCogsTotal)), ZERO);
  const cogsReversed = refundItemsInPeriod.reduce(
    (s, x) => s.plus(x.disposition === "restocked" ? d(x.cogsReversedAmount) : ZERO),
    ZERO
  );
  const cogs = grossCogs.minus(cogsReversed);
  const merchGrossProfit = netMerchSales.minus(cogs);

  const deliveryChargedExVat = ordersInPeriod.reduce((s, x) => s.plus(d(x.deliveryFeeExVat)), ZERO);
  const deliveryRefundExVat = refundsInPeriod.reduce(
    (s, x) => s.plus(d(x.deliveryFeeRefundExVat)),
    ZERO
  );
  const deliveryFeeIncome = deliveryChargedExVat.minus(deliveryRefundExVat);

  const spendInPeriod = dataset.marketingSpendDaily.filter((ms) =>
    inRange(ms.spendDate, startDate, endDate)
  );
  const opexMarketing = spendInPeriod.reduce((s, x) => s.plus(d(x.spendAmount)), ZERO);

  const gatewayFeeCharged = ordersInPeriod.reduce((s, x) => s.plus(d(x.paymentGatewayFee)), ZERO);
  const gatewayFeeReversed = refundsInPeriod.reduce(
    (s, x) => s.plus(d(x.paymentFeeReversed)),
    ZERO
  );
  const opexPayment = gatewayFeeCharged.minus(gatewayFeeReversed);

  const catGroupById = new Map(dataset.expenseCategories.map((c) => [c.id, c.pnlGroup]));
  const opexInPeriod = dataset.operatingExpenses.filter((e) =>
    inRange(e.expenseDate, startDate, endDate)
  );

  let opexFulfillment = ZERO;
  let opexPayroll = ZERO;
  let opexRent = ZERO;
  let opexSoftware = ZERO;
  let opexWriteoff = ZERO;

  for (const e of opexInPeriod) {
    const grp = catGroupById.get(e.expenseCategoryId);
    const amt = d(e.amountRecognized);
    if (grp === "fulfillment_courier") opexFulfillment = opexFulfillment.plus(amt);
    else if (grp === "payroll_operations") opexPayroll = opexPayroll.plus(amt);
    else if (grp === "rent_utilities") opexRent = opexRent.plus(amt);
    else if (grp === "software_platform") opexSoftware = opexSoftware.plus(amt);
    else if (grp === "inventory_writeoff") opexWriteoff = opexWriteoff.plus(amt);
  }

  const totalOpex = opexMarketing
    .plus(opexFulfillment)
    .plus(opexPayment)
    .plus(opexPayroll)
    .plus(opexRent)
    .plus(opexSoftware)
    .plus(opexWriteoff);

  // Delivery Fee Income sits above Operating Profit (EBIT); Merchandise Gross Profit remains merchandise-only
  const ebit = merchGrossProfit.plus(deliveryFeeIncome).minus(totalOpex);
  const totalOperatingRevenue = netMerchSales.plus(deliveryFeeIncome);

  const nonOpInPeriod = dataset.nonOperatingEntries.filter((n) =>
    inRange(n.entryDate, startDate, endDate)
  );
  const otherIncome = nonOpInPeriod.reduce(
    (s, x) => s.plus(x.entryType === "other_income" ? d(x.amount) : ZERO),
    ZERO
  );
  const financeCosts = nonOpInPeriod.reduce(
    (s, x) => s.plus(x.entryType === "finance_cost" ? d(x.amount) : ZERO),
    ZERO
  );

  const pbt = ebit.plus(otherIncome).minus(financeCosts);

  // VAT Reconciliation Memorandum
  const outputVatMerch = ordersInPeriod.reduce((s, x) => s.plus(d(x.merchandiseVatAmount)), ZERO);
  const outputVatDelivery = ordersInPeriod.reduce((s, x) => s.plus(d(x.deliveryVatAmount)), ZERO);
  const outputVatCollected = outputVatMerch.plus(outputVatDelivery);

  const outputVatReversedMerch = refundsInPeriod.reduce(
    (s, x) => s.plus(d(x.merchandiseVatReversed)),
    ZERO
  );
  const outputVatReversedDelivery = refundsInPeriod.reduce(
    (s, x) => s.plus(d(x.deliveryVatReversed)),
    ZERO
  );
  const outputVatReversed = outputVatReversedMerch.plus(outputVatReversedDelivery);

  const receiptDateById = new Map(
    dataset.inventoryReceipts.map((r) => [r.id, r.receivedDateWat])
  );
  const receiptItemsInPeriod = dataset.inventoryReceiptItems.filter((ri) => {
    const dt = receiptDateById.get(ri.receiptId);
    return dt !== undefined && inRange(dt, startDate, endDate);
  });

  const recVatInventory = receiptItemsInPeriod.reduce(
    (s, x) => s.plus(d(x.recoverableInputVat)),
    ZERO
  );
  const nonRecVatInventory = receiptItemsInPeriod.reduce(
    (s, x) => s.plus(d(x.nonRecoverableVatIncluded)),
    ZERO
  );

  const recVatExpenses = opexInPeriod
    .reduce((s, x) => s.plus(d(x.recoverableInputVat)), ZERO)
    .plus(spendInPeriod.reduce((s, x) => s.plus(d(x.recoverableInputVat)), ZERO));

  const nonRecVatExpenses = opexInPeriod
    .reduce((s, x) => s.plus(d(x.nonRecoverableVatIncluded)), ZERO)
    .plus(spendInPeriod.reduce((s, x) => s.plus(d(x.nonRecoverableVatIncluded)), ZERO));

  const totalRecInputVat = recVatInventory.plus(recVatExpenses);
  const illustrativeNetVatPosition = outputVatCollected
    .minus(outputVatReversed)
    .minus(totalRecInputVat);

  return {
    orderCount: ordersInPeriod.length,
    orderItemCount: orderItemsInPeriod.length,
    refundCount: refundsInPeriod.length,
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
    totalOpex,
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
    illustrativeNetVatPosition,
    nonRecVatCosts: nonRecVatInventory.plus(nonRecVatExpenses),
  };
}

export function computePeriodPnl(
  dataset: GeneratedDataset,
  periodLabel: string,
  startDate: string,
  endDate: string
): PeriodPnlSummary {
  const base = computeSliceBasePnl(dataset, startDate, endDate);

  // Split [startDate, endDate] by active tax profile boundaries and fail explicitly if uncovered.
  // Anchor each historical regime slice's annualized turnover to its own sliceEnd.
  const profileSlices = slicePeriodByTaxProfiles(startDate, endDate, dataset.taxProfiles);
  const taxBreakdownByRegime: Array<
    TaxEstimationOutput & {
      sliceLabel: string;
      slicePbt: string;
      sliceAnnualizedOperatingTurnover: string;
    }
  > = [];
  let totalTaxProvision = ZERO;

  for (const { taxProfile: profile, sliceStart, sliceEnd } of profileSlices) {
    const sliceBase =
      sliceStart === startDate && sliceEnd === endDate
        ? base
        : computeSliceBasePnl(dataset, sliceStart, sliceEnd);

    const { windowStart: sliceTrailingStart, daysCovered } = resolveTrailing12MonthWindow(
      sliceEnd,
      dataset.metadata.earliestDate
    );
    const sliceTrailingMetrics = computeSliceBasePnl(dataset, sliceTrailingStart, sliceEnd);
    const sliceAnnualized = annualizeRevenue(
      sliceTrailingMetrics.totalOperatingRevenue,
      daysCovered
    );

    const est = illustrativeTaxCalculator.estimate({
      periodStart: sliceStart,
      periodEnd: sliceEnd,
      accountingPbt: sliceBase.pbt,
      annualizedOperatingTurnover: sliceAnnualized,
      assumedFixedAssetsValue: dataset.metadata.assumedFixedAssetsValue,
      taxProfile: profile,
    });

    totalTaxProvision = totalTaxProvision.plus(d(est.illustrativeTotalTaxProvision));
    taxBreakdownByRegime.push({
      ...est,
      sliceLabel: `${sliceStart} to ${sliceEnd}`,
      slicePbt: toMoneyString(sliceBase.pbt),
      sliceAnnualizedOperatingTurnover: toMoneyString(sliceAnnualized),
    });
  }

  const netProfitAfterTax = base.pbt.minus(totalTaxProvision);

  const pct = (num: Decimal, den: Decimal) =>
    den.isZero() ? "0.00" : round2(num.mul(100).div(den)).toFixed(2);

  return {
    periodLabel,
    startDate,
    endDate,
    orderCount: base.orderCount,
    orderItemCount: base.orderItemCount,
    refundCount: base.refundCount,
    grossMerchandiseSales: toMoneyString(base.grossMerch),
    discounts: toMoneyString(base.discounts),
    merchandiseReturnsAndRefunds: toMoneyString(base.merchRefunds),
    netMerchandiseSales: toMoneyString(base.netMerchSales),
    cogs: toMoneyString(base.cogs),
    merchandiseGrossProfit: toMoneyString(base.merchGrossProfit),
    merchandiseGrossMarginPct: pct(base.merchGrossProfit, base.netMerchSales),
    deliveryFeeIncome: toMoneyString(base.deliveryFeeIncome),
    operatingExpenses: {
      marketingAndAdvertising: toMoneyString(base.opexMarketing),
      fulfillmentAndCourier: toMoneyString(base.opexFulfillment),
      paymentProcessingFees: toMoneyString(base.opexPayment),
      payrollAndOperations: toMoneyString(base.opexPayroll),
      rentAndUtilities: toMoneyString(base.opexRent),
      softwareAndPlatform: toMoneyString(base.opexSoftware),
      inventoryWriteoffs: toMoneyString(base.opexWriteoff),
      totalOperatingExpenses: toMoneyString(base.totalOpex),
    },
    operatingProfitEbit: toMoneyString(base.ebit),
    totalOperatingRevenue: toMoneyString(base.totalOperatingRevenue),
    operatingMarginPct: pct(base.ebit, base.totalOperatingRevenue),
    otherNonOperatingIncome: toMoneyString(base.otherIncome),
    financeCosts: toMoneyString(base.financeCosts),
    profitBeforeTax: toMoneyString(base.pbt),
    illustrativeTaxProvisions: toMoneyString(totalTaxProvision),
    taxBreakdownByRegime,
    netProfitAfterTax: toMoneyString(netProfitAfterTax),
    netMarginPct: pct(netProfitAfterTax, base.totalOperatingRevenue),
    vatReconciliationMemo: {
      outputVatCollected: toMoneyString(base.outputVatCollected),
      outputVatReversed: toMoneyString(base.outputVatReversed),
      recoverableInputVatInventory: toMoneyString(base.recVatInventory),
      recoverableInputVatExpensesAndMarketing: toMoneyString(base.recVatExpenses),
      totalRecoverableInputVat: toMoneyString(base.totalRecInputVat),
      illustrativeNetVatPosition: toMoneyString(base.illustrativeNetVatPosition),
      nonRecoverableVatIncludedInCosts: toMoneyString(base.nonRecVatCosts),
    },
  };
}

/**
 * Runs complete financial, inventory, VAT, and attribution reconciliation checks
 * over a GeneratedDataset.
 */
export function reconcileDatasetInMemory(dataset: GeneratedDataset): DatasetReconciliationReport {
  const assertions: DatasetReconciliationReport["assertions"] = [];

  // 1. Inventory quantity & valuation parity per variant
  const qtyByVariant = new Map<string, number>();
  const valByVariant = new Map<string, Decimal>();
  for (const m of dataset.inventoryMovements) {
    qtyByVariant.set(m.variantId, (qtyByVariant.get(m.variantId) ?? 0) + m.qtyDelta);
    valByVariant.set(
      m.variantId,
      (valByVariant.get(m.variantId) ?? ZERO).plus(d(m.totalCostDelta))
    );
  }

  let qtyMismatches = 0;
  let valMismatches = 0;
  let outOfStockVariants = 0;
  let lowStockVariants = 0;

  for (const v of dataset.variants) {
    const ledgerQty = qtyByVariant.get(v.id) ?? 0;
    const ledgerVal = valByVariant.get(v.id) ?? ZERO;
    if (ledgerQty !== v.onHandQty || v.onHandQty < 0) qtyMismatches += 1;
    if (!ledgerVal.eq(d(v.currentInventoryValue))) valMismatches += 1;
    if (v.onHandQty === 0 && !d(v.currentInventoryValue).isZero()) valMismatches += 1;
    if (v.onHandQty === 0) outOfStockVariants += 1;
    else if (v.onHandQty <= v.reorderPoint) lowStockVariants += 1;
  }

  assertions.push({
    name: "inventory_quantity_parity",
    passed: qtyMismatches === 0,
    details: `${qtyMismatches} variant quantity mismatches across ${dataset.variants.length} SKUs`,
  });
  assertions.push({
    name: "inventory_valuation_parity",
    passed: valMismatches === 0,
    details: `${valMismatches} variant valuation mismatches across ${dataset.variants.length} SKUs`,
  });

  // 2. Order & Order-Item parity + VAT exactness
  const itemsByOrder = new Map<string, typeof dataset.orderItems>();
  for (const oi of dataset.orderItems) {
    const list = itemsByOrder.get(oi.orderId) ?? [];
    list.push(oi);
    itemsByOrder.set(oi.orderId, list);
  }

  let orderParityFailures = 0;
  for (const o of dataset.orders) {
    const items = itemsByOrder.get(o.id) ?? [];
    const sumGross = items.reduce((s, x) => s.plus(d(x.lineGrossExVat)), ZERO);
    const sumDisc = items.reduce((s, x) => s.plus(d(x.lineDiscountExVat)), ZERO);
    const sumNet = items.reduce((s, x) => s.plus(d(x.lineNetExVat)), ZERO);
    const sumVat = items.reduce((s, x) => s.plus(d(x.lineVatAmount)), ZERO);

    const expectedNetIncl = d(o.grossMerchandiseVatIncl).minus(d(o.discountVatIncl));
    const deliveryEquationOk = d(o.deliveryFeeExVat)
      .plus(d(o.deliveryVatAmount))
      .eq(d(o.deliveryFeeCharged));

    if (
      items.length === 0 ||
      !sumGross.eq(d(o.grossMerchandiseExVat)) ||
      !sumDisc.eq(d(o.discountExVat)) ||
      !sumNet.eq(d(o.netMerchandiseExVat)) ||
      !sumVat.eq(d(o.merchandiseVatAmount)) ||
      !sumNet.plus(sumVat).eq(expectedNetIncl) ||
      !deliveryEquationOk
    ) {
      orderParityFailures += 1;
    }
  }
  assertions.push({
    name: "order_and_vat_parity",
    passed: orderParityFailures === 0,
    details: `${orderParityFailures} order parity/VAT failures across ${dataset.orders.length} orders`,
  });

  // 3. Refund disposition, date ordering, & zero COGS/write-off double-counting
  const orderById = new Map(dataset.orders.map((o) => [o.id, o]));
  const orderItemById = new Map(dataset.orderItems.map((oi) => [oi.id, oi]));
  const refundItemsByRefund = new Map<string, typeof dataset.refundItems>();
  for (const ri of dataset.refundItems) {
    const list = refundItemsByRefund.get(ri.refundId) ?? [];
    list.push(ri);
    refundItemsByRefund.set(ri.refundId, list);
  }

  let refundErrors = 0;
  const cumQtyRefunded = new Map<string, number>();
  const cumAmtRefunded = new Map<string, Decimal>();

  for (const r of dataset.refunds) {
    const order = orderById.get(r.orderId);
    const items = refundItemsByRefund.get(r.id) ?? [];
    if (!order || r.refundDateWat < order.orderDateWat || items.length === 0) {
      refundErrors += 1;
      continue;
    }
    const sumMerch = items.reduce((s, x) => s.plus(d(x.lineRefundExVat)), ZERO);
    const sumVat = items.reduce((s, x) => s.plus(d(x.lineVatReversed)), ZERO);
    const deliveryEq = d(r.deliveryFeeRefundExVat)
      .plus(d(r.deliveryVatReversed))
      .eq(d(r.deliveryFeeRefundVatIncl));

    if (!sumMerch.eq(d(r.merchandiseRefundExVat)) || !sumVat.eq(d(r.merchandiseVatReversed)) || !deliveryEq) {
      refundErrors += 1;
    }

    for (const ri of items) {
      const oi = orderItemById.get(ri.orderItemId);
      if (!oi || oi.orderId !== r.orderId || ri.unitCostSnapshot !== oi.unitCostSnapshot) {
        refundErrors += 1;
        continue;
      }
      if (ri.disposition === "damaged_non_restock" && !d(ri.cogsReversedAmount).isZero()) {
        refundErrors += 1;
      }
      if (ri.disposition === "goodwill_partial" && (ri.quantityRefunded !== 0 || !d(ri.cogsReversedAmount).isZero())) {
        refundErrors += 1;
      }
      const prevQ = cumQtyRefunded.get(ri.orderItemId) ?? 0;
      const prevA = cumAmtRefunded.get(ri.orderItemId) ?? ZERO;
      cumQtyRefunded.set(ri.orderItemId, prevQ + ri.quantityRefunded);
      cumAmtRefunded.set(ri.orderItemId, prevA.plus(d(ri.lineRefundExVat)));
    }
  }

  for (const oi of dataset.orderItems) {
    if (
      (cumQtyRefunded.get(oi.id) ?? 0) > oi.quantity ||
      (cumAmtRefunded.get(oi.id) ?? ZERO).gt(d(oi.lineNetExVat))
    ) {
      refundErrors += 1;
    }
  }

  const movementRefIds = new Set(dataset.inventoryMovements.map((m) => m.referenceId));
  const opexRefIds = new Set(dataset.operatingExpenses.map((e) => e.referenceId));
  for (const ri of dataset.refundItems) {
    if (ri.disposition === "damaged_non_restock") {
      if (movementRefIds.has(ri.id) || opexRefIds.has(ri.id)) {
        refundErrors += 1;
      }
    }
  }

  assertions.push({
    name: "refund_dispositions_and_non_duplication",
    passed: refundErrors === 0,
    details: `${refundErrors} refund/disposition/double-count violations`,
  });

  // 4. Input VAT equations & Pre-2026 service non-recoverability
  let inputVatErrors = 0;
  for (const item of dataset.inventoryReceiptItems) {
    const eq = d(item.netCapitalizedCost)
      .plus(d(item.recoverableInputVat))
      .eq(d(item.grossCostPaid));
    if (!eq || (!item.hasValidVatInvoice && d(item.recoverableInputVat).gt(ZERO))) {
      inputVatErrors += 1;
    }
  }
  for (const exp of dataset.operatingExpenses) {
    const eq = d(exp.amountRecognized)
      .plus(d(exp.recoverableInputVat))
      .eq(d(exp.grossAmountPaid));
    if (!eq || (!exp.hasValidVatInvoice && d(exp.recoverableInputVat).gt(ZERO))) {
      inputVatErrors += 1;
    }
    if (exp.expenseDate <= "2025-12-31" && d(exp.recoverableInputVat).gt(ZERO)) {
      inputVatErrors += 1;
    }
  }
  for (const ms of dataset.marketingSpendDaily) {
    const eq = d(ms.spendAmount).plus(d(ms.recoverableInputVat)).eq(d(ms.grossAmountPaid));
    if (!eq || (!ms.hasValidVatInvoice && d(ms.recoverableInputVat).gt(ZERO))) {
      inputVatErrors += 1;
    }
    if (ms.spendDate <= "2025-12-31" && d(ms.recoverableInputVat).gt(ZERO)) {
      inputVatErrors += 1;
    }
  }
  assertions.push({
    name: "input_vat_equations_and_regime_rules",
    passed: inputVatErrors === 0,
    details: `${inputVatErrors} input VAT equation or pre-2026 recovery violations`,
  });

  // 5. Sale deduction 1:1 parity with order_items
  const saleMovements = dataset.inventoryMovements.filter((m) => m.movementType === "sale_deduction");
  assertions.push({
    name: "sale_deduction_1_to_1_order_items",
    passed: saleMovements.length === dataset.orderItems.length,
    details: `${saleMovements.length} sale_deduction movements vs ${dataset.orderItems.length} order_items`,
  });

  // 6. Marketing single-touch attribution parity
  const campaignById = new Map(dataset.marketingCampaigns.map((c) => [c.id, c]));
  const channelById = new Map(dataset.marketingChannels.map((c) => [c.id, c]));
  let paidNetSales = ZERO;
  let organicNetSales = ZERO;
  let attributionErrors = 0;

  const refundsByOrderId = new Map<string, Decimal>();
  for (const r of dataset.refunds) {
    refundsByOrderId.set(
      r.orderId,
      (refundsByOrderId.get(r.orderId) ?? ZERO).plus(d(r.merchandiseRefundExVat))
    );
  }

  for (const o of dataset.orders) {
    const ch = channelById.get(o.marketingChannelId);
    if (!ch) {
      attributionErrors += 1;
      continue;
    }
    if (o.campaignId) {
      const cmp = campaignById.get(o.campaignId);
      if (!cmp || cmp.channelId !== o.marketingChannelId) {
        attributionErrors += 1;
      }
    }
    const orderNetAfterOrderRefunds = d(o.netMerchandiseExVat).minus(
      refundsByOrderId.get(o.id) ?? ZERO
    );
    if (ch.isPaidChannel) paidNetSales = paidNetSales.plus(orderNetAfterOrderRefunds);
    else organicNetSales = organicNetSales.plus(orderNetAfterOrderRefunds);
  }

  const totalPaidSpend = dataset.marketingSpendDaily.reduce(
    (s, x) => s.plus(d(x.spendAmount)),
    ZERO
  );
  const totalNetAllOrders = paidNetSales.plus(organicNetSales);

  assertions.push({
    name: "single_touch_attribution_parity",
    passed: attributionErrors === 0,
    details: `${attributionErrors} invalid channel/campaign references across ${dataset.orders.length} orders`,
  });

  const pnlYear1 = computePeriodPnl(dataset, "Year 1 (Dec 2024 – Nov 2025)", "2024-12-01", "2025-11-30");
  const pnlYear2 = computePeriodPnl(dataset, "Year 2 (Dec 2025 – Nov 2026)", "2025-12-01", "2026-11-30");
  const pnlLatestMonth = computePeriodPnl(
    dataset,
    "Latest Complete Month (Nov 2026)",
    "2026-11-01",
    "2026-11-30"
  );
  const pnlFull24Months = computePeriodPnl(
    dataset,
    "Full 24 Months (Dec 2024 – Nov 2026)",
    "2024-12-01",
    "2026-11-30"
  );

  // Verify Year1 + Year2 === Full 24 Months to exact kobo on revenue/EBITDA/PBT
  const splitSumMatchesFull =
    d(pnlYear1.netMerchandiseSales)
      .plus(d(pnlYear2.netMerchandiseSales))
      .eq(d(pnlFull24Months.netMerchandiseSales)) &&
    d(pnlYear1.operatingProfitEbit)
      .plus(d(pnlYear2.operatingProfitEbit))
      .eq(d(pnlFull24Months.operatingProfitEbit)) &&
    d(pnlYear1.profitBeforeTax)
      .plus(d(pnlYear2.profitBeforeTax))
      .eq(d(pnlFull24Months.profitBeforeTax));

  assertions.push({
    name: "pnl_additive_period_reconciliation",
    passed: splitSumMatchesFull,
    details: `Year1 + Year2 matches 24-month Net Sales, EBIT, and PBT exactly: ${splitSumMatchesFull}`,
  });

  const totalOnHandQty = dataset.variants.reduce((s, v) => s + v.onHandQty, 0);
  const totalCurrentInventoryValue = dataset.variants.reduce(
    (s, v) => s.plus(d(v.currentInventoryValue)),
    ZERO
  );
  const totalLedgerQtyDelta = dataset.inventoryMovements.reduce((s, m) => s + m.qtyDelta, 0);
  const totalLedgerCostDelta = dataset.inventoryMovements.reduce(
    (s, m) => s.plus(d(m.totalCostDelta)),
    ZERO
  );

  return {
    counts: {
      categories: dataset.categories.length,
      products: dataset.products.length,
      variants: dataset.variants.length,
      customers: dataset.customers.length,
      orders: dataset.orders.length,
      orderItems: dataset.orderItems.length,
      refunds: dataset.refunds.length,
      refundItems: dataset.refundItems.length,
      inventoryReceipts: dataset.inventoryReceipts.length,
      inventoryReceiptItems: dataset.inventoryReceiptItems.length,
      inventoryMovements: dataset.inventoryMovements.length,
      marketingChannels: dataset.marketingChannels.length,
      marketingCampaigns: dataset.marketingCampaigns.length,
      marketingSpendDaily: dataset.marketingSpendDaily.length,
      operatingExpenses: dataset.operatingExpenses.length,
      nonOperatingEntries: dataset.nonOperatingEntries.length,
    },
    assertions,
    inventoryTotals: {
      totalOnHandQty,
      totalLedgerQtyDelta,
      totalCurrentInventoryValue: toMoneyString(totalCurrentInventoryValue),
      totalLedgerCostDelta: toMoneyString(totalLedgerCostDelta),
      outOfStockVariants,
      lowStockVariants,
    },
    marketingTotals: {
      totalPaidSpend: toMoneyString(totalPaidSpend),
      totalAttributedPaidNetSales: toMoneyString(paidNetSales),
      totalAttributedOrganicNetSales: toMoneyString(organicNetSales),
      totalAttributedOrders: dataset.orders.length,
      blendedRoas: totalPaidSpend.isZero()
        ? "0.00"
        : round2(totalNetAllOrders.div(totalPaidSpend)).toFixed(2),
      paidRoas: totalPaidSpend.isZero()
        ? "0.00"
        : round2(paidNetSales.div(totalPaidSpend)).toFixed(2),
    },
    pnlYear1,
    pnlYear2,
    pnlLatestMonth,
    pnlFull24Months,
  };
}
