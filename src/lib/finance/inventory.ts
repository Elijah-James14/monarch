import {
  fetchDatasetContext,
  fetchVariantMovements,
  fetchVariantMovementsCount,
  fetchVariantPeriodMetrics,
  type DatasetContextInfo,
  type VariantMovementDbRow,
  type VariantPeriodDbRow,
} from "../db/queries/reporting";
import {
  diffDaysInclusive,
  resolveReportingPeriod,
  type PeriodPreset,
  type ResolvedReportingPeriod,
} from "./period";
import { d, pctOf, round2, round4, toMoneyString, ZERO } from "./precision";

export type StockAlertType =
  | "OUT_OF_STOCK"
  | "LOW_STOCK"
  | "SLOW_MOVING"
  | "HIGH_RETURN_RISK";

export type InventorySortField =
  | "net_sales"
  | "gross_profit"
  | "margin_pct"
  | "return_rate"
  | "units_sold"
  | "on_hand_qty"
  | "inventory_value"
  | "velocity_30d"
  | "velocity_90d";

export interface VariantIntelligenceItem {
  variantId: string;
  sku: string;
  productId: string;
  skuPrefix: string;
  productName: string;
  collectionName: string;
  seasonTag: string;
  categorySlug: string;
  categoryName: string;
  size: string;
  color: string;
  retailPriceVatIncl: string;
  reorderPoint: number;
  unitsSold: number;
  grossSales: string;
  discounts: string;
  /** Merchandise refunds processed on refund_date_wat within period (reconciles to P&L). */
  refunds: string;
  netMerchandiseSales: string;
  cogs: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  /** Physical restocked units on refund_date_wat within period. */
  unitsRestocked: number;
  /** Physical damaged/non-restocked units on refund_date_wat within period. */
  unitsDamagedNonRestock: number;
  /** Goodwill refunds (no physical return) on refund_date_wat within period. */
  goodwillRefundCount: number;
  /** Period physical return units (unitsRestocked + unitsDamagedNonRestock on refund_date_wat). */
  physicalUnitsReturned: number;
  /** Period physical returns divided by period units sold (null when unitsSold = 0 while returns > 0). */
  periodPhysicalReturnToSalesPct: string | null;
  /** Non-additive unrecovered COGS memo for damaged/non-restocked returns on refund_date_wat. */
  damagedCostMemo: string;
  /** Restocked units traced to orders placed inside the reporting window (order_date_wat). */
  cohortUnitsRestocked: number;
  /** Damaged/non-restocked units traced to orders placed inside the reporting window. */
  cohortUnitsDamagedNonRestock: number;
  /** Goodwill refunds traced to orders placed inside the reporting window. */
  cohortGoodwillRefundCount: number;
  /** Order-cohort physical returned units (bounded subset of unitsSold). */
  cohortPhysicalUnitsReturned: number;
  /** Order-cohort refunds (ex-VAT) linked to orders placed inside the reporting window. */
  cohortRefunds: string;
  /** Non-additive unrecovered COGS memo for damaged/non-restocked returns on order_date_wat cohort. */
  cohortDamagedCostMemo: string;
  /** Order-cohort return rate % = cohortPhysicalUnitsReturned / unitsSold * 100. */
  cohortReturnRatePct: string;
  /** Canonical return rate % (aliased strictly to cohortReturnRatePct). */
  returnRatePct: string;
  /** Category benchmark return alert threshold %. */
  returnAlertThresholdPct: string;
  onHandQty: number;
  movingWeightedAvgCost: string;
  inventoryValuation: string;
  firstStockDateWat: string;
  observedHistoryDays: number;
  effective30dWindowDays: number;
  effective60dWindowDays: number;
  effective90dWindowDays: number;
  trailing30dUnitsSold: number;
  trailing60dUnitsSold: number;
  trailing90dUnitsSold: number;
  trailingDailyVelocity30d: string;
  trailingDailyVelocity90d: string;
  /** Primary Days of Inventory Cover strictly on 30d normalized velocity (null if 30d velocity = 0). */
  daysOfInventoryCover: string | null;
  /** Secondary Days of Inventory Cover on 90d normalized velocity (null if 90d velocity = 0). */
  daysOfInventoryCover90d: string | null;
  alerts: StockAlertType[];
}

