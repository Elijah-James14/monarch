import {
  buildProductRollups,
  getProductInventoryReport,
} from "@/lib/finance/inventory";
import { d } from "@/lib/finance/precision";
import type { AdapterExecutionContext } from "@/lib/ai/adapters/shared";
import { serializePeriodSummary } from "@/lib/ai/adapters/shared";
import type { ValidatedToolArgsMap } from "@/lib/ai/tool-schemas";

export async function executeGetProductProfitability(
  args: ValidatedToolArgsMap["get_product_profitability"],
  execContext: AdapterExecutionContext
) {
  const report = await getProductInventoryReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    filters: {
      categorySlug: args.category_slug,
      collectionName: args.collection_name,
      seasonTag: args.season_tag,
      size: args.size,
      color: args.color,
      sortBy: args.sort_by,
      sortDir: args.sort_dir,
    },
    context: execContext.datasetContext,
  });

  const dirMult = args.sort_dir === "asc" ? 1 : -1;

  const filteredCategories = report.categories
    .filter((c) => !args.category_slug || c.categorySlug === args.category_slug)
    .sort((a, b) => {
      let cmp = 0;
      if (args.sort_by === "net_sales")
        cmp = d(a.netMerchandiseSales).cmp(d(b.netMerchandiseSales));
      else if (args.sort_by === "gross_profit")
        cmp = d(a.merchandiseGrossProfit).cmp(d(b.merchandiseGrossProfit));
      else if (args.sort_by === "margin_pct")
        cmp = d(a.merchandiseGrossMarginPct).cmp(d(b.merchandiseGrossMarginPct));
      else if (args.sort_by === "return_rate")
        cmp = d(a.cohortReturnRatePct).cmp(d(b.cohortReturnRatePct));
      else cmp = a.unitsSold - b.unitsSold;
      return cmp !== 0 ? cmp * dirMult : a.sortOrder - b.sortOrder;
    });

  let products:
    | ReturnType<typeof buildProductRollups>["rollups"]
    | undefined;
  let totalMatchingProductsCount: number | undefined;
  let productRollupNote: string | null = null;

  if (args.grain === "product") {
    const { rollups } = buildProductRollups(
      report.variants,
      report.totals.totalInventoryValuation
    );
    totalMatchingProductsCount = rollups.length;
    const effectiveSortBy =
      args.sort_by === "return_rate" ? "gross_profit" : args.sort_by;
    if (args.sort_by === "return_rate") {
      productRollupNote =
        "Order-cohort return rate sorting applies at category and SKU-variant grain; parent products sorted by Merchandise Gross Profit instead.";
    }
    products = [...rollups]
      .sort((a, b) => {
        let cmp = 0;
        if (effectiveSortBy === "net_sales")
          cmp = d(a.netMerchandiseSales).cmp(d(b.netMerchandiseSales));
        else if (effectiveSortBy === "margin_pct")
          cmp = d(a.merchandiseGrossMarginPct).cmp(d(b.merchandiseGrossMarginPct));
        else if (effectiveSortBy === "units_sold") cmp = a.unitsSold - b.unitsSold;
        else cmp = d(a.merchandiseGrossProfit).cmp(d(b.merchandiseGrossProfit));
        return cmp !== 0 ? cmp * dirMult : a.productName.localeCompare(b.productName);
      })
      .slice(0, args.limit);
  }

  const variants =
    args.grain === "variant"
      ? report.variants.slice(0, args.limit).map((v) => ({
          sku: v.sku,
          productName: v.productName,
          categoryName: v.categoryName,
          collectionName: v.collectionName,
          seasonTag: v.seasonTag,
          size: v.size,
          color: v.color,
          unitsSold: v.unitsSold,
          netMerchandiseSales: v.netMerchandiseSales,
          cogs: v.cogs,
          merchandiseGrossProfit: v.merchandiseGrossProfit,
          merchandiseGrossMarginPct: v.merchandiseGrossMarginPct,
          cohortReturnRatePct: v.cohortReturnRatePct,
          periodPhysicalReturnToSalesPct: v.periodPhysicalReturnToSalesPct,
          damagedCostMemo: v.damagedCostMemo,
          alerts: v.alerts,
        }))
      : undefined;

  return {
    period: serializePeriodSummary(report.period),
    appliedFilters: {
      grain: args.grain,
      category_slug: args.category_slug ?? null,
      collection_name: args.collection_name ?? null,
      season_tag: args.season_tag ?? null,
      size: args.size ?? null,
      color: args.color ?? null,
      sort_by: args.sort_by,
      sort_dir: args.sort_dir,
      limit: args.limit,
    },
    catalogTotals: {
      totalUnitsSold: report.totals.totalUnitsSold,
      grossSales: report.totals.grossSales,
      discounts: report.totals.discounts,
      refunds: report.totals.refunds,
      netMerchandiseSales: report.totals.netMerchandiseSales,
      cogs: report.totals.cogs,
      merchandiseGrossProfit: report.totals.merchandiseGrossProfit,
      merchandiseGrossMarginPct: report.totals.merchandiseGrossMarginPct,
      totalDamagedCostMemo: report.totals.totalDamagedCostMemo,
      totalCohortDamagedCostMemo: report.totals.totalCohortDamagedCostMemo,
    },
    categories: filteredCategories,
    ...(products !== undefined
      ? { products, totalMatchingProductsCount }
      : {}),
    ...(variants !== undefined
      ? { variants, totalMatchingVariantsCount: report.variants.length }
      : {}),
    ...(productRollupNote ? { productRollupNote } : {}),
    returnRateMethodologyDisclosure: report.returnRateMethodologyDisclosure,
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}

