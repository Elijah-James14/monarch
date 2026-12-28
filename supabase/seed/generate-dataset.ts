import type Decimal from "decimal.js";
import {
  d,
  round2,
  toMoneyString,
  toUnitCostString,
  ZERO,
} from "../../src/lib/finance/precision";
import {
  extractVatFromInclusive,
  splitInputVat,
  splitMerchandiseLineVat,
  type TaxProfileRecord,
  type VatRecoveryEligibility,
} from "../../src/lib/finance/vat-and-tax";
import { CATEGORIES, PRODUCT_BLUEPRINTS } from "./catalog-data";
import { InventoryWacLedger, type InventoryMovementRow } from "./inventory-ledger";
import {
  DATASET_CONFIG,
  EXPENSE_CATEGORIES,
  MARKETING_CAMPAIGNS,
  MARKETING_CHANNELS,
  TAX_PROFILES,
} from "./marketing-and-tax-data";
import {
  addDaysIso,
  DeterministicRng,
  deterministicUuid,
  formatWatTimestamp,
  listDatesInclusive,
  listMonthsInRange,
  monthLastDay,
} from "./prng";

export interface GeneratedDataset {
  metadata: {
    id: 1;
    businessName: string;
    currencyCode: string;
    timezone: string;
    earliestDate: string;
    asOfDate: string;
    assumedFixedAssetsValue: string;
    seedVersion: string;
  };
  taxProfiles: readonly TaxProfileRecord[];
  categories: Array<{
    id: string;
    slug: string;
    name: string;
    returnAlertThreshold: string;
    sortOrder: number;
  }>;
  products: Array<{
    id: string;
    categoryId: string;
    skuPrefix: string;
    name: string;
    collectionName: string;
    seasonTag: string;
    isActive: boolean;
  }>;
  variants: Array<{
    id: string;
    productId: string;
    sku: string;
    size: string;
    color: string;
    retailPriceVatIncl: string;
    currentMovingAvgCost: string;
    currentInventoryValue: string;
    onHandQty: number;
    reorderPoint: number;
    isActive: boolean;
  }>;
  inventoryReceipts: Array<{
    id: string;
    receiptNumber: string;
    supplierName: string;
    supplierVatRegistered: boolean;
    receivedAt: string;
    receivedDateWat: string;
    notes: string | null;
  }>;
  inventoryReceiptItems: Array<{
    id: string;
    receiptId: string;
    variantId: string;
    quantityReceived: number;
    grossCostPaid: string;
    recoverableInputVat: string;
    nonRecoverableVatIncluded: string;
    netCapitalizedCost: string;
    unitCapitalizedCost: string;
    hasValidVatInvoice: boolean;
  }>;
  inventoryMovements: InventoryMovementRow[];
  marketingChannels: Array<{
    id: string;
    slug: string;
    name: string;
    isPaidChannel: boolean;
    attributionModel: string;
  }>;
  marketingCampaigns: Array<{
    id: string;
    channelId: string;
    campaignCode: string;
    name: string;
    objective: string;
    startDate: string;
    endDate: string | null;
    status: "active" | "completed" | "paused";
  }>;
  marketingSpendDaily: Array<{
    id: string;
    channelId: string;
    campaignId: string | null;
    spendDate: string;
    grossAmountPaid: string;
    recoverableInputVat: string;
    nonRecoverableVatIncluded: string;
    spendAmount: string;
    hasValidVatInvoice: boolean;
    vatRecoveryEligibility: VatRecoveryEligibility;
    impressions: number;
    clicks: number;
    notes: string | null;
  }>;
  customers: Array<{
    id: string;
    customerCode: string;
    city: string;
    state: string;
    firstOrderDateWat: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    customerId: string;
    marketingChannelId: string;
    campaignId: string | null;
    orderedAt: string;
    orderDateWat: string;
    status: "fulfilled" | "delivered" | "partially_refunded" | "refunded";
    currencyCode: "NGN";
    grossMerchandiseVatIncl: string;
    discountVatIncl: string;
    grossMerchandiseExVat: string;
    discountExVat: string;
    netMerchandiseExVat: string;
    merchandiseVatAmount: string;
    deliveryFeeCharged: string;
    deliveryFeeExVat: string;
    deliveryVatAmount: string;
    paymentGatewayFee: string;
    shippingState: string;
    isFirstCustomerOrder: boolean;
  }>;
  orderItems: Array<{
    id: string;
    orderId: string;
    variantId: string;
    quantity: number;
    unitRetailVatIncl: string;
    lineGrossExVat: string;
    lineDiscountExVat: string;
    lineNetExVat: string;
    lineVatAmount: string;
    unitCostSnapshot: string;
    lineCogsTotal: string;
  }>;
  refunds: Array<{
    id: string;
    refundNumber: string;
    orderId: string;
    refundedAt: string;
    refundDateWat: string;
    refundScope: "full" | "partial";
    primaryDisposition: "restocked" | "damaged_non_restock" | "goodwill_partial" | "mixed";
    merchandiseRefundExVat: string;
    merchandiseVatReversed: string;
    deliveryFeeRefundVatIncl: string;
    deliveryFeeRefundExVat: string;
    deliveryVatReversed: string;
    paymentFeeReversed: string;
    reasonCode:
      | "size_fit"
      | "style_preference"
      | "defective_damaged"
      | "delivery_delay"
      | "goodwill_adjustment";
    notes: string | null;
  }>;
  refundItems: Array<{
    id: string;
    refundId: string;
    orderItemId: string;
    variantId: string;
    disposition: "restocked" | "damaged_non_restock" | "goodwill_partial";
    quantityRefunded: number;
    lineRefundExVat: string;
    lineVatReversed: string;
    unitCostSnapshot: string;
    cogsReversedAmount: string;
    damagedCostMemo: string;
  }>;
  expenseCategories: Array<{
    id: string;
    code: string;
    name: string;
    pnlGroup:
      | "fulfillment_courier"
      | "payroll_operations"
      | "rent_utilities"
      | "software_platform"
      | "inventory_writeoff";
  }>;
  operatingExpenses: Array<{
    id: string;
    expenseDate: string;
    expenseCategoryId: string;
    vendorName: string;
    description: string;
    grossAmountPaid: string;
    recoverableInputVat: string;
    nonRecoverableVatIncluded: string;
    amountRecognized: string;
    hasValidVatInvoice: boolean;
    vatRecoveryEligibility: VatRecoveryEligibility;
    referenceType:
      | "order_fulfillment"
      | "monthly_payroll"
      | "monthly_rent_utilities"
      | "monthly_software"
      | "courier_batch"
      | "warehouse_writeoff"
      | null;
    referenceId: string | null;
  }>;
  nonOperatingEntries: Array<{
    id: string;
    entryDate: string;
    entryType: "other_income" | "finance_cost";
    categoryName: string;
    description: string;
    amount: string;
  }>;
}

