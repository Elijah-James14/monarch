import { hasPublicSupabaseEnv } from "@/lib/config/env";
import type { ParsedOverviewParams, RawSearchParams } from "@/lib/dashboard/overview-params";
import {
  fetchDatasetContext,
  fetchInventoryMovementsPage,
  fetchInventoryValuationAsOf,
  fetchVariantPeriodMetrics,
  type DatasetContextInfo,
  type InventoryMovementFeedPage,
} from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import {
  buildProductInventoryAnalytics,
  buildProductRollups,
  type ProductInventoryReport,
  type ProductOverviewCounts,
  type ProductPerformanceRollup,
  type VariantIntelligenceItem,
} from "@/lib/finance/inventory";
import {
  diffDaysInclusive,
  resolveReportingPeriod,
  type ResolvedReportingPeriod,
} from "@/lib/finance/period";
import { d, pctOf, toMoneyString, ZERO } from "@/lib/finance/precision";
import {
  parseInventorySearchParams,
  toVariantFilterOptions,
  type ParsedInventoryFilterState,
} from "./inventory-params";

export interface ValuationCheckpoint {
  date: string;
  label: string;
  totalUnits: number;
  totalValuation: string;
}

export interface AttributeBreakdownItem {
  label: string;
  variantCount: number;
  onHandQty: number;
  inventoryValuation: string;
  unitsSold: number;
  netMerchandiseSales: string;
  cogs: string;
  merchandiseGrossProfit: string;
  merchandiseGrossMarginPct: string;
  shareOfValuationPct: string;
}

export interface CategoryDistributionItem {
  categorySlug: string;
  categoryName: string;
  inventoryValuation: string;
  shareOfValuationPct: string;
  onHandQty: number;
  netMerchandiseSales: string;
  merchandiseGrossMarginPct: string;
}

export {
  buildProductRollups,
  type ProductOverviewCounts,
  type ProductPerformanceRollup,
};

export interface InventoryIntelligenceReadyData {
  status: "ready";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  filters: ParsedInventoryFilterState;
  notices: string[];
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: ProductInventoryReport;
  productCounts: ProductOverviewCounts;
  productRollups: ProductPerformanceRollup[];
  allVariantOptions: Array<{ variantId: string; sku: string; productName: string }>;
  valuationHistory: ValuationCheckpoint[];
  categoryDistribution: CategoryDistributionItem[];
  sizeBreakdown: AttributeBreakdownItem[];
  colorBreakdown: AttributeBreakdownItem[];
  availableSizes: string[];
  availableColors: string[];
  movementsPage: InventoryMovementFeedPage;
  movementsError: string | null;
}

export interface InventoryIntelligenceEmptyData {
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

export interface InventoryIntelligenceUnavailableData {
  status: "unavailable";
  metadata: WorkspaceMetadata;
  reason: string;
}

export type InventoryIntelligenceData =
  | InventoryIntelligenceReadyData
  | InventoryIntelligenceEmptyData
  | InventoryIntelligenceUnavailableData;

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, day] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, day! + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates up to maxCheckpoints (default 12) deterministic snapshot dates spanning [startDate..endDate]
 * so the point-in-time inventory valuation trajectory queries verified MWAC snapshots.
 */
export function buildValuationCheckpointDates(
  startDate: string,
  endDate: string,
  maxCheckpoints = 12
): string[] {
  const span = diffDaysInclusive(startDate, endDate);
  if (span <= 1) return [endDate];
  const steps = Math.min(Math.max(2, maxCheckpoints), span);
  const dates = new Set<string>();
  dates.add(startDate);
  for (let i = 1; i < steps - 1; i++) {
    const offset = Math.round(((span - 1) * i) / (steps - 1));
    dates.add(addDaysIso(startDate, offset));
  }
  dates.add(endDate);
  return Array.from(dates).sort();
}