export interface CategoryRollupItem {
  categorySlug: string;
  categoryName: string;
  sortOrder: number;
  variantCount: number;
  unitsSold: number;
  grossSales: string;
  discounts: string;
  refunds: string;
  netMerchandiseSales: string;
  cogs: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  /** Period physical returns (refund_date_wat within period). */
  physicalUnitsReturned: number;
  /** Order-cohort physical returns (order_date_wat within period). */
  cohortPhysicalUnitsReturned: number;
  /** Non-additive period unrecovered COGS memo for damaged/non-restocked returns (refund_date_wat). */
  damagedCostMemo: string;
  /** Non-additive cohort unrecovered COGS memo for damaged/non-restocked returns (order_date_wat). */
  cohortDamagedCostMemo: string;
  periodPhysicalReturnToSalesPct: string | null;
  cohortReturnRatePct: string;
  returnRatePct: string;
  onHandQty: number;
  inventoryValuation: string;
  outOfStockCount: number;
  lowStockCount: number;
  slowMovingCount: number;
}

export interface VariantFilterOptions {
  categorySlug?: string;
  size?: string;
  color?: string;
  collectionName?: string;
  seasonTag?: string;
  alertStatus?: StockAlertType;
  sortBy?: InventorySortField;
  sortDir?: "asc" | "desc";
  limit?: number;
}

export interface ProductInventoryReport {
  period: ResolvedReportingPeriod;
  appliedFilters: VariantFilterOptions;
  availableCollections: string[];
  availableSeasons: string[];
  returnRateMethodologyDisclosure: string;
  velocityAssumptionsDisclosure: string;
  totals: {
    totalVariants: number;
    totalUnitsSold: number;
    grossSales: string;
    discounts: string;
    refunds: string;
    netMerchandiseSales: string;
    cogs: string;
    merchandiseGrossProfit: string;
    merchandiseGrossMarginPct: string;
    totalOnHandQty: number;
    totalInventoryValuation: string;
    deadstockCapitalValue: string;
    /** Non-additive period damaged/non-restocked COGS memo (never duplicated in OpEx write-offs). */
    totalDamagedCostMemo: string;
    /** Non-additive order-cohort damaged/non-restocked COGS memo. */
    totalCohortDamagedCostMemo: string;
    alertCounts: Record<StockAlertType, number>;
  };
  categories: CategoryRollupItem[];
  variants: VariantIntelligenceItem[];
  /** OUT_OF_STOCK variants ordered by recent 30-day velocity, 90-day velocity tie-breaker, then period units sold. */
  outOfStockPrioritized: VariantIntelligenceItem[];
}

export const VELOCITY_ASSUMPTIONS_DISCLOSURE =
  "Days of Inventory Cover uses primary normalized 30-day trailing velocity (trailing_30d_units_sold / min(30, observed_history_days)) with 90-day normalized velocity surfaced alongside for slower/stocked-out context. SLOW_MOVING alerts require >= 60 observed history days before firing the zero-60d-sales rule and >= 14 observed days before firing the Days of Cover > 180 rule.";

function buildReturnRateDisclosure(periodEndDate: string, asOfDate?: string): string {
  const base =
    "Return Rate % uses Order-Cohort semantics (physical units returned from orders placed in the period divided by units sold in that same period), kept distinct from Period Physical-Return Activity (units restocked/damaged on refund_date_wat matching P&L refund recognition). damagedCostMemo / cohortDamagedCostMemo record non-additive unrecovered COGS for damaged/non-restocked returns whose original COGS stays recognized without duplicate write-offs.";
  if (asOfDate && diffDaysInclusive(periodEndDate, asOfDate) < 21) {
    return `${base} Note: cohort return rates for windows ending near as_of_date (${asOfDate}) may understate final mature returns because recent orders still lie inside the return window.`;
  }
  return base;
}

function unroundedDailyVelocity(units: number, effectiveWindowDays: number) {
  return effectiveWindowDays > 0 ? d(units).div(effectiveWindowDays) : ZERO;
}

