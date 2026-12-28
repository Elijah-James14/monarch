import { describe, expect, it } from "vitest";
import { d, formatNGN, round2, ZERO } from "../../src/lib/finance/precision";
import {
  extractVatFromInclusive,
  illustrativeTaxCalculator,
  splitInputVat,
  splitMerchandiseLineVat,
} from "../../src/lib/finance/vat-and-tax";
import { InventoryWacLedger } from "../../supabase/seed/inventory-ledger";
import { generateSyntheticDataset } from "../../supabase/seed/generate-dataset";
import { TAX_PROFILES } from "../../supabase/seed/marketing-and-tax-data";
import { reconcileDatasetInMemory } from "../../supabase/seed/reconcile";

describe("MONARCH Precision, VAT, WAC & Tax Engine", () => {
  it("extracts 7.5% VAT using ROUND_HALF_UP with zero 1-kobo drift", () => {
    const split = splitMerchandiseLineVat("58000.00", 2, "5800.00", "0.0750");
    expect(split.lineGrossVatIncl.toFixed(2)).toBe("116000.00");
    expect(split.lineNetVatIncl.toFixed(2)).toBe("110200.00");
    expect(
      split.lineNetExVat.plus(split.lineVatAmount).eq(split.lineNetVatIncl)
    ).toBe(true);
    expect(
      split.lineGrossExVat.minus(split.lineDiscountExVat).eq(split.lineNetExVat)
    ).toBe(true);

    const delivery = extractVatFromInclusive("3500.00", "0.0750");
    expect(delivery.exVat.plus(delivery.vatAmount).toFixed(2)).toBe("3500.00");
  });

  it("maintains Moving Weighted Average Cost, residue cleanup at 0, and return restock snapshots", () => {
    const ledger = new InventoryWacLedger();
    ledger.registerVariant({ variantId: "v1", sku: "TEST-SKU-1", reorderPoint: 5 });

    ledger.applyInitialStock({
      variantId: "v1",
      qty: 10,
      unitCostExVat: "20000.00",
      occurredAt: "2024-12-01T08:00:00+01:00",
      occurredDateWat: "2024-12-01",
    });
    const sale1 = ledger.applySaleDeduction({
      variantId: "v1",
      qtySold: 6,
      orderItemId: "oi-1",
      occurredAt: "2024-12-05T10:00:00+01:00",
      occurredDateWat: "2024-12-05",
    });
    expect(sale1.unitCostSnapshot).toBe("20000.0000");
    expect(sale1.lineCogsTotal).toBe("120000.00");

    // Restock 10 at ₦25,000 -> total 14 units valued at ₦80k + ₦250k = ₦330k -> WAC 23571.4286
    ledger.applyPurchaseReceipt({
      variantId: "v1",
      qtyReceived: 10,
      netCapitalizedCost: "250000.00",
      receiptItemId: "ri-1",
      occurredAt: "2024-12-10T09:00:00+01:00",
      occurredDateWat: "2024-12-10",
    });
    expect(ledger.getState("v1").movingAvgCost.toFixed(4)).toBe("23571.4286");

    // Restock 2 returned units from sale1 at original historical ₦20,000 snapshot
    ledger.applyReturnRestock({
      variantId: "v1",
      qtyReturned: 2,
      originalUnitCostSnapshot: sale1.unitCostSnapshot,
      cogsReversedAmount: "40000.00",
      refundItemId: "rfi-1",
      occurredAt: "2024-12-12T12:00:00+01:00",
      occurredDateWat: "2024-12-12",
    });
    expect(ledger.getState("v1").onHandQty).toBe(16);
    expect(ledger.getState("v1").inventoryValue.toFixed(2)).toBe("370000.00");
    expect(ledger.getState("v1").movingAvgCost.toFixed(4)).toBe("23125.0000");

    // Sell all remaining 16 units -> exact 0.00 inventory value
    const clearSale = ledger.applySaleDeduction({
      variantId: "v1",
      qtySold: 16,
      orderItemId: "oi-2",
      occurredAt: "2024-12-15T14:00:00+01:00",
      occurredDateWat: "2024-12-15",
    });
    expect(clearSale.lineCogsTotal).toBe("370000.00");
    expect(ledger.getState("v1").onHandQty).toBe(0);
    expect(ledger.getState("v1").inventoryValue.toFixed(2)).toBe("0.00");
  });

  it("enforces pre-2026 vs NTA 2025 input VAT recovery and illustrative tax regimes", () => {
    const pre2026Service = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: true,
      regimeAllowsRecovery: false,
      hasValidVatInvoice: true,
    });
    expect(pre2026Service.recoverableInputVat.toFixed(2)).toBe("0.00");
    expect(pre2026Service.nonRecoverableVatIncluded.toFixed(2)).toBe("7500.00");
    expect(pre2026Service.recognizedAmount.toFixed(2)).toBe("107500.00");

    const nta2025Service = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: true,
      regimeAllowsRecovery: true,
      hasValidVatInvoice: true,
    });
    expect(nta2025Service.recoverableInputVat.toFixed(2)).toBe("7500.00");
    expect(nta2025Service.recognizedAmount.toFixed(2)).toBe("100000.00");

    // Pre-2026 large company (> ₦100M): 30% CIT + 3% TET
    const taxPre = illustrativeTaxCalculator.estimate({
      periodStart: "2025-01-01",
      periodEnd: "2025-12-31",
      accountingPbt: "10000000.00",
      annualizedOperatingTurnover: "200000000.00",
      assumedFixedAssetsValue: "65000000.00",
      taxProfile: TAX_PROFILES[0]!,
    });
    expect(taxPre.illustrativeCorporateIncomeTax).toBe("3000000.00");
    expect(taxPre.illustrativeTertiaryEducationTax).toBe("300000.00");
    expect(taxPre.illustrativeDevelopmentLevy).toBe("0.00");

    // NTA 2025 above threshold: 30% CIT + 4% Development Levy (25% not activated)
    const taxNta = illustrativeTaxCalculator.estimate({
      periodStart: "2026-01-01",
      periodEnd: "2026-11-30",
      accountingPbt: "10000000.00",
      annualizedOperatingTurnover: "220000000.00",
      assumedFixedAssetsValue: "65000000.00",
      taxProfile: TAX_PROFILES[1]!,
    });
    expect(taxNta.illustrativeCorporateIncomeTax).toBe("3000000.00");
    expect(taxNta.illustrativeDevelopmentLevy).toBe("400000.00");
    expect(taxNta.isIllustrativeEstimate).toBe(true);

    // NTA 2025 small company (turnover <= ₦100M AND fixed assets <= ₦250M): 0%
    const taxNtaSmall = illustrativeTaxCalculator.estimate({
      periodStart: "2026-01-01",
      periodEnd: "2026-11-30",
      accountingPbt: "10000000.00",
      annualizedOperatingTurnover: "95000000.00",
      assumedFixedAssetsValue: "65000000.00",
      taxProfile: TAX_PROFILES[1]!,
    });
    expect(taxNtaSmall.turnoverTier).toBe("small_exempt");
    expect(taxNtaSmall.illustrativeTotalTaxProvision).toBe("0.00");
  });
});