function aggregateByAttribute(
  variants: readonly VariantIntelligenceItem[],
  pickKey: (v: VariantIntelligenceItem) => string,
  totalValuationStr: string
): AttributeBreakdownItem[] {
  const totalVal = d(totalValuationStr);
  const acc = new Map<
    string,
    {
      variantCount: number;
      onHandQty: number;
      val: ReturnType<typeof d>;
      unitsSold: number;
      netSales: ReturnType<typeof d>;
      cogs: ReturnType<typeof d>;
    }
  >();

  for (const v of variants) {
    const key = pickKey(v);
    const cur = acc.get(key) ?? {
      variantCount: 0,
      onHandQty: 0,
      val: ZERO,
      unitsSold: 0,
      netSales: ZERO,
      cogs: ZERO,
    };
    cur.variantCount += 1;
    cur.onHandQty += v.onHandQty;
    cur.val = cur.val.plus(d(v.inventoryValuation));
    cur.unitsSold += v.unitsSold;
    cur.netSales = cur.netSales.plus(d(v.netMerchandiseSales));
    cur.cogs = cur.cogs.plus(d(v.cogs));
    acc.set(key, cur);
  }

  return Array.from(acc.entries())
    .map(([label, item]) => {
      const gp = item.netSales.minus(item.cogs);
      return {
        label,
        variantCount: item.variantCount,
        onHandQty: item.onHandQty,
        inventoryValuation: toMoneyString(item.val),
        unitsSold: item.unitsSold,
        netMerchandiseSales: toMoneyString(item.netSales),
        cogs: toMoneyString(item.cogs),
        merchandiseGrossProfit: toMoneyString(gp),
        merchandiseGrossMarginPct: pctOf(gp, item.netSales),
        shareOfValuationPct: totalVal.gt(ZERO) ? pctOf(item.val, totalVal) : "0.00",
      };
    })
    .sort(
      (a, b) =>
        d(b.inventoryValuation).cmp(d(a.inventoryValuation)) ||
        b.unitsSold - a.unitsSold ||
        a.label.localeCompare(b.label)
    );
}

function buildValuationCheckpointsReservedAnchor(): void {
  // Parent product aggregation lives in @/lib/finance/inventory (buildProductRollups)
}
void buildValuationCheckpointsReservedAnchor;