function periodActivityPct(physicalReturned: number, unitsSold: number): string | null {
  if (unitsSold > 0) return pctOf(physicalReturned, unitsSold);
  return physicalReturned === 0 ? "0.00" : null;
}

export function buildProductInventoryAnalytics(params: {
  period: ResolvedReportingPeriod;
  rows: readonly VariantPeriodDbRow[];
  filters?: VariantFilterOptions;
  earliestDate?: string;
  asOfDate?: string;
}): ProductInventoryReport {
  const allVariants: VariantIntelligenceItem[] = [];
  const collectionSet = new Set<string>();
  const seasonSet = new Set<string>();
  const categoryMap = new Map<
    string,
    {
      categorySlug: string;
      categoryName: string;
      sortOrder: number;
      variantCount: number;
      unitsSold: number;
      grossSales: ReturnType<typeof d>;
      discounts: ReturnType<typeof d>;
      refunds: ReturnType<typeof d>;
      netSales: ReturnType<typeof d>;
      cogs: ReturnType<typeof d>;
      onHandQty: number;
      inventoryVal: ReturnType<typeof d>;
      physicalUnitsReturned: number;
      cohortPhysicalUnitsReturned: number;
      damagedCostMemo: ReturnType<typeof d>;
      cohortDamagedCostMemo: ReturnType<typeof d>;
      outOfStockCount: number;
      lowStockCount: number;
      slowMovingCount: number;
    }
  >();

  let totalUnitsSold = 0;
  let totalGrossSales = ZERO;
  let totalDiscounts = ZERO;
  let totalRefunds = ZERO;
  let totalNetSales = ZERO;
  let totalCogs = ZERO;
  let totalOnHandQty = 0;
  let totalInventoryValuation = ZERO;
  let deadstockCapitalValue = ZERO;
  let totalDamagedCostMemo = ZERO;
  let totalCohortDamagedCostMemo = ZERO;

  const alertCounts: Record<StockAlertType, number> = {
    OUT_OF_STOCK: 0,
    LOW_STOCK: 0,
    SLOW_MOVING: 0,
    HIGH_RETURN_RISK: 0,
  };

  for (const r of params.rows) {
    collectionSet.add(r.collection_name);
    seasonSet.add(r.season_tag);

    const grossSales = d(r.gross_sales_ex_vat);
    const discounts = d(r.discounts_ex_vat);
    const refunds = d(r.refunds_ex_vat);
    const netSales = d(r.net_sales_before_refunds_ex_vat).minus(refunds);
    const cogs = d(r.gross_cogs).minus(d(r.cogs_reversed));
    const merchGp = netSales.minus(cogs);

    const periodPhysicalReturned = r.units_restocked + r.units_damaged_non_restock;
    const cohortPhysicalReturned = r.cohort_units_restocked + r.cohort_units_damaged_non_restock;
    const cohortReturnRateStr =
      r.units_sold > 0 ? pctOf(cohortPhysicalReturned, r.units_sold) : "0.00";
    const periodReturnActivityStr = periodActivityPct(periodPhysicalReturned, r.units_sold);

    const effectiveHistoryStart =
      params.earliestDate && r.first_stock_date_wat < params.earliestDate
        ? params.earliestDate
        : r.first_stock_date_wat;
    const observedHistoryDays =
      effectiveHistoryStart <= params.period.endDate
        ? diffDaysInclusive(effectiveHistoryStart, params.period.endDate)
        : 0;
    const effective30dWindowDays = observedHistoryDays > 0 ? Math.min(30, observedHistoryDays) : 0;
    const effective60dWindowDays = observedHistoryDays > 0 ? Math.min(60, observedHistoryDays) : 0;
    const effective90dWindowDays = observedHistoryDays > 0 ? Math.min(90, observedHistoryDays) : 0;

    const dailyVel30d = unroundedDailyVelocity(r.trailing_30d_units_sold, effective30dWindowDays);
    const dailyVel90d = unroundedDailyVelocity(r.trailing_90d_units_sold, effective90dWindowDays);
    const rawCover30d = dailyVel30d.gt(ZERO)
      ? d(r.on_hand_qty_as_of_end).div(dailyVel30d)
      : null;
    const rawCover90d = dailyVel90d.gt(ZERO)
      ? d(r.on_hand_qty_as_of_end).div(dailyVel90d)
      : null;

    const daysOfCover = rawCover30d !== null ? round2(rawCover30d).toFixed(2) : null;
    const daysOfCover90d = rawCover90d !== null ? round2(rawCover90d).toFixed(2) : null;

    const invVal = d(r.inventory_value_as_of_end);
    const periodDmgMemo = d(r.period_damaged_cost_memo);
    const cohortDmgMemo = d(r.cohort_damaged_cost_memo);
    const alerts: StockAlertType[] = [];

    if (r.on_hand_qty_as_of_end === 0) {
      alerts.push("OUT_OF_STOCK");
    } else if (r.on_hand_qty_as_of_end <= r.reorder_point) {
      alerts.push("LOW_STOCK");
    }

    const hasFull60dHistory = observedHistoryDays >= 60;
    const hasMin14dCoverHistory = observedHistoryDays >= 14;
    const isSlowMoving =
      r.on_hand_qty_as_of_end > 0 &&
      ((hasFull60dHistory && r.trailing_60d_units_sold === 0) ||
        (hasMin14dCoverHistory && rawCover30d !== null && rawCover30d.gt(180)));
    if (isSlowMoving) {
      alerts.push("SLOW_MOVING");
      deadstockCapitalValue = deadstockCapitalValue.plus(invVal);
    }

    if (
      r.units_sold >= 5 &&
      d(cohortPhysicalReturned).div(r.units_sold).gte(d(r.return_alert_threshold))
    ) {
      alerts.push("HIGH_RETURN_RISK");
    }

    for (const a of alerts) {
      alertCounts[a] += 1;
    }

    const item: VariantIntelligenceItem = {
      variantId: r.variant_id,
      sku: r.sku,
      productId: r.product_id,
      skuPrefix: r.sku_prefix,
      productName: r.product_name,
      collectionName: r.collection_name,
      seasonTag: r.season_tag,
      categorySlug: r.category_slug,
      categoryName: r.category_name,
      size: r.size,
      color: r.color,
      retailPriceVatIncl: toMoneyString(r.retail_price_vat_incl),
      reorderPoint: r.reorder_point,
      unitsSold: r.units_sold,
      grossSales: toMoneyString(grossSales),
      discounts: toMoneyString(discounts),
      refunds: toMoneyString(refunds),
      netMerchandiseSales: toMoneyString(netSales),
      cogs: toMoneyString(cogs),
      merchandiseGrossProfit: toMoneyString(merchGp),
      merchandiseGrossMarginPct: pctOf(merchGp, netSales),
      unitsRestocked: r.units_restocked,
      unitsDamagedNonRestock: r.units_damaged_non_restock,
      goodwillRefundCount: r.goodwill_refund_count,
      physicalUnitsReturned: periodPhysicalReturned,
      periodPhysicalReturnToSalesPct: periodReturnActivityStr,
      damagedCostMemo: toMoneyString(periodDmgMemo),
      cohortUnitsRestocked: r.cohort_units_restocked,
      cohortUnitsDamagedNonRestock: r.cohort_units_damaged_non_restock,
      cohortGoodwillRefundCount: r.cohort_goodwill_refund_count,
      cohortPhysicalUnitsReturned: cohortPhysicalReturned,
      cohortRefunds: toMoneyString(r.cohort_refunds_ex_vat),
      cohortDamagedCostMemo: toMoneyString(cohortDmgMemo),
      cohortReturnRatePct: cohortReturnRateStr,
      returnRatePct: cohortReturnRateStr,
      returnAlertThresholdPct: round2(d(r.return_alert_threshold).mul(100)).toFixed(2),
      onHandQty: r.on_hand_qty_as_of_end,
      movingWeightedAvgCost: d(r.moving_avg_cost_as_of_end).toFixed(4),
      inventoryValuation: toMoneyString(invVal),
      firstStockDateWat: effectiveHistoryStart,
      observedHistoryDays,
      effective30dWindowDays,
      effective60dWindowDays,
      effective90dWindowDays,
      trailing30dUnitsSold: r.trailing_30d_units_sold,
      trailing60dUnitsSold: r.trailing_60d_units_sold,
      trailing90dUnitsSold: r.trailing_90d_units_sold,
      trailingDailyVelocity30d: round2(dailyVel30d).toFixed(2),
      trailingDailyVelocity90d: round2(dailyVel90d).toFixed(2),
      daysOfInventoryCover: daysOfCover,
      daysOfInventoryCover90d: daysOfCover90d,
      alerts,
    };
    allVariants.push(item);

    totalUnitsSold += r.units_sold;
    totalGrossSales = totalGrossSales.plus(grossSales);
    totalDiscounts = totalDiscounts.plus(discounts);
    totalRefunds = totalRefunds.plus(refunds);
    totalNetSales = totalNetSales.plus(netSales);
    totalCogs = totalCogs.plus(cogs);
    totalOnHandQty += r.on_hand_qty_as_of_end;
    totalInventoryValuation = totalInventoryValuation.plus(invVal);
    totalDamagedCostMemo = totalDamagedCostMemo.plus(periodDmgMemo);
    totalCohortDamagedCostMemo = totalCohortDamagedCostMemo.plus(cohortDmgMemo);

    const cat = categoryMap.get(r.category_slug) ?? {
      categorySlug: r.category_slug,
      categoryName: r.category_name,
      sortOrder: r.category_sort_order,
      variantCount: 0,
      unitsSold: 0,
      grossSales: ZERO,
      discounts: ZERO,
      refunds: ZERO,
      netSales: ZERO,
      cogs: ZERO,
      onHandQty: 0,
      inventoryVal: ZERO,
      physicalUnitsReturned: 0,
      cohortPhysicalUnitsReturned: 0,
      damagedCostMemo: ZERO,
      cohortDamagedCostMemo: ZERO,
      outOfStockCount: 0,
      lowStockCount: 0,
      slowMovingCount: 0,
    };
    cat.variantCount += 1;
    cat.unitsSold += r.units_sold;
    cat.grossSales = cat.grossSales.plus(grossSales);
    cat.discounts = cat.discounts.plus(discounts);
    cat.refunds = cat.refunds.plus(refunds);
    cat.netSales = cat.netSales.plus(netSales);
    cat.cogs = cat.cogs.plus(cogs);
    cat.onHandQty += r.on_hand_qty_as_of_end;
    cat.inventoryVal = cat.inventoryVal.plus(invVal);
    cat.physicalUnitsReturned += periodPhysicalReturned;
    cat.cohortPhysicalUnitsReturned += cohortPhysicalReturned;
    cat.damagedCostMemo = cat.damagedCostMemo.plus(periodDmgMemo);
    cat.cohortDamagedCostMemo = cat.cohortDamagedCostMemo.plus(cohortDmgMemo);
    if (alerts.includes("OUT_OF_STOCK")) cat.outOfStockCount += 1;
    if (alerts.includes("LOW_STOCK")) cat.lowStockCount += 1;
    if (alerts.includes("SLOW_MOVING")) cat.slowMovingCount += 1;
    categoryMap.set(r.category_slug, cat);
  }

  const categories: CategoryRollupItem[] = Array.from(categoryMap.values())
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => {
      const gp = c.netSales.minus(c.cogs);
      const cohortRateStr =
        c.unitsSold > 0 ? pctOf(c.cohortPhysicalUnitsReturned, c.unitsSold) : "0.00";
      return {
        categorySlug: c.categorySlug,
        categoryName: c.categoryName,
        sortOrder: c.sortOrder,
        variantCount: c.variantCount,
        unitsSold: c.unitsSold,
        grossSales: toMoneyString(c.grossSales),
        discounts: toMoneyString(c.discounts),
        refunds: toMoneyString(c.refunds),
        netMerchandiseSales: toMoneyString(c.netSales),
        cogs: toMoneyString(c.cogs),
        merchandiseGrossProfit: toMoneyString(gp),
        merchandiseGrossMarginPct: pctOf(gp, c.netSales),
        physicalUnitsReturned: c.physicalUnitsReturned,
        cohortPhysicalUnitsReturned: c.cohortPhysicalUnitsReturned,
        damagedCostMemo: toMoneyString(c.damagedCostMemo),
        cohortDamagedCostMemo: toMoneyString(c.cohortDamagedCostMemo),
        periodPhysicalReturnToSalesPct: periodActivityPct(c.physicalUnitsReturned, c.unitsSold),
        cohortReturnRatePct: cohortRateStr,
        returnRatePct: cohortRateStr,
        onHandQty: c.onHandQty,
        inventoryValuation: toMoneyString(c.inventoryVal),
        outOfStockCount: c.outOfStockCount,
        lowStockCount: c.lowStockCount,
        slowMovingCount: c.slowMovingCount,
      };
    });

  const filters = params.filters ?? {};
  let filtered = allVariants.filter((v) => {
    if (filters.categorySlug && v.categorySlug !== filters.categorySlug) return false;
    if (filters.size && v.size !== filters.size) return false;
    if (filters.color && v.color !== filters.color) return false;
    if (filters.collectionName && v.collectionName !== filters.collectionName) return false;
    if (filters.seasonTag && v.seasonTag !== filters.seasonTag) return false;
    if (filters.alertStatus && !v.alerts.includes(filters.alertStatus)) return false;
    return true;
  });

  const sortBy: InventorySortField = filters.sortBy ?? "net_sales";
  const sortDir = filters.sortDir ?? "desc";
  const dirMult = sortDir === "asc" ? 1 : -1;

  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortBy === "net_sales") cmp = d(a.netMerchandiseSales).cmp(d(b.netMerchandiseSales));
    else if (sortBy === "gross_profit")
      cmp = d(a.merchandiseGrossProfit).cmp(d(b.merchandiseGrossProfit));
    else if (sortBy === "margin_pct")
      cmp = d(a.merchandiseGrossMarginPct).cmp(d(b.merchandiseGrossMarginPct));
    else if (sortBy === "return_rate") cmp = d(a.cohortReturnRatePct).cmp(d(b.cohortReturnRatePct));
    else if (sortBy === "units_sold") cmp = a.unitsSold - b.unitsSold;
    else if (sortBy === "on_hand_qty") cmp = a.onHandQty - b.onHandQty;
    else if (sortBy === "inventory_value")
      cmp = d(a.inventoryValuation).cmp(d(b.inventoryValuation));
    else if (sortBy === "velocity_30d")
      cmp = unroundedDailyVelocity(a.trailing30dUnitsSold, a.effective30dWindowDays).cmp(
        unroundedDailyVelocity(b.trailing30dUnitsSold, b.effective30dWindowDays)
      );
    else if (sortBy === "velocity_90d")
      cmp = unroundedDailyVelocity(a.trailing90dUnitsSold, a.effective90dWindowDays).cmp(
        unroundedDailyVelocity(b.trailing90dUnitsSold, b.effective90dWindowDays)
      );
    if (cmp !== 0) return cmp * dirMult;
    return a.sku.localeCompare(b.sku);
  });

  if (filters.limit && filters.limit > 0) {
    filtered = filtered.slice(0, filters.limit);
  }

  const outOfStockPrioritized = allVariants
    .filter((v) => v.alerts.includes("OUT_OF_STOCK"))
    .sort((a, b) => {
      const vel30Cmp = unroundedDailyVelocity(
        b.trailing30dUnitsSold,
        b.effective30dWindowDays
      ).cmp(unroundedDailyVelocity(a.trailing30dUnitsSold, a.effective30dWindowDays));
      if (vel30Cmp !== 0) return vel30Cmp;
      const vel90Cmp = unroundedDailyVelocity(
        b.trailing90dUnitsSold,
        b.effective90dWindowDays
      ).cmp(unroundedDailyVelocity(a.trailing90dUnitsSold, a.effective90dWindowDays));
      if (vel90Cmp !== 0) return vel90Cmp;
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      return a.sku.localeCompare(b.sku);
    });

  const totalGp = totalNetSales.minus(totalCogs);

  return {
    period: params.period,
    appliedFilters: { ...filters },
    availableCollections: Array.from(collectionSet).sort(),
    availableSeasons: Array.from(seasonSet).sort(),
    returnRateMethodologyDisclosure: buildReturnRateDisclosure(
      params.period.endDate,
      params.asOfDate
    ),
    velocityAssumptionsDisclosure: VELOCITY_ASSUMPTIONS_DISCLOSURE,
    totals: {
      totalVariants: allVariants.length,
      totalUnitsSold,
      grossSales: toMoneyString(totalGrossSales),
      discounts: toMoneyString(totalDiscounts),
      refunds: toMoneyString(totalRefunds),
      netMerchandiseSales: toMoneyString(totalNetSales),
      cogs: toMoneyString(totalCogs),
      merchandiseGrossProfit: toMoneyString(totalGp),
      merchandiseGrossMarginPct: pctOf(totalGp, totalNetSales),
      totalOnHandQty,
      totalInventoryValuation: toMoneyString(totalInventoryValuation),
      deadstockCapitalValue: toMoneyString(deadstockCapitalValue),
      totalDamagedCostMemo: toMoneyString(totalDamagedCostMemo),
      totalCohortDamagedCostMemo: toMoneyString(totalCohortDamagedCostMemo),
      alertCounts,
    },
    categories,
    variants: filtered,
    outOfStockPrioritized,
  };
}

