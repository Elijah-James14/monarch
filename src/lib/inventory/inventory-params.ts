import { z } from "zod";
import {
  buildModuleHref,
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import type {
  InventoryMovementSortKey,
  InventoryMovementTypeFilter,
} from "@/lib/db/queries/reporting";
import type {
  InventorySortField,
  StockAlertType,
  VariantFilterOptions,
} from "@/lib/finance/inventory";
import type { DatasetDateBounds, PeriodPreset } from "@/lib/finance/period";

export const INVENTORY_ALERT_OPTIONS: ReadonlyArray<{
  value: StockAlertType | "all";
  label: string;
}> = [
  { value: "all", label: "All stock states" },
  { value: "OUT_OF_STOCK", label: "Out of stock" },
  { value: "LOW_STOCK", label: "Low stock" },
  { value: "SLOW_MOVING", label: "Slow-moving" },
  { value: "HIGH_RETURN_RISK", label: "High return risk" },
] as const;

export const INVENTORY_SORT_OPTIONS: ReadonlyArray<{
  value: InventorySortField;
  label: string;
}> = [
  { value: "net_sales", label: "Net Merchandise Sales" },
  { value: "gross_profit", label: "Merchandise Gross Profit" },
  { value: "margin_pct", label: "Gross Margin %" },
  { value: "inventory_value", label: "Inventory Valuation" },
  { value: "on_hand_qty", label: "Units On Hand" },
  { value: "velocity_30d", label: "30-Day Velocity" },
  { value: "velocity_90d", label: "90-Day Velocity" },
  { value: "units_sold", label: "Units Sold" },
  { value: "return_rate", label: "Cohort Return Rate %" },
] as const;

export const MOVEMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: InventoryMovementTypeFilter;
  label: string;
}> = [
  { value: "all", label: "All movement types" },
  { value: "purchase_receipt", label: "Purchase receipt" },
  { value: "sale_deduction", label: "Sale deduction" },
  { value: "return_restock", label: "Restocked return" },
  { value: "warehouse_writeoff", label: "Warehouse write-off" },
  { value: "initial_stock", label: "Opening stock" },
  { value: "stock_adjustment", label: "Stock adjustment" },
] as const;

export const MOVEMENT_SORT_OPTIONS: ReadonlyArray<{
  value: InventoryMovementSortKey;
  label: string;
}> = [
  { value: "date_desc", label: "Date (Newest First)" },
  { value: "date_asc", label: "Date (Oldest First)" },
  { value: "value_desc", label: "Value Change (High → Low)" },
  { value: "qty_desc", label: "Qty Delta (High → Low)" },
] as const;

export const MOVEMENT_PAGE_SIZE_OPTIONS = [20, 50] as const;

const AlertSchema = z.enum([
  "all",
  "OUT_OF_STOCK",
  "LOW_STOCK",
  "SLOW_MOVING",
  "HIGH_RETURN_RISK",
]);

const SortFieldSchema = z.enum([
  "net_sales",
  "gross_profit",
  "margin_pct",
  "return_rate",
  "units_sold",
  "on_hand_qty",
  "inventory_value",
  "velocity_30d",
  "velocity_90d",
]);

const SortDirSchema = z.enum(["asc", "desc"]);

const MovementTypeSchema = z.enum([
  "all",
  "initial_stock",
  "purchase_receipt",
  "sale_deduction",
  "return_restock",
  "warehouse_writeoff",
  "stock_adjustment",
]);

const MovementScopeSchema = z.enum(["period", "all"]);
const MovementSortSchema = z.enum(["date_desc", "date_asc", "value_desc", "qty_desc"]);
const UuidSchema = z.string().uuid();

export interface ParsedInventoryFilterState {
  categorySlug?: string;
  collectionName?: string;
  seasonTag?: string;
  size?: string;
  color?: string;
  alertStatus: StockAlertType | "all";
  sortBy: InventorySortField;
  sortDir: "asc" | "desc";
  movementType: InventoryMovementTypeFilter;
  movementScope: "period" | "all";
  movementSearch?: string;
  movementVariantId?: string;
  movementSort: InventoryMovementSortKey;
  movementPage: number;
  movementPageSize: 20 | 50;
}

export interface ParsedInventoryParams {
  periodParams: ParsedOverviewParams;
  filters: ParsedInventoryFilterState;
  notices: string[];
}