export async function executeGetInventoryHealth(
  args: ValidatedToolArgsMap["get_inventory_health"],
  execContext: AdapterExecutionContext
) {
  const report = await getProductInventoryReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    filters: {
      categorySlug: args.category_slug,
      alertStatus: args.alert_status === "all" ? undefined : args.alert_status,
      sortBy: args.sort_by,
      sortDir: args.sort_dir,
    },
    context: execContext.datasetContext,
  });

  const oosQueueSource = args.category_slug
    ? report.outOfStockPrioritized.filter((v) => v.categorySlug === args.category_slug)
    : report.outOfStockPrioritized;

  const outOfStockPriorityQueue = oosQueueSource.slice(0, args.limit).map((v) => ({
    sku: v.sku,
    productName: v.productName,
    categoryName: v.categoryName,
    size: v.size,
    color: v.color,
    reorderPoint: v.reorderPoint,
    trailing30dUnitsSold: v.trailing30dUnitsSold,
    trailing90dUnitsSold: v.trailing90dUnitsSold,
    unitsSoldInPeriod: v.unitsSold,
    movingWeightedAvgCost: v.movingWeightedAvgCost,
  }));

  const filteredAlertVariants = report.variants.slice(0, args.limit).map((v) => ({
    sku: v.sku,
    productName: v.productName,
    categoryName: v.categoryName,
    size: v.size,
    color: v.color,
    onHandQty: v.onHandQty,
    reorderPoint: v.reorderPoint,
    movingWeightedAvgCost: v.movingWeightedAvgCost,
    inventoryValuation: v.inventoryValuation,
    observedHistoryDays: v.observedHistoryDays,
    trailing30dUnitsSold: v.trailing30dUnitsSold,
    trailing90dUnitsSold: v.trailing90dUnitsSold,
    trailingDailyVelocity30d: v.trailingDailyVelocity30d,
    daysOfInventoryCover: v.daysOfInventoryCover,
    daysOfInventoryCover90d: v.daysOfInventoryCover90d,
    cohortReturnRatePct: v.cohortReturnRatePct,
    alerts: v.alerts,
  }));

  return {
    snapshotAsOfDate: report.period.endDate,
    period: serializePeriodSummary(report.period),
    appliedFilters: {
      alert_status: args.alert_status,
      category_slug: args.category_slug ?? null,
      sort_by: args.sort_by,
      sort_dir: args.sort_dir,
      limit: args.limit,
    },
    valuationTotals: {
      totalVariants: report.totals.totalVariants,
      totalOnHandQty: report.totals.totalOnHandQty,
      totalInventoryValuation: report.totals.totalInventoryValuation,
      deadstockCapitalValue: report.totals.deadstockCapitalValue,
      alertCounts: report.totals.alertCounts,
    },
    outOfStockPriorityQueue,
    totalOutOfStockMatchingCount: oosQueueSource.length,
    filteredAlertVariants,
    totalFilteredMatchingCount: report.variants.length,
    velocityAssumptionsDisclosure: report.velocityAssumptionsDisclosure,
    returnRateMethodologyDisclosure: report.returnRateMethodologyDisclosure,
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}