/** Pure composition helper built strictly from Milestone 2 inventory analytics. */
export function composeInventoryAnalyticsPayload(input: {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  filters: ParsedInventoryFilterState;
  notices: string[];
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  allVariantsReport: ProductInventoryReport;
  filteredReport: ProductInventoryReport;
  valuationHistory: ValuationCheckpoint[];
  movementsPage?: InventoryMovementFeedPage;
  movementsError?: string | null;
}): InventoryIntelligenceReadyData {
  const {
    metadata,
    params,
    filters,
    notices,
    comparisonCapabilities,
    allVariantsReport,
    filteredReport,
    valuationHistory,
    movementsPage = { totalCount: 0, limit: 20, offset: 0, rows: [] },
    movementsError = null,
  } = input;

  const totalValDec = d(filteredReport.totals.totalInventoryValuation);
  const categoryDistribution: CategoryDistributionItem[] = [
    ...filteredReport.categories,
  ]
    .sort((a, b) => d(b.inventoryValuation).cmp(d(a.inventoryValuation)))
    .map((cat) => ({
      categorySlug: cat.categorySlug,
      categoryName: cat.categoryName,
      inventoryValuation: cat.inventoryValuation,
      shareOfValuationPct: totalValDec.gt(ZERO)
        ? pctOf(d(cat.inventoryValuation), totalValDec)
        : "0.00",
      onHandQty: cat.onHandQty,
      netMerchandiseSales: cat.netMerchandiseSales,
      merchandiseGrossMarginPct: cat.merchandiseGrossMarginPct,
    }));

  const { rollups: productRollups, counts: productCounts } = buildProductRollups(
    allVariantsReport.variants,
    allVariantsReport.totals.totalInventoryValuation
  );

  const sizeBreakdown = aggregateByAttribute(
    allVariantsReport.variants,
    (v) => v.size,
    allVariantsReport.totals.totalInventoryValuation
  );
  const colorBreakdown = aggregateByAttribute(
    allVariantsReport.variants,
    (v) => v.color,
    allVariantsReport.totals.totalInventoryValuation
  );

  const availableSizes = Array.from(
    new Set(allVariantsReport.variants.map((v) => v.size))
  ).sort();
  const availableColors = Array.from(
    new Set(allVariantsReport.variants.map((v) => v.color))
  ).sort();

  const allVariantOptions = [...allVariantsReport.variants]
    .sort((a, b) => a.sku.localeCompare(b.sku))
    .map((v) => ({
      variantId: v.variantId,
      sku: v.sku,
      productName: v.productName,
    }));

  return {
    status: "ready",
    metadata,
    params,
    filters,
    notices,
    comparisonCapabilities,
    report: filteredReport,
    productCounts,
    productRollups,
    allVariantOptions,
    valuationHistory,
    categoryDistribution,
    sizeBreakdown,
    colorBreakdown,
    availableSizes,
    availableColors,
    movementsPage,
    movementsError,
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

export async function getInventoryIntelligenceData(
  rawSearchParams: RawSearchParams = {}
): Promise<InventoryIntelligenceData> {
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

    const parsed = parseInventorySearchParams(rawSearchParams, bounds);
    const period = resolveReportingPeriod({
      bounds,
      preset: parsed.periodParams.preset,
      startDate: parsed.periodParams.startDate,
      endDate: parsed.periodParams.endDate,
      granularity: "monthly",
      compareMode: "none",
    });

    const checkpointDates = buildValuationCheckpointDates(
      period.startDate,
      period.endDate,
      12
    );

    const [variantRows, ...snapshotRowsList] = await Promise.all([
      fetchVariantPeriodMetrics(period.startDate, period.endDate),
      ...checkpointDates.map((dt) => fetchInventoryValuationAsOf(dt)),
    ]);

    if (variantRows.length === 0) {
      return {
        status: "empty",
        metadata,
        params: parsed.periodParams,
        period,
        comparisonCapabilities: {
          yoyAvailable: false,
          yoyUnavailableReason: "Point-in-time snapshot view",
        },
        reason: `No product variants or inventory records exist for ${period.startDate} to ${period.endDate}.`,
      };
    }

    const allVariantsReport = buildProductInventoryAnalytics({
      period,
      rows: variantRows,
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    });

    const filteredReport = buildProductInventoryAnalytics({
      period,
      rows: variantRows,
      filters: toVariantFilterOptions(parsed.filters),
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    });

    const valuationHistory: ValuationCheckpoint[] = checkpointDates.map((dt, idx) => {
      const snap = snapshotRowsList[idx] ?? [];
      const totalUnits = snap.reduce((sum, r) => sum + r.on_hand_qty, 0);
      const totalVal = snap.reduce((sum, r) => sum.plus(d(r.inventory_value)), ZERO);
      return {
        date: dt,
        label: dt,
        totalUnits,
        totalValuation: toMoneyString(totalVal),
      };
    });

    // Resolve variant search matches cleanly from the 120-variant catalog for Movement Explorer
    const searchLower = parsed.filters.movementSearch?.toLowerCase();
    const matchingVariantIds =
      searchLower && searchLower.length > 0
        ? allVariantsReport.variants
            .filter(
              (v) =>
                v.sku.toLowerCase().includes(searchLower) ||
                v.skuPrefix.toLowerCase().includes(searchLower) ||
                v.productName.toLowerCase().includes(searchLower) ||
                v.categoryName.toLowerCase().includes(searchLower) ||
                v.color.toLowerCase().includes(searchLower)
            )
            .map((v) => v.variantId)
        : undefined;

    let movementsPage: InventoryMovementFeedPage = {
      totalCount: 0,
      limit: parsed.filters.movementPageSize,
      offset: (parsed.filters.movementPage - 1) * parsed.filters.movementPageSize,
      rows: [],
    };
    let movementsError: string | null = null;

    try {
      movementsPage = await fetchInventoryMovementsPage({
        startDate:
          parsed.filters.movementScope === "period" ? period.startDate : undefined,
        endDate:
          parsed.filters.movementScope === "period" ? period.endDate : undefined,
        movementType: parsed.filters.movementType,
        variantId: parsed.filters.movementVariantId,
        matchingVariantIds,
        searchText: parsed.filters.movementSearch,
        sortBy: parsed.filters.movementSort,
        limit: parsed.filters.movementPageSize,
        offset: (parsed.filters.movementPage - 1) * parsed.filters.movementPageSize,
      });
    } catch (movErr) {
      console.error("Failed to fetch inventory movement explorer page:", movErr);
      movementsError =
        "Unable to load the inventory movement feed right now. Variant valuation and stock alerts above remain intact.";
    }

    return composeInventoryAnalyticsPayload({
      metadata,
      params: parsed.periodParams,
      filters: parsed.filters,
      notices: parsed.notices,
      comparisonCapabilities: {
        yoyAvailable: false,
        yoyUnavailableReason: "Point-in-time snapshot view",
      },
      allVariantsReport,
      filteredReport,
      valuationHistory,
      movementsPage,
      movementsError,
    });
  } catch (err) {
    console.error("Failed to retrieve MONARCH Inventory Intelligence:", err);
    return {
      status: "unavailable",
      metadata,
      reason:
        "Unable to retrieve the MONARCH inventory ledger right now. No stock or accounting records were modified. Please retry shortly.",
    };
  }
}