function takeFirst(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

export function parseInventorySearchParams(
  raw: RawSearchParams,
  bounds?: DatasetDateBounds
): ParsedInventoryParams {
  const periodParams = parseOverviewSearchParams(raw, bounds);
  const notices: string[] = [];

  const rawAlert = takeFirst(raw.alert);
  let alertStatus: StockAlertType | "all" = "all";
  if (rawAlert !== undefined) {
    const parsed = AlertSchema.safeParse(rawAlert);
    if (parsed.success) {
      alertStatus = parsed.data;
    } else {
      notices.push(`Unrecognized alert filter "${rawAlert}" reset to all.`);
    }
  }

  const rawSort = takeFirst(raw.sort);
  let sortBy: InventorySortField = "net_sales";
  if (rawSort !== undefined) {
    const parsed = SortFieldSchema.safeParse(rawSort);
    if (parsed.success) {
      sortBy = parsed.data;
    } else {
      notices.push(`Unrecognized inventory sort "${rawSort}" defaulted to Net Sales.`);
    }
  }

  const rawDir = takeFirst(raw.dir);
  let sortDir: "asc" | "desc" = "desc";
  if (rawDir !== undefined) {
    const parsed = SortDirSchema.safeParse(rawDir);
    if (parsed.success) sortDir = parsed.data;
  }

  const rawMovType = takeFirst(raw.movType);
  let movementType: InventoryMovementTypeFilter = "all";
  if (rawMovType !== undefined) {
    const parsed = MovementTypeSchema.safeParse(rawMovType);
    if (parsed.success) {
      movementType = parsed.data;
    } else {
      notices.push(`Unrecognized movement type "${rawMovType}" reset to all.`);
    }
  }

  const rawMovScope = takeFirst(raw.movScope);
  let movementScope: "period" | "all" = "period";
  if (rawMovScope !== undefined) {
    const parsed = MovementScopeSchema.safeParse(rawMovScope);
    if (parsed.success) movementScope = parsed.data;
  }

  const rawMovSort = takeFirst(raw.movSort);
  let movementSort: InventoryMovementSortKey = "date_desc";
  if (rawMovSort !== undefined) {
    const parsed = MovementSortSchema.safeParse(rawMovSort);
    if (parsed.success) movementSort = parsed.data;
  }

  const rawMovVariant = takeFirst(raw.movVariant);
  let movementVariantId: string | undefined;
  if (rawMovVariant && rawMovVariant !== "all") {
    const parsed = UuidSchema.safeParse(rawMovVariant);
    if (parsed.success) {
      movementVariantId = parsed.data;
    } else {
      notices.push("Invalid movement SKU variant identifier was cleared.");
    }
  }

  const rawMovPage = takeFirst(raw.movPage);
  const parsedPageNum = rawMovPage ? Number.parseInt(rawMovPage, 10) : 1;
  const movementPage =
    Number.isFinite(parsedPageNum) && parsedPageNum >= 1 ? Math.min(parsedPageNum, 1000) : 1;

  const rawMovSize = takeFirst(raw.movSize);
  const movementPageSize: 20 | 50 = rawMovSize === "50" ? 50 : 20;

  const cleanOpt = (key: string) => {
    const v = takeFirst(raw[key]);
    return v && v !== "all" ? v.slice(0, 64) : undefined;
  };

  const rawMovSearch = takeFirst(raw.movQ);
  const movementSearch = rawMovSearch ? rawMovSearch.slice(0, 64) : undefined;

  return {
    periodParams,
    filters: {
      categorySlug: cleanOpt("category"),
      collectionName: cleanOpt("collection"),
      seasonTag: cleanOpt("season"),
      size: cleanOpt("size"),
      color: cleanOpt("color"),
      alertStatus,
      sortBy,
      sortDir,
      movementType,
      movementScope,
      movementSearch,
      movementVariantId,
      movementSort,
      movementPage,
      movementPageSize,
    },
    notices,
  };
}

export function toVariantFilterOptions(
  state: ParsedInventoryFilterState
): VariantFilterOptions {
  return {
    categorySlug: state.categorySlug,
    collectionName: state.collectionName,
    seasonTag: state.seasonTag,
    size: state.size,
    color: state.color,
    alertStatus: state.alertStatus !== "all" ? state.alertStatus : undefined,
    sortBy: state.sortBy,
    sortDir: state.sortDir,
  };
}

export function toInventoryExtraParams(
  filters: ParsedInventoryFilterState
): Record<string, string | undefined> {
  return {
    category: filters.categorySlug,
    collection: filters.collectionName,
    season: filters.seasonTag,
    size: filters.size,
    color: filters.color,
    alert: filters.alertStatus !== "all" ? filters.alertStatus : undefined,
    sort: filters.sortBy !== "net_sales" ? filters.sortBy : undefined,
    dir: filters.sortDir !== "desc" ? filters.sortDir : undefined,
    movType: filters.movementType !== "all" ? filters.movementType : undefined,
    movScope: filters.movementScope !== "period" ? filters.movementScope : undefined,
    movQ: filters.movementSearch,
    movVariant: filters.movementVariantId,
    movSort: filters.movementSort !== "date_desc" ? filters.movementSort : undefined,
    movPage: filters.movementPage > 1 ? String(filters.movementPage) : undefined,
    movSize: filters.movementPageSize !== 20 ? String(filters.movementPageSize) : undefined,
  };
}

export function hasActiveInventoryFilters(
  filters: ParsedInventoryFilterState
): boolean {
  return (
    Boolean(filters.categorySlug) ||
    Boolean(filters.collectionName) ||
    Boolean(filters.seasonTag) ||
    Boolean(filters.size) ||
    Boolean(filters.color) ||
    filters.alertStatus !== "all" ||
    filters.sortBy !== "net_sales" ||
    filters.sortDir !== "desc"
  );
}

export function hasActiveMovementFilters(
  filters: ParsedInventoryFilterState
): boolean {
  return (
    filters.movementType !== "all" ||
    filters.movementScope !== "period" ||
    Boolean(filters.movementSearch) ||
    Boolean(filters.movementVariantId) ||
    filters.movementSort !== "date_desc" ||
    filters.movementPageSize !== 20
  );
}

export function buildInventoryHref(params: {
  preset: PeriodPreset;
  startDate?: string;
  endDate?: string;
  filters: ParsedInventoryFilterState;
}): string {
  return buildModuleHref({
    basePath: "/inventory",
    preset: params.preset,
    compareMode: "pop",
    startDate: params.startDate,
    endDate: params.endDate,
    extraParams: toInventoryExtraParams(params.filters),
  });
}