export async function getProductInventoryReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  filters?: VariantFilterOptions;
  context?: DatasetContextInfo;
}): Promise<ProductInventoryReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const period = resolveReportingPeriod({
    bounds: { earliestDate: context.earliestDate, asOfDate: context.asOfDate },
    preset: params?.preset,
    startDate: params?.startDate,
    endDate: params?.endDate,
    granularity: "monthly",
    compareMode: "none",
  });

  const rows = await fetchVariantPeriodMetrics(period.startDate, period.endDate);
  return buildProductInventoryAnalytics({
    period,
    rows,
    filters: params?.filters,
    earliestDate: context.earliestDate,
    asOfDate: context.asOfDate,
  });
}

export interface VariantMovementLedgerPage {
  variantId: string;
  totalCount: number;
  rows: VariantMovementDbRow[];
}

export interface ProductPerformanceRollup {
  productId: string;
  skuPrefix: string;
  productName: string;
  categorySlug: string;
  categoryName: string;
  collectionName: string;
  seasonTag: string;
  variantCount: number;
  unitsSold: number;
  netMerchandiseSales: string;
  cogs: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  onHandQty: number;
  weightedAvgUnitCost: string;
  inventoryValuation: string;
  shareOfValuationPct: string;
  trailing30dUnitsSold: number;
  outOfStockVariants: number;
  lowStockVariants: number;
  slowMovingVariants: number;
  highReturnVariants: number;
}