interface InternalVariantMeta {
  id: string;
  productId: string;
  sku: string;
  categorySlug: string;
  size: string;
  color: string;
  retailPriceVatIncl: number;
  baseUnitCostExVat: number;
  reorderPoint: number;
  demandTier: "hero" | "core" | "slow" | "high_return";
  baseReturnRate: number;
  allowStockoutLateNov2026: boolean;
}

interface ScheduledRefund {
  refundDateWat: string;
  orderId: string;
  orderNumber: string;
  orderDeliveryVatIncl: Decimal;
  orderPaymentGatewayFee: Decimal;
  items: Array<{
    orderItemId: string;
    variantId: string;
    quantity: number;
    lineNetExVat: Decimal;
    lineVatAmount: Decimal;
    unitCostSnapshot: string;
    lineCogsTotal: Decimal;
    disposition: "restocked" | "damaged_non_restock" | "goodwill_partial";
    isPartialLine: boolean;
  }>;
  refundDelivery: boolean;
  reasonCode:
    | "size_fit"
    | "style_preference"
    | "defective_damaged"
    | "delivery_delay"
    | "goodwill_adjustment";
}

const CITY_STATES = [
  { city: "Lagos", state: "Lagos", weight: 48, deliveryVatIncl: 3500 },
  { city: "Abuja", state: "FCT Abuja", weight: 20, deliveryVatIncl: 6500 },
  { city: "Port Harcourt", state: "Rivers", weight: 11, deliveryVatIncl: 6500 },
  { city: "Ibadan", state: "Oyo", weight: 8, deliveryVatIncl: 5500 },
  { city: "Kano", state: "Kano", weight: 6, deliveryVatIncl: 7500 },
  { city: "Abeokuta", state: "Ogun", weight: 4, deliveryVatIncl: 5500 },
  { city: "Enugu", state: "Enugu", weight: 3, deliveryVatIncl: 7500 },
] as const;

type SupplierDef = {
  name: string;
  vatRegistered: boolean;
  validInvoiceProb: number;
};

const SUPPLIERS: readonly SupplierDef[] = [
  { name: "Eko Tailoring & Textile Mills Ltd", vatRegistered: true, validInvoiceProb: 0.96 },
  { name: "Victoria Garment House Nigeria", vatRegistered: true, validInvoiceProb: 0.94 },
  { name: "Aba Master Shoemakers Guild", vatRegistered: false, validInvoiceProb: 0.0 },
  { name: "Kano Heritage Looms Cooperative", vatRegistered: true, validInvoiceProb: 0.72 },
] as const;

function getTaxProfileForDate(dateStr: string): TaxProfileRecord {
  for (const tp of TAX_PROFILES) {
    if (dateStr >= tp.effectiveFrom && (tp.effectiveTo === null || dateStr <= tp.effectiveTo)) {
      return tp;
    }
  }
  throw new Error(`No tax profile found for date ${dateStr}`);
}

function monthSeasonalityMultiplier(yearMonth: string): number {
  const [yearStr, monthStr] = yearMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  // Year 2 growth (~+22%) + Nigerian festive/occasion peaks
  const growth = year === 2024 ? 1.0 : year === 2025 ? (month === 12 ? 1.24 : 1.04) : 1.26;
  const seasonalMap: Record<number, number> = {
    1: 0.86, // Post-holiday January dip
    2: 0.92,
    3: 1.08, // Spring/Eid prep
    4: 1.12, // Eid / Wedding season
    5: 0.98,
    6: 1.05, // Eid al-Adha / Mid-year
    7: 0.90, // Rainy season softer traffic
    8: 0.93,
    9: 0.98,
    10: 1.06,
    11: 1.25, // Anniversary / Pre-festive rush
    12: 1.38, // Detty December peak
  };
  return growth * (seasonalMap[month] ?? 1.0);
}

/**
 * Generates the full 24-month deterministic synthetic dataset for MONARCH MENSWEAR.
 * Re-running with the same seedVersion yields byte-identical output and financials.
 */