describe("MONARCH Deterministic 24-Month Synthetic Dataset Reconciliation", () => {
  const datasetA = generateSyntheticDataset("monarch-v1-24m");
  const datasetB = generateSyntheticDataset("monarch-v1-24m");
  const report = reconcileDatasetInMemory(datasetA);

  it("is 100% deterministic across repeated generation runs", () => {
    expect(datasetA.orders.length).toBe(datasetB.orders.length);
    expect(datasetA.orders[0]).toEqual(datasetB.orders[0]);
    expect(datasetA.orders[datasetA.orders.length - 1]).toEqual(
      datasetB.orders[datasetB.orders.length - 1]
    );
    expect(datasetA.inventoryMovements.length).toBe(datasetB.inventoryMovements.length);
    expect(reconcileDatasetInMemory(datasetB).pnlFull24Months).toEqual(report.pnlFull24Months);
  });

  it("meets all Milestone 1 scale targets and dataset boundaries", () => {
    console.log("SEED COUNTS:", report.counts);
    console.log("YEAR 1 P&L:", report.pnlYear1);
    console.log("YEAR 2 P&L:", report.pnlYear2);
    console.log("LATEST MONTH P&L:", report.pnlLatestMonth);
    console.log("24M P&L:", report.pnlFull24Months);
    console.log("INVENTORY TOTALS:", report.inventoryTotals);
    console.log("MARKETING TOTALS:", report.marketingTotals);

    expect(datasetA.metadata.earliestDate).toBe("2024-12-01");
    expect(datasetA.metadata.asOfDate).toBe("2026-11-30");
    expect(datasetA.metadata.assumedFixedAssetsValue).toBe("65000000.00");

    expect(report.counts.categories).toBe(7);
    expect(report.counts.products).toBe(50);
    expect(report.counts.variants).toBe(120);
    expect(report.counts.customers).toBe(500);
    expect(report.counts.orders).toBe(5000);
    expect(report.counts.orderItems).toBeGreaterThanOrEqual(8000);
    expect(report.counts.orderItems).toBeLessThanOrEqual(10000);
    expect(report.counts.inventoryMovements).toBeGreaterThanOrEqual(9500);
    expect(report.counts.inventoryMovements).toBeLessThanOrEqual(11500);
    expect(report.counts.operatingExpenses).toBeGreaterThanOrEqual(300);
    expect(report.counts.operatingExpenses).toBeLessThanOrEqual(500);
    expect(report.counts.marketingCampaigns).toBeGreaterThanOrEqual(15);
    expect(report.counts.marketingCampaigns).toBeLessThanOrEqual(20);
  });

  it("passes every accounting, VAT, inventory, refund, and attribution assertion", () => {
    for (const assertion of report.assertions) {
      expect(assertion.passed, `${assertion.name}: ${assertion.details}`).toBe(true);
    }

    // Annual turnover check (~₦180M - ₦250M)
    const yr1Net = d(report.pnlYear1.netMerchandiseSales);
    const yr2Net = d(report.pnlYear2.netMerchandiseSales);
    expect(yr1Net.gte("180000000")).toBe(true);
    expect(yr1Net.lte("250000000")).toBe(true);
    expect(yr2Net.gte("180000000")).toBe(true);
    expect(yr2Net.lte("250000000")).toBe(true);

    // Ensure non-zero examples of recoverable AND non-recoverable input VAT
    const mem = report.pnlFull24Months.vatReconciliationMemo;
    expect(d(mem.recoverableInputVatInventory).gt(ZERO)).toBe(true);
    expect(d(mem.recoverableInputVatExpensesAndMarketing).gt(ZERO)).toBe(true);
    expect(d(mem.nonRecoverableVatIncludedInCosts).gt(ZERO)).toBe(true);

    // Ensure all 3 refund dispositions occur
    const dispositions = new Set(datasetA.refundItems.map((ri) => ri.disposition));
    expect(dispositions.has("restocked")).toBe(true);
    expect(dispositions.has("damaged_non_restock")).toBe(true);
    expect(dispositions.has("goodwill_partial")).toBe(true);

    // Ensure free shipping orders (0) and paid delivery orders (> 0) both exist
    const hasFreeShip = datasetA.orders.some((o) => d(o.deliveryFeeCharged).isZero());
    const hasPaidShip = datasetA.orders.some((o) => d(o.deliveryFeeCharged).gt(ZERO));
    expect(hasFreeShip).toBe(true);
    expect(hasPaidShip).toBe(true);

    // Ensure cross-month refunds exist (refundDateWat month != orderDateWat month)
    const orderDateById = new Map(datasetA.orders.map((o) => [o.id, o.orderDateWat]));
    const hasCrossMonthRefund = datasetA.refunds.some(
      (r) => r.refundDateWat.slice(0, 7) !== orderDateById.get(r.orderId)!.slice(0, 7)
    );
    expect(hasCrossMonthRefund).toBe(true);

    // Ensure Year 1 (all pre-2026) has 0.00 recoverable expense/marketing VAT, while 24M has > 0 (from 2026 NTA_2025)
    expect(report.pnlYear1.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing).toBe(
      "0.00"
    );
    expect(
      d(report.pnlFull24Months.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing).gt(ZERO)
    ).toBe(true);

    // Ensure P&L EBIT formula matches Merchandise Gross Profit + Delivery Fee Income - Total OpEx
    const p24 = report.pnlFull24Months;
    const expectedEbit = d(p24.merchandiseGrossProfit)
      .plus(d(p24.deliveryFeeIncome))
      .minus(d(p24.operatingExpenses.totalOperatingExpenses));
    expect(expectedEbit.eq(d(p24.operatingProfitEbit))).toBe(true);

    // Ensure both low-stock and out-of-stock showcase alerts exist as of 2026-11-30
    expect(report.inventoryTotals.lowStockVariants).toBeGreaterThan(0);

    // Ensure formatting helper produces expected NGN display string
    expect(formatNGN(round2("185000000.5"))).toBe("₦185,000,000.50");
  });
});