export interface ProductOverviewCounts {
  totalProducts: number;
  activeStockedProducts: number;
  outOfStockProducts: number;
  lowStockProducts: number;
  slowMovingProducts: number;
  activeStockedSkus: number;
}

/**
 * Pure decimal-safe aggregator rolling variant metrics up to the parent Product level.
 * Shared across the /inventory module and AI BI adapters so totals match identically.
 */
export function buildProductRollups(
  variants: readonly VariantIntelligenceItem[],
  totalInventoryValuationStr: string
): {
  rollups: ProductPerformanceRollup[];
  counts: ProductOverviewCounts;
} {
  const totalVal = d(totalInventoryValuationStr);
  const byProduct = new Map<
    string,
    {
      productId: string;
      skuPrefix: string;
      productName: string;
      categorySlug: string;
      categoryName: string;
      collectionName: string;
      seasonTag: string;
      variantCount: number;
      unitsSold: number;
      netSales: ReturnType<typeof d>;
      cogs: ReturnType<typeof d>;
      onHandQty: number;
      inventoryVal: ReturnType<typeof d>;
      trailing30dUnitsSold: number;
      outOfStockVariants: number;
      lowStockVariants: number;
      slowMovingVariants: number;
      highReturnVariants: number;
    }
  >();

  let activeStockedSkus = 0;

  for (const v of variants) {
    if (v.onHandQty > 0) activeStockedSkus += 1;

    const cur = byProduct.get(v.productId) ?? {
      productId: v.productId,
      skuPrefix: v.skuPrefix,
      productName: v.productName,
      categorySlug: v.categorySlug,
      categoryName: v.categoryName,
      collectionName: v.collectionName,
      seasonTag: v.seasonTag,
      variantCount: 0,
      unitsSold: 0,
      netSales: ZERO,
      cogs: ZERO,
      onHandQty: 0,
      inventoryVal: ZERO,
      trailing30dUnitsSold: 0,
      outOfStockVariants: 0,
      lowStockVariants: 0,
      slowMovingVariants: 0,
      highReturnVariants: 0,
    };

    cur.variantCount += 1;
    cur.unitsSold += v.unitsSold;
    cur.netSales = cur.netSales.plus(d(v.netMerchandiseSales));
    cur.cogs = cur.cogs.plus(d(v.cogs));
    cur.onHandQty += v.onHandQty;
    cur.inventoryVal = cur.inventoryVal.plus(d(v.inventoryValuation));
    cur.trailing30dUnitsSold += v.trailing30dUnitsSold;
    if (v.alerts.includes("OUT_OF_STOCK")) cur.outOfStockVariants += 1;
    if (v.alerts.includes("LOW_STOCK")) cur.lowStockVariants += 1;
    if (v.alerts.includes("SLOW_MOVING")) cur.slowMovingVariants += 1;
    if (v.alerts.includes("HIGH_RETURN_RISK")) cur.highReturnVariants += 1;
    byProduct.set(v.productId, cur);
  }

  let activeStockedProducts = 0;
  let outOfStockProducts = 0;
  let lowStockProducts = 0;
  let slowMovingProducts = 0;

  const rollups: ProductPerformanceRollup[] = Array.from(byProduct.values())
    .map((p) => {
      if (p.onHandQty > 0) activeStockedProducts += 1;
      if (p.outOfStockVariants > 0) outOfStockProducts += 1;
      if (p.lowStockVariants > 0) lowStockProducts += 1;
      if (p.slowMovingVariants > 0) slowMovingProducts += 1;

      const gp = p.netSales.minus(p.cogs);
      const weightedAvgUnitCost =
        p.onHandQty > 0 ? round4(p.inventoryVal.div(p.onHandQty)).toFixed(4) : "0.0000";

      return {
        productId: p.productId,
        skuPrefix: p.skuPrefix,
        productName: p.productName,
        categorySlug: p.categorySlug,
        categoryName: p.categoryName,
        collectionName: p.collectionName,
        seasonTag: p.seasonTag,
        variantCount: p.variantCount,
        unitsSold: p.unitsSold,
        netMerchandiseSales: toMoneyString(p.netSales),
        cogs: toMoneyString(p.cogs),
        merchandiseGrossProfit: toMoneyString(gp),
        merchandiseGrossMarginPct: pctOf(gp, p.netSales),
        onHandQty: p.onHandQty,
        weightedAvgUnitCost,
        inventoryValuation: toMoneyString(p.inventoryVal),
        shareOfValuationPct: totalVal.gt(ZERO) ? pctOf(p.inventoryVal, totalVal) : "0.00",
        trailing30dUnitsSold: p.trailing30dUnitsSold,
        outOfStockVariants: p.outOfStockVariants,
        lowStockVariants: p.lowStockVariants,
        slowMovingVariants: p.slowMovingVariants,
        highReturnVariants: p.highReturnVariants,
      };
    })
    .sort(
      (a, b) =>
        d(b.inventoryValuation).cmp(d(a.inventoryValuation)) ||
        d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
        a.productName.localeCompare(b.productName)
    );

  return {
    rollups,
    counts: {
      totalProducts: rollups.length,
      activeStockedProducts,
      outOfStockProducts,
      lowStockProducts,
      slowMovingProducts,
      activeStockedSkus,
    },
  };
}

export async function getVariantMovementLedger(params: {
  variantId: string;
  limit?: number;
  offset?: number;
}): Promise<VariantMovementLedgerPage> {
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 200);
  const offset = Math.max(params.offset ?? 0, 0);
  const rows = await fetchVariantMovements(params.variantId, limit, offset);
  const totalCount =
    rows.length > 0
      ? rows[0]!.total_count
      : offset > 0
        ? await fetchVariantMovementsCount(params.variantId)
        : 0;
  return {
    variantId: params.variantId,
    totalCount,
    rows,
  };
}