export function generateSyntheticDataset(
  seedVersion: string = DATASET_CONFIG.seedVersion
): GeneratedDataset {
  const rng = new DeterministicRng(seedVersion);
  const ledger = new InventoryWacLedger();

  const earliestDate = DATASET_CONFIG.earliestDate; // 2024-12-01
  const asOfDate = DATASET_CONFIG.asOfDate; // 2026-11-30
  const allDates = listDatesInclusive(earliestDate, asOfDate);
  const allMonths = listMonthsInRange(earliestDate, asOfDate);

  // 1. Categories
  const categoryIdBySlug = new Map<string, string>();
  const categories = CATEGORIES.map((cat) => {
    const id = deterministicUuid("category", cat.slug);
    categoryIdBySlug.set(cat.slug, id);
    return {
      id,
      slug: cat.slug,
      name: cat.name,
      returnAlertThreshold: cat.returnAlertThreshold,
      sortOrder: cat.sortOrder,
    };
  });

  // 2. Products & Variants (50 products, 120 variants)
  const products: GeneratedDataset["products"] = [];
  const variantMetas: InternalVariantMeta[] = [];
  const variantMetaById = new Map<string, InternalVariantMeta>();

  let stockoutShowcaseCount = 0;

  for (const bp of PRODUCT_BLUEPRINTS) {
    const productId = deterministicUuid("product", bp.skuPrefix);
    const categoryId = categoryIdBySlug.get(bp.categorySlug);
    if (!categoryId) throw new Error(`Missing category ${bp.categorySlug}`);
    const catMeta = CATEGORIES.find((c) => c.slug === bp.categorySlug)!;

    products.push({
      id: productId,
      categoryId,
      skuPrefix: bp.skuPrefix,
      name: bp.name,
      collectionName: bp.collectionName,
      seasonTag: bp.seasonTag,
      isActive: true,
    });

    const combos: Array<{ size: string; color: string }> = [];
    if (bp.sizes.length >= bp.colors.length) {
      for (const size of bp.sizes) {
        combos.push({ size, color: bp.colors[0]! });
      }
    } else {
      for (const color of bp.colors) {
        combos.push({ size: bp.sizes[0]!, color });
      }
    }

    for (const combo of combos) {
      const colorCode = combo.color.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
      const sku = `${bp.skuPrefix}-${colorCode}-${combo.size}`;
      const variantId = deterministicUuid("variant", sku);
      const reorderPoint = bp.demandTier === "hero" ? 12 : bp.demandTier === "slow" ? 4 : 8;

      // Mark 8 hero/core variants to stop restocking after late Sept/Oct 2026 so
      // both Out-of-Stock and Low-Stock deterministic alerts appear realistically at as_of_date.
      const allowStockoutLateNov2026 =
        bp.demandTier === "hero" && stockoutShowcaseCount < 8 && combo.size === bp.sizes[0];
      if (allowStockoutLateNov2026) {
        stockoutShowcaseCount += 1;
      }

      const meta: InternalVariantMeta = {
        id: variantId,
        productId,
        sku,
        categorySlug: bp.categorySlug,
        size: combo.size,
        color: combo.color,
        retailPriceVatIncl: bp.retailPriceVatIncl,
        baseUnitCostExVat: bp.baseUnitCostExVat,
        reorderPoint,
        demandTier: bp.demandTier,
        baseReturnRate:
          bp.demandTier === "high_return" ? catMeta.baseReturnRate * 2.15 : catMeta.baseReturnRate,
        allowStockoutLateNov2026,
      };

      variantMetas.push(meta);
      variantMetaById.set(variantId, meta);
      ledger.registerVariant({ variantId, sku, reorderPoint });
    }
  }

  // 3. Initial Capitalized Stock on 2024-12-01
  for (const vm of variantMetas) {
    const openingQty =
      vm.demandTier === "hero"
        ? rng.int(42, 60)
        : vm.demandTier === "slow"
          ? rng.int(26, 38)
          : rng.int(24, 40);
    ledger.applyInitialStock({
      variantId: vm.id,
      qty: openingQty,
      unitCostExVat: vm.baseUnitCostExVat,
      occurredAt: formatWatTimestamp(earliestDate, 8, 0, 0),
      occurredDateWat: earliestDate,
    });
  }

  // 4. Marketing Channels & 18 Campaigns
  const channelIdBySlug = new Map<string, string>();
  const marketingChannels = MARKETING_CHANNELS.map((ch) => {
    const id = deterministicUuid("channel", ch.slug);
    channelIdBySlug.set(ch.slug, id);
    return {
      id,
      slug: ch.slug,
      name: ch.name,
      isPaidChannel: ch.isPaidChannel,
      attributionModel: "last_click_single_touch",
    };
  });

  const campaignIdByCode = new Map<string, string>();
  const marketingCampaigns = MARKETING_CAMPAIGNS.map((cmp) => {
    const id = deterministicUuid("campaign", cmp.campaignCode);
    const channelId = channelIdBySlug.get(cmp.channelSlug)!;
    campaignIdByCode.set(cmp.campaignCode, id);
    return {
      id,
      channelId,
      campaignCode: cmp.campaignCode,
      name: cmp.name,
      objective: cmp.objective,
      startDate: cmp.startDate,
      endDate: cmp.endDate,
      status: cmp.status,
    };
  });

  // 5. 500 Anonymized Customers (we'll assign firstOrderDateWat after orders finalize)
  const customerDrafts = Array.from({ length: 500 }, (_, i) => {
    const location = rng.weightedPick(
      CITY_STATES.map((cs) => ({ value: cs, weight: cs.weight }))
    );
    return {
      id: deterministicUuid("customer", i + 1),
      customerCode: `CUST-${String(i + 1).padStart(6, "0")}`,
      city: location.city,
      state: location.state,
      deliveryVatIncl: location.deliveryVatIncl,
      firstOrderDateWat: asOfDate as string,
    };
  });
  const customerById = new Map(customerDrafts.map((c) => [c.id, c]));

  // 6. Expense Categories
  const expenseCatIdByCode = new Map<string, string>();
  const expenseCategories = EXPENSE_CATEGORIES.map((ec) => {
    const id = deterministicUuid("expense_cat", ec.code);
    expenseCatIdByCode.set(ec.code, id);
    return { id, code: ec.code, name: ec.name, pnlGroup: ec.pnlGroup };
  });

  // 7. Allocate exactly 5,000 orders across 730 days proportionally to daily seasonal weights
  const dayWeights = allDates.map((dateStr) => {
    const ym = dateStr.slice(0, 7);
    const dayOfWeek = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
    const weekendBoost = dayOfWeek === 5 || dayOfWeek === 6 ? 1.18 : 1.0;
    return monthSeasonalityMultiplier(ym) * weekendBoost * (0.88 + rng.next() * 0.24);
  });
  const totalWeight = dayWeights.reduce((a, b) => a + b, 0);
  const dailyOrderCounts = dayWeights.map((w) => Math.max(1, Math.round((w / totalWeight) * 5000)));
  let allocatedOrders = dailyOrderCounts.reduce((a, b) => a + b, 0);
  while (allocatedOrders !== 5000) {
    const idx = rng.int(0, dailyOrderCounts.length - 1);
    if (allocatedOrders > 5000 && dailyOrderCounts[idx]! > 1) {
      dailyOrderCounts[idx]! -= 1;
      allocatedOrders -= 1;
    } else if (allocatedOrders < 5000) {
      dailyOrderCounts[idx]! += 1;
      allocatedOrders += 1;
    }
  }

  // Collections populated chronologically
  const inventoryReceipts: GeneratedDataset["inventoryReceipts"] = [];
  const inventoryReceiptItems: GeneratedDataset["inventoryReceiptItems"] = [];
  const marketingSpendDaily: GeneratedDataset["marketingSpendDaily"] = [];
  const orders: GeneratedDataset["orders"] = [];
  const orderItems: GeneratedDataset["orderItems"] = [];
  const refunds: GeneratedDataset["refunds"] = [];
  const refundItems: GeneratedDataset["refundItems"] = [];
  const operatingExpenses: GeneratedDataset["operatingExpenses"] = [];
  const nonOperatingEntries: GeneratedDataset["nonOperatingEntries"] = [];

  const scheduledRefundsByDate = new Map<string, ScheduledRefund[]>();
  const customerSeenFirstOrder = new Set<string>();
  const variantOrderUnitsMap = new Map<string, number>();

  let receiptCounter = 0;
  let receiptItemCounter = 0;
  let orderCounter = 0;
  let orderItemCounter = 0;
  let refundCounter = 0;
  let refundItemCounter = 0;
  let expenseCounter = 0;

  // Track cumulative delivery courier payouts to settle semi-weekly batches cleanly
  let unbilledLagosCourierNgn = ZERO;
  let unbilledInterstateCourierNgn = ZERO;

  // 8. Chronological Day-by-Day Simulation (2024-12-01 .. 2026-11-30)
  for (let dayIdx = 0; dayIdx < allDates.length; dayIdx++) {
    const dateStr = allDates[dayIdx]!;
    const monthIndex = allMonths.indexOf(dateStr.slice(0, 7));
    const taxProfile = getTaxProfileForDate(dateStr);
    const vatRate = d(taxProfile.vatRate);

    // A. Restock check before today's sales (simulate realistic Nigerian restock batches & cost inflation)
    const variantsNeedingRestock = variantMetas.filter((vm) => {
      if (vm.demandTier === "slow") return false;
      if (vm.allowStockoutLateNov2026 && dateStr >= "2026-08-15") return false;
      const st = ledger.getState(vm.id);
      return st.onHandQty <= vm.reorderPoint + 6;
    });

    if (variantsNeedingRestock.length > 0) {
      receiptCounter += 1;
      const receiptId = deterministicUuid("receipt", receiptCounter);
      const supplier = rng.weightedPick<SupplierDef>([
        { value: SUPPLIERS[0]!, weight: 46 },
        { value: SUPPLIERS[1]!, weight: 34 },
        { value: SUPPLIERS[2]!, weight: 10 },
        { value: SUPPLIERS[3]!, weight: 10 },
      ]);
      const receivedAt = formatWatTimestamp(dateStr, 9, rng.int(0, 45), 0);

      inventoryReceipts.push({
        id: receiptId,
        receiptNumber: `PO-${dateStr.slice(0, 4)}-${String(receiptCounter).padStart(4, "0")}`,
        supplierName: supplier.name,
        supplierVatRegistered: supplier.vatRegistered,
        receivedAt,
        receivedDateWat: dateStr,
        notes: `Restock batch (${variantsNeedingRestock.length} SKUs)`,
      });

      // Cost inflation ~0.55% per month over 24 months (~13% cumulative drift)
      const inflationFactor = 1 + monthIndex * 0.0055 + (rng.next() * 0.03 - 0.015);

      for (const vm of variantsNeedingRestock) {
        receiptItemCounter += 1;
        const receiptItemId = deterministicUuid("receipt_item", receiptItemCounter);
        const qtyReceived = vm.demandTier === "hero" ? rng.int(28, 44) : rng.int(18, 30);

        const targetUnitCostExVat = round2(vm.baseUnitCostExVat * inflationFactor);
        const hasValidInvoice = supplier.vatRegistered && rng.chance(supplier.validInvoiceProb);

        // Supplier invoices either include 7.5% VAT (recoverable when invoice is valid) or are non-VAT informal quotes
        let grossCostPaid: Decimal;
        let recoverableInputVat: Decimal;
        let nonRecoverableVat: Decimal;
        let netCapitalizedCost: Decimal;

        if (supplier.vatRegistered) {
          netCapitalizedCost = round2(targetUnitCostExVat.mul(qtyReceived));
          const vatAmt = round2(netCapitalizedCost.mul(vatRate));
          grossCostPaid = netCapitalizedCost.plus(vatAmt);

          if (hasValidInvoice && taxProfile.inputVatRecoverableGoods) {
            recoverableInputVat = vatAmt;
            nonRecoverableVat = ZERO;
          } else {
            recoverableInputVat = ZERO;
            nonRecoverableVat = vatAmt;
            netCapitalizedCost = grossCostPaid;
          }
        } else {
          grossCostPaid = round2(targetUnitCostExVat.mul(qtyReceived));
          recoverableInputVat = ZERO;
          nonRecoverableVat = ZERO;
          netCapitalizedCost = grossCostPaid;
        }

        const { unitCapitalizedCost } = ledger.applyPurchaseReceipt({
          variantId: vm.id,
          qtyReceived,
          netCapitalizedCost,
          receiptItemId,
          occurredAt: receivedAt,
          occurredDateWat: dateStr,
          notes: `Supplier PO ${receiptCounter}`,
        });

        inventoryReceiptItems.push({
          id: receiptItemId,
          receiptId,
          variantId: vm.id,
          quantityReceived: qtyReceived,
          grossCostPaid: toMoneyString(grossCostPaid),
          recoverableInputVat: toMoneyString(recoverableInputVat),
          nonRecoverableVatIncluded: toMoneyString(nonRecoverableVat),
          netCapitalizedCost: toMoneyString(netCapitalizedCost),
          unitCapitalizedCost,
          hasValidVatInvoice: hasValidInvoice,
        });
      }
    }

    // B. Process today's Scheduled Refunds FIRST (on refund_date_wat)
    const todaysRefunds = scheduledRefundsByDate.get(dateStr) ?? [];
    for (const sr of todaysRefunds) {
      refundCounter += 1;
      const refundId = deterministicUuid("refund", refundCounter);
      const refundedAt = formatWatTimestamp(dateStr, rng.int(10, 17), rng.int(0, 59), rng.int(0, 59));

      let sumMerchRefundExVat = ZERO;
      let sumMerchVatReversed = ZERO;
      const builtRefundItems: GeneratedDataset["refundItems"] = [];
      const dispositionSet = new Set<string>();

      for (const item of sr.items) {
        refundItemCounter += 1;
        const refundItemId = deterministicUuid("refund_item", refundItemCounter);
        dispositionSet.add(item.disposition);

        let qtyRefunded = 0;
        let lineRefundExVat = ZERO;
        let lineVatReversed = ZERO;
        let cogsReversed = ZERO;
        let damagedMemo = ZERO;

        if (item.disposition === "goodwill_partial") {
          qtyRefunded = 0;
          // 15%-25% goodwill allowance off ex-VAT + proportional VAT
          const factor = d(rng.int(15, 25)).div(100);
          lineRefundExVat = round2(item.lineNetExVat.mul(factor));
          lineVatReversed = round2(item.lineVatAmount.mul(factor));
          cogsReversed = ZERO;
          damagedMemo = ZERO;
        } else {
          qtyRefunded = item.isPartialLine && item.quantity > 1 ? 1 : item.quantity;
          if (qtyRefunded === item.quantity) {
            lineRefundExVat = item.lineNetExVat;
            lineVatReversed = item.lineVatAmount;
          } else {
            const ratio = d(qtyRefunded).div(item.quantity);
            lineRefundExVat = round2(item.lineNetExVat.mul(ratio));
            lineVatReversed = round2(item.lineVatAmount.mul(ratio));
          }

          if (item.disposition === "restocked") {
            cogsReversed =
              qtyRefunded === item.quantity
                ? item.lineCogsTotal
                : round2(d(item.unitCostSnapshot).mul(qtyRefunded));
            if (cogsReversed.gt(item.lineCogsTotal)) {
              cogsReversed = item.lineCogsTotal;
            }
            ledger.applyReturnRestock({
              variantId: item.variantId,
              qtyReturned: qtyRefunded,
              originalUnitCostSnapshot: item.unitCostSnapshot,
              cogsReversedAmount: cogsReversed,
              refundItemId,
              occurredAt: refundedAt,
              occurredDateWat: dateStr,
            });
          } else {
            // damaged_non_restock: do NOT restore inventory, do NOT reverse COGS, do NOT create extra write-off
            cogsReversed = ZERO;
            damagedMemo =
              qtyRefunded === item.quantity
                ? item.lineCogsTotal
                : round2(d(item.unitCostSnapshot).mul(qtyRefunded));
          }
        }

        sumMerchRefundExVat = sumMerchRefundExVat.plus(lineRefundExVat);
        sumMerchVatReversed = sumMerchVatReversed.plus(lineVatReversed);

        builtRefundItems.push({
          id: refundItemId,
          refundId,
          orderItemId: item.orderItemId,
          variantId: item.variantId,
          disposition: item.disposition,
          quantityRefunded: qtyRefunded,
          lineRefundExVat: toMoneyString(lineRefundExVat),
          lineVatReversed: toMoneyString(lineVatReversed),
          unitCostSnapshot: item.unitCostSnapshot,
          cogsReversedAmount: toMoneyString(cogsReversed),
          damagedCostMemo: toMoneyString(damagedMemo),
        });
      }

      const deliverySplit =
        sr.refundDelivery && sr.orderDeliveryVatIncl.gt(ZERO)
          ? extractVatFromInclusive(sr.orderDeliveryVatIncl, vatRate)
          : { grossInclusive: ZERO, exVat: ZERO, vatAmount: ZERO };

      // Nigerian payment gateways rarely refund card fees (~12% chance of full/partial fee reversal on quick refunds)
      const paymentFeeReversed =
        sr.refundDelivery && rng.chance(0.15)
          ? round2(sr.orderPaymentGatewayFee.mul(0.5))
          : ZERO;

      const primaryDisposition =
        dispositionSet.size > 1
          ? "mixed"
          : (Array.from(dispositionSet)[0] as "restocked" | "damaged_non_restock" | "goodwill_partial");

      const orderRecord = orders.find((o) => o.id === sr.orderId)!;
      const isFullOrderRefund =
        builtRefundItems.length === orderItems.filter((oi) => oi.orderId === sr.orderId).length &&
        sr.items.every((it) => !it.isPartialLine && it.disposition !== "goodwill_partial");

      orderRecord.status = isFullOrderRefund ? "refunded" : "partially_refunded";

      refunds.push({
        id: refundId,
        refundNumber: `REF-${dateStr.slice(0, 4)}-${String(refundCounter).padStart(5, "0")}`,
        orderId: sr.orderId,
        refundedAt,
        refundDateWat: dateStr,
        refundScope: isFullOrderRefund ? "full" : "partial",
        primaryDisposition,
        merchandiseRefundExVat: toMoneyString(sumMerchRefundExVat),
        merchandiseVatReversed: toMoneyString(sumMerchVatReversed),
        deliveryFeeRefundVatIncl: toMoneyString(deliverySplit.grossInclusive),
        deliveryFeeRefundExVat: toMoneyString(deliverySplit.exVat),
        deliveryVatReversed: toMoneyString(deliverySplit.vatAmount),
        paymentFeeReversed: toMoneyString(paymentFeeReversed),
        reasonCode: sr.reasonCode,
        notes: `Refund processed on ${dateStr} for order ${sr.orderNumber}`,
      });

      refundItems.push(...builtRefundItems);
    }

    // C. Daily Paid Marketing Spend (only active campaigns on dateStr)
    const activeCampaignsToday = MARKETING_CAMPAIGNS.filter(
      (cmp) => dateStr >= cmp.startDate && (cmp.endDate === null || dateStr <= cmp.endDate)
    );

    for (const cmp of activeCampaignsToday) {
      const channelId = channelIdBySlug.get(cmp.channelSlug)!;
      const chDef = MARKETING_CHANNELS.find((c) => c.slug === cmp.channelSlug)!;
      const rawGrossSpend = rng.int(cmp.dailySpendMinNgn, cmp.dailySpendMaxNgn);
      const hasValidVatInvoice = rng.chance(chDef.hasValidVatInvoiceRate);
      const vatSplit = splitInputVat({
        grossAmountPaid: rawGrossSpend,
        vatRate,
        supplierChargedVat: true,
        regimeAllowsRecovery: taxProfile.inputVatRecoverableServices,
        hasValidVatInvoice,
      });

      const impressions = Math.round(rawGrossSpend * (0.45 + rng.next() * 0.35));
      const ctr = cmp.channelSlug === "google_search" ? 0.032 : cmp.channelSlug === "email_sms" ? 0.048 : 0.015;
      const clicks = Math.min(impressions, Math.max(1, Math.round(impressions * ctr * (0.8 + rng.next() * 0.4))));

      marketingSpendDaily.push({
        id: deterministicUuid("marketing_spend", `${cmp.campaignCode}:${dateStr}`),
        channelId,
        campaignId: campaignIdByCode.get(cmp.campaignCode)!,
        spendDate: dateStr,
        grossAmountPaid: toMoneyString(vatSplit.grossAmountPaid),
        recoverableInputVat: toMoneyString(vatSplit.recoverableInputVat),
        nonRecoverableVatIncluded: toMoneyString(vatSplit.nonRecoverableVatIncluded),
        spendAmount: toMoneyString(vatSplit.recognizedAmount),
        hasValidVatInvoice,
        vatRecoveryEligibility: vatSplit.eligibility,
        impressions,
        clicks,
        notes: null,
      });
    }

    // D. Place Today's Orders
    const todayOrderTarget = dailyOrderCounts[dayIdx]!;
    for (let k = 0; k < todayOrderTarget; k++) {
      orderCounter += 1;
      const orderId = deterministicUuid("order", orderCounter);
      const orderNumber = `ORD-${dateStr.slice(0, 4)}-${String(orderCounter).padStart(5, "0")}`;
      const orderedAt = formatWatTimestamp(dateStr, rng.int(8, 22), rng.int(0, 59), rng.int(0, 59));

      // Customer pick (bias toward repeat purchases in year 2 while ensuring broad coverage across 500 customers)
      let customerIdx: number;
      if (customerSeenFirstOrder.size < 450 && rng.chance(0.32)) {
        customerIdx = rng.int(0, customerDrafts.length - 1);
      } else if (dateStr >= "2026-09-01" && customerSeenFirstOrder.size < customerDrafts.length) {
        const unseenIdx = customerDrafts.findIndex((c) => !customerSeenFirstOrder.has(c.id));
        customerIdx = unseenIdx >= 0 ? unseenIdx : rng.int(0, customerDrafts.length - 1);
      } else {
        customerIdx = rng.int(0, customerDrafts.length - 1);
      }
      const customer = customerDrafts[customerIdx]!;
      const isFirstCustomerOrder = !customerSeenFirstOrder.has(customer.id);
      if (isFirstCustomerOrder) {
        customerSeenFirstOrder.add(customer.id);
        customer.firstOrderDateWat = dateStr;
      }

      // Single-touch last-click attribution (~30% Organic/Direct, ~70% active campaigns)
      let marketingChannelId: string;
      let campaignId: string | null = null;
      if (activeCampaignsToday.length === 0 || rng.chance(0.30)) {
        marketingChannelId = channelIdBySlug.get("organic_direct")!;
      } else {
        const pickedCampaign = rng.weightedPick(
          activeCampaignsToday.map((c) => ({ value: c, weight: c.attributionWeight }))
        );
        marketingChannelId = channelIdBySlug.get(pickedCampaign.channelSlug)!;
        campaignId = campaignIdByCode.get(pickedCampaign.campaignCode)!;
      }

      // Select 1..4 in-stock variants (keeping slow tier stagnant in Oct-Nov 2026)
      const availableVariants = variantMetas.filter((vm) => {
        if (vm.demandTier === "slow" && dateStr >= "2026-09-25") return false;
        return ledger.getState(vm.id).onHandQty > 0;
      });
      if (availableVariants.length === 0) {
        throw new Error(`No available in-stock variants on ${dateStr}`);
      }

      const desiredItemLines = rng.weightedPick([
        { value: 1, weight: 40 },
        { value: 2, weight: 42 },
        { value: 3, weight: 15 },
        { value: 4, weight: 3 },
      ]);

      const chosenVariantIds = new Set<string>();
      const itemLinesForOrder: Array<{
        orderItemId: string;
        variantMeta: InternalVariantMeta;
        quantity: number;
        lineGrossVatIncl: Decimal;
        lineDiscountVatIncl: Decimal;
        lineGrossExVat: Decimal;
        lineDiscountExVat: Decimal;
        lineNetExVat: Decimal;
        lineVatAmount: Decimal;
        unitCostSnapshot: string;
        lineCogsTotal: string;
      }> = [];

      const isPromoOrder =
        rng.chance(dateStr.slice(5, 7) === "11" || dateStr.slice(5, 7) === "12" ? 0.28 : 0.14);
      const discountPct = isPromoOrder ? rng.pick([5, 10, 12, 15]) : 0;

      for (let lineIdx = 0; lineIdx < desiredItemLines; lineIdx++) {
        const candidates = availableVariants.filter((vm) => !chosenVariantIds.has(vm.id));
        if (candidates.length === 0) break;

        const picked = rng.weightedPick(
          candidates.map((vm) => ({
            value: vm,
            weight:
              vm.demandTier === "hero"
                ? 5.0
                : vm.demandTier === "slow"
                  ? 0.35
                  : vm.demandTier === "high_return"
                    ? 1.8
                    : 2.0,
          }))
        );
        chosenVariantIds.add(picked.id);
        const onHand = ledger.getState(picked.id).onHandQty;
        const maxQty = Math.min(onHand, picked.retailPriceVatIncl >= 70000 ? 1 : 2);
        const qty = maxQty > 1 && rng.chance(0.18) ? 2 : 1;

        orderItemCounter += 1;
        const orderItemId = deterministicUuid("order_item", orderItemCounter);

        const grossLineIncl = round2(d(picked.retailPriceVatIncl).mul(qty));
        const discountLineIncl =
          discountPct > 0 ? round2(grossLineIncl.mul(discountPct).div(100)) : ZERO;

        const vatSplit = splitMerchandiseLineVat(
          picked.retailPriceVatIncl,
          qty,
          discountLineIncl,
          vatRate
        );

        const { unitCostSnapshot, lineCogsTotal } = ledger.applySaleDeduction({
          variantId: picked.id,
          qtySold: qty,
          orderItemId,
          occurredAt: orderedAt,
          occurredDateWat: dateStr,
        });

        variantOrderUnitsMap.set(picked.id, (variantOrderUnitsMap.get(picked.id) ?? 0) + qty);

        itemLinesForOrder.push({
          orderItemId,
          variantMeta: picked,
          quantity: qty,
          lineGrossVatIncl: vatSplit.lineGrossVatIncl,
          lineDiscountVatIncl: vatSplit.lineDiscountVatIncl,
          lineGrossExVat: vatSplit.lineGrossExVat,
          lineDiscountExVat: vatSplit.lineDiscountExVat,
          lineNetExVat: vatSplit.lineNetExVat,
          lineVatAmount: vatSplit.lineVatAmount,
          unitCostSnapshot,
          lineCogsTotal,
        });
      }

      // Order header aggregates directly from order_items (zero 1-kobo drift)
      const grossMerchVatIncl = itemLinesForOrder.reduce((s, x) => s.plus(x.lineGrossVatIncl), ZERO);
      const discountVatIncl = itemLinesForOrder.reduce((s, x) => s.plus(x.lineDiscountVatIncl), ZERO);
      const netMerchVatIncl = grossMerchVatIncl.minus(discountVatIncl);
      const grossMerchExVat = itemLinesForOrder.reduce((s, x) => s.plus(x.lineGrossExVat), ZERO);
      const discountExVat = itemLinesForOrder.reduce((s, x) => s.plus(x.lineDiscountExVat), ZERO);
      const netMerchExVat = itemLinesForOrder.reduce((s, x) => s.plus(x.lineNetExVat), ZERO);
      const merchVatAmount = itemLinesForOrder.reduce((s, x) => s.plus(x.lineVatAmount), ZERO);

      // Delivery fee logic: free shipping >= ₦95,000 VAT-inclusive, else state rate (7.5% VAT-inclusive)
      const customerCityCfg = CITY_STATES.find((cs) => cs.state === customer.state)!;
      const isFreeShipping = netMerchVatIncl.gte(95000);
      const deliveryCharged = isFreeShipping ? ZERO : d(customerCityCfg.deliveryVatIncl);
      const deliverySplit = extractVatFromInclusive(deliveryCharged, vatRate);

      // Accumulate actual courier cost incurred (even on free shipping!)
      const actualCourierExpenseNgn =
        customer.state === "Lagos" ? rng.int(3000, 4200) : rng.int(5800, 8800);
      if (customer.state === "Lagos") {
        unbilledLagosCourierNgn = unbilledLagosCourierNgn.plus(actualCourierExpenseNgn);
      } else {
        unbilledInterstateCourierNgn = unbilledInterstateCourierNgn.plus(actualCourierExpenseNgn);
      }

      // Payment gateway fee (~1.5% + ₦100 capped at ₦2,000 per Paystack-style transaction)
      const totalCustomerPaid = netMerchVatIncl.plus(deliveryCharged);
      const rawGatewayFee = round2(totalCustomerPaid.mul("0.015").plus(100));
      const paymentGatewayFee = rawGatewayFee.gt(2000) ? d(2000) : rawGatewayFee;

      orders.push({
        id: orderId,
        orderNumber,
        customerId: customer.id,
        marketingChannelId,
        campaignId,
        orderedAt,
        orderDateWat: dateStr,
        status: "delivered",
        currencyCode: "NGN",
        grossMerchandiseVatIncl: toMoneyString(grossMerchVatIncl),
        discountVatIncl: toMoneyString(discountVatIncl),
        grossMerchandiseExVat: toMoneyString(grossMerchExVat),
        discountExVat: toMoneyString(discountExVat),
        netMerchandiseExVat: toMoneyString(netMerchExVat),
        merchandiseVatAmount: toMoneyString(merchVatAmount),
        deliveryFeeCharged: toMoneyString(deliveryCharged),
        deliveryFeeExVat: toMoneyString(deliverySplit.exVat),
        deliveryVatAmount: toMoneyString(deliverySplit.vatAmount),
        paymentGatewayFee: toMoneyString(paymentGatewayFee),
        shippingState: customer.state,
        isFirstCustomerOrder,
      });

      for (const li of itemLinesForOrder) {
        orderItems.push({
          id: li.orderItemId,
          orderId,
          variantId: li.variantMeta.id,
          quantity: li.quantity,
          unitRetailVatIncl: toMoneyString(li.variantMeta.retailPriceVatIncl),
          lineGrossExVat: toMoneyString(li.lineGrossExVat),
          lineDiscountExVat: toMoneyString(li.lineDiscountExVat),
          lineNetExVat: toMoneyString(li.lineNetExVat),
          lineVatAmount: toMoneyString(li.lineVatAmount),
          unitCostSnapshot: li.unitCostSnapshot,
          lineCogsTotal: li.lineCogsTotal,
        });
      }

      // Schedule probabilistic refund 3..18 days later (within <= asOfDate)
      const maxItemReturnProb = Math.max(...itemLinesForOrder.map((li) => li.variantMeta.baseReturnRate));
      if (dateStr <= addDaysIso(asOfDate, -4) && rng.chance(maxItemReturnProb)) {
        const delayDays = rng.int(3, 18);
        const targetRefundDate = addDaysIso(dateStr, delayDays);
        if (targetRefundDate <= asOfDate) {
          const pickedLinesCount =
            itemLinesForOrder.length > 1 && rng.chance(0.75) ? 1 : itemLinesForOrder.length;
          const linesToRefund = itemLinesForOrder.slice(0, pickedLinesCount);

          const scheduledItems = linesToRefund.map((li) => {
            const disposition = rng.weightedPick([
              { value: "restocked" as const, weight: 65 },
              { value: "damaged_non_restock" as const, weight: 20 },
              { value: "goodwill_partial" as const, weight: 15 },
            ]);
            return {
              orderItemId: li.orderItemId,
              variantId: li.variantMeta.id,
              quantity: li.quantity,
              lineNetExVat: li.lineNetExVat,
              lineVatAmount: li.lineVatAmount,
              unitCostSnapshot: li.unitCostSnapshot,
              lineCogsTotal: d(li.lineCogsTotal),
              disposition,
              isPartialLine: li.quantity > 1 && rng.chance(0.4),
            };
          });

          const hasDamaged = scheduledItems.some((s) => s.disposition === "damaged_non_restock");
          const hasGoodwill = scheduledItems.every((s) => s.disposition === "goodwill_partial");
          const reasonCode = hasDamaged
            ? "defective_damaged"
            : hasGoodwill
              ? rng.pick(["goodwill_adjustment", "delivery_delay"] as const)
              : rng.pick(["size_fit", "style_preference"] as const);

          const queue = scheduledRefundsByDate.get(targetRefundDate) ?? [];
          queue.push({
            refundDateWat: targetRefundDate,
            orderId,
            orderNumber,
            orderDeliveryVatIncl: deliveryCharged,
            orderPaymentGatewayFee: paymentGatewayFee,
            items: scheduledItems,
            refundDelivery: pickedLinesCount === itemLinesForOrder.length && !hasGoodwill && rng.chance(0.35),
            reasonCode,
          });
          scheduledRefundsByDate.set(targetRefundDate, queue);
        }
      }
    }

    // E. Semi-weekly Courier Settlement Batches (roughly every 5 days -> ~146 batches * 2 = ~292 entries)
    const isMonthEnd = dateStr === monthLastDay(dateStr.slice(0, 7));
    const dayOfMonth = Number(dateStr.slice(8, 10));
    if (dayOfMonth % 5 === 0 || isMonthEnd) {
      if (unbilledLagosCourierNgn.gt(ZERO)) {
        expenseCounter += 1;
        // Lagos dispatch riders: informal dispatch riders (generally NO valid VAT invoices)
        const vatSplit = splitInputVat({
          grossAmountPaid: unbilledLagosCourierNgn,
          vatRate,
          supplierChargedVat: false,
          regimeAllowsRecovery: taxProfile.inputVatRecoverableServices,
          hasValidVatInvoice: false,
        });
        operatingExpenses.push({
          id: deterministicUuid("opex", expenseCounter),
          expenseDate: dateStr,
          expenseCategoryId: expenseCatIdByCode.get("COURIER_LAGOS")!,
          vendorName: "Lagos Dispatch Rider Network",
          description: `Lagos intra-city rider settlement through ${dateStr}`,
          grossAmountPaid: toMoneyString(vatSplit.grossAmountPaid),
          recoverableInputVat: toMoneyString(vatSplit.recoverableInputVat),
          nonRecoverableVatIncluded: toMoneyString(vatSplit.nonRecoverableVatIncluded),
          amountRecognized: toMoneyString(vatSplit.recognizedAmount),
          hasValidVatInvoice: false,
          vatRecoveryEligibility: vatSplit.eligibility,
          referenceType: "courier_batch",
          referenceId: null,
        });
        unbilledLagosCourierNgn = ZERO;
      }

      if (unbilledInterstateCourierNgn.gt(ZERO)) {
        expenseCounter += 1;
        // Registered logistics providers: mixture (~75%) of valid VAT invoices and non-qualifying docs
        const hasValidInvoice = rng.chance(0.75);
        const vatSplit = splitInputVat({
          grossAmountPaid: unbilledInterstateCourierNgn,
          vatRate,
          supplierChargedVat: true,
          regimeAllowsRecovery: taxProfile.inputVatRecoverableServices,
          hasValidVatInvoice: hasValidInvoice,
        });
        operatingExpenses.push({
          id: deterministicUuid("opex", expenseCounter),
          expenseDate: dateStr,
          expenseCategoryId: expenseCatIdByCode.get("COURIER_INTERSTATE")!,
          vendorName: rng.pick(["GIG Logistics Nigeria", "DHL Express Domestic"]),
          description: `Interstate express courier settlement through ${dateStr}`,
          grossAmountPaid: toMoneyString(vatSplit.grossAmountPaid),
          recoverableInputVat: toMoneyString(vatSplit.recoverableInputVat),
          nonRecoverableVatIncluded: toMoneyString(vatSplit.nonRecoverableVatIncluded),
          amountRecognized: toMoneyString(vatSplit.recognizedAmount),
          hasValidVatInvoice: hasValidInvoice,
          vatRecoveryEligibility: vatSplit.eligibility,
          referenceType: "courier_batch",
          referenceId: null,
        });
        unbilledInterstateCourierNgn = ZERO;
      }
    }

    // F. Monthly Overhead, Warehouse Write-offs (unopened shelf stock), & Non-Operating Entries at Month End
    if (isMonthEnd) {
      const ym = dateStr.slice(0, 7);
      const isYear2 = monthIndex >= 12;

      // 1. Payroll & Operations (VAT-exempt)
      expenseCounter += 1;
      const payrollGross = round2((isYear2 ? 1180000 : 980000) + rng.int(-25000, 35000));
      const payrollSplit = splitInputVat({
        grossAmountPaid: payrollGross,
        vatRate,
        supplierChargedVat: false,
        regimeAllowsRecovery: false,
        hasValidVatInvoice: false,
        isExemptOrZeroRated: true,
      });
      operatingExpenses.push({
        id: deterministicUuid("opex", expenseCounter),
        expenseDate: dateStr,
        expenseCategoryId: expenseCatIdByCode.get("PAYROLL_OPS")!,
        vendorName: "MONARCH Internal Payroll",
        description: `Monthly retail, fulfillment & ops payroll (${ym})`,
        grossAmountPaid: toMoneyString(payrollSplit.grossAmountPaid),
        recoverableInputVat: toMoneyString(payrollSplit.recoverableInputVat),
        nonRecoverableVatIncluded: toMoneyString(payrollSplit.nonRecoverableVatIncluded),
        amountRecognized: toMoneyString(payrollSplit.recognizedAmount),
        hasValidVatInvoice: false,
        vatRecoveryEligibility: payrollSplit.eligibility,
        referenceType: "monthly_payroll",
        referenceId: null,
      });

      // 2. Warehouse Rent & Diesel/Power Utilities (valid VAT invoice from landlord/facilities vendor)
      expenseCounter += 1;
      const rentGross = round2((isYear2 ? 490000 : 420000) + rng.int(-15000, 25000));
      const rentSplit = splitInputVat({
        grossAmountPaid: rentGross,
        vatRate,
        supplierChargedVat: true,
        regimeAllowsRecovery: taxProfile.inputVatRecoverableServices,
        hasValidVatInvoice: true,
      });
      operatingExpenses.push({
        id: deterministicUuid("opex", expenseCounter),
        expenseDate: dateStr,
        expenseCategoryId: expenseCatIdByCode.get("RENT_STUDIO")!,
        vendorName: "Lekki Phase 1 Studio & Power Facilities",
        description: `Warehouse rent, inverter & diesel utilities (${ym})`,
        grossAmountPaid: toMoneyString(rentSplit.grossAmountPaid),
        recoverableInputVat: toMoneyString(rentSplit.recoverableInputVat),
        nonRecoverableVatIncluded: toMoneyString(rentSplit.nonRecoverableVatIncluded),
        amountRecognized: toMoneyString(rentSplit.recognizedAmount),
        hasValidVatInvoice: true,
        vatRecoveryEligibility: rentSplit.eligibility,
        referenceType: "monthly_rent_utilities",
        referenceId: null,
      });

      // 3. Software & Platform (2 vendors/month: registered domestic software + cloud infra)
      const softwareVendors = [
        { name: "Paystack & Nigerian ERP SaaS Suite", gross: isYear2 ? 125000 : 98000, hasInvoice: true },
        { name: "Cloud Hosting & Observability Stack", gross: isYear2 ? 95000 : 78000, hasInvoice: true },
      ];
      for (const sv of softwareVendors) {
        expenseCounter += 1;
        const swSplit = splitInputVat({
          grossAmountPaid: sv.gross,
          vatRate,
          supplierChargedVat: true,
          regimeAllowsRecovery: taxProfile.inputVatRecoverableServices,
          hasValidVatInvoice: sv.hasInvoice,
        });
        operatingExpenses.push({
          id: deterministicUuid("opex", expenseCounter),
          expenseDate: dateStr,
          expenseCategoryId: expenseCatIdByCode.get("SOFTWARE_CLOUD")!,
          vendorName: sv.name,
          description: `Monthly SaaS & infrastructure subscription (${ym})`,
          grossAmountPaid: toMoneyString(swSplit.grossAmountPaid),
          recoverableInputVat: toMoneyString(swSplit.recoverableInputVat),
          nonRecoverableVatIncluded: toMoneyString(swSplit.nonRecoverableVatIncluded),
          amountRecognized: toMoneyString(swSplit.recognizedAmount),
          hasValidVatInvoice: sv.hasInvoice,
          vatRecoveryEligibility: swSplit.eligibility,
          referenceType: "monthly_software",
          referenceId: null,
        });
      }

      // 4. Periodic Warehouse Stock Write-off (only ~18 months out of 24; previously capitalized unsold stock)
      if (monthIndex % 3 !== 0) {
        const writeoffCandidates = variantMetas.filter((vm) => ledger.getState(vm.id).onHandQty >= 6);
        if (writeoffCandidates.length > 0) {
          const pickedWriteoff = rng.pick(writeoffCandidates);
          expenseCounter += 1;
          const opexId = deterministicUuid("opex", expenseCounter);
          const { writeoffAmount } = ledger.applyWarehouseWriteoff({
            variantId: pickedWriteoff.id,
            qtyWrittenOff: 1,
            expenseId: opexId,
            occurredAt: formatWatTimestamp(dateStr, 18, 0, 0),
            occurredDateWat: dateStr,
            notes: `Warehouse inspection damage write-down (${pickedWriteoff.sku})`,
          });

          operatingExpenses.push({
            id: opexId,
            expenseDate: dateStr,
            expenseCategoryId: expenseCatIdByCode.get("WAREHOUSE_WRITEOFF")!,
            vendorName: "Internal Inventory Control",
            description: `Capitalized warehouse shelf damage write-off (${pickedWriteoff.sku})`,
            grossAmountPaid: writeoffAmount,
            recoverableInputVat: "0.00",
            nonRecoverableVatIncluded: "0.00",
            amountRecognized: writeoffAmount,
            hasValidVatInvoice: false,
            vatRecoveryEligibility: "vat_exempt_or_zero_rated",
            referenceType: "warehouse_writeoff",
            referenceId: opexId,
          });
        }
      }

      // 5. Non-Operating Entries (Treasury Interest & Bank/Working Capital Finance Costs)
      nonOperatingEntries.push({
        id: deterministicUuid("non_op_income", ym),
        entryDate: dateStr,
        entryType: "other_income",
        categoryName: "Money Market & Cash Reserve Interest",
        description: `Monthly NGN treasury sweep interest (${ym})`,
        amount: toMoneyString(rng.int(35000, 75000)),
      });

      nonOperatingEntries.push({
        id: deterministicUuid("non_op_finance", ym),
        entryDate: dateStr,
        entryType: "finance_cost",
        categoryName: "Working Capital Facility & Bank Charges",
        description: `Monthly bank maintenance & inventory credit interest (${ym})`,
        amount: toMoneyString(rng.int(60000, 115000)),
      });
    }
  }

  // Finalize variants snapshot from InventoryWacLedger
  const variants = variantMetas.map((vm) => {
    const st = ledger.getState(vm.id);
    return {
      id: vm.id,
      productId: vm.productId,
      sku: vm.sku,
      size: vm.size,
      color: vm.color,
      retailPriceVatIncl: toMoneyString(vm.retailPriceVatIncl),
      currentMovingAvgCost: toUnitCostString(st.movingAvgCost),
      currentInventoryValue: toMoneyString(st.inventoryValue),
      onHandQty: st.onHandQty,
      reorderPoint: vm.reorderPoint,
      isActive: true,
    };
  });

  const customers = customerDrafts.map((c) => ({
    id: c.id,
    customerCode: c.customerCode,
    city: c.city,
    state: c.state,
    firstOrderDateWat: c.firstOrderDateWat,
  }));

  return {
    metadata: {
      id: 1,
      businessName: DATASET_CONFIG.businessName,
      currencyCode: DATASET_CONFIG.currencyCode,
      timezone: DATASET_CONFIG.timezone,
      earliestDate: DATASET_CONFIG.earliestDate,
      asOfDate: DATASET_CONFIG.asOfDate,
      assumedFixedAssetsValue: DATASET_CONFIG.assumedFixedAssetsValue,
      seedVersion,
    },
    taxProfiles: TAX_PROFILES,
    categories,
    products,
    variants,
    inventoryReceipts,
    inventoryReceiptItems,
    inventoryMovements: ledger.movements,
    marketingChannels,
    marketingCampaigns,
    marketingSpendDaily,
    customers,
    orders,
    orderItems,
    refunds,
    refundItems,
    expenseCategories,
    operatingExpenses,
    nonOperatingEntries,
  };
}
