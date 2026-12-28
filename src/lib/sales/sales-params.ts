import { z } from "zod";
import { d, toMoneyString, ZERO } from "@/lib/finance/precision";
import {
  buildModuleHref,
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import type { SalesOrderSortKey } from "@/lib/db/queries/reporting";
import type {
  CompareMode,
  DatasetDateBounds,
  PeriodPreset,
  TimeGranularity,
} from "@/lib/finance/period";

export const ORDER_STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "delivered", label: "Delivered" },
  { value: "fulfilled", label: "Fulfilled" },
  { value: "partially_refunded", label: "Partially Refunded" },
  { value: "refunded", label: "Refunded" },
] as const;

export const ORDER_CUSTOMER_TYPE_OPTIONS = [
  { value: "all", label: "All customers" },
  { value: "new", label: "New customers" },
  { value: "returning", label: "Returning customers" },
] as const;

export const ORDER_SHIPPING_TYPE_OPTIONS = [
  { value: "all", label: "All shipping" },
  { value: "free", label: "Free shipping" },
  { value: "paid", label: "Paid delivery" },
] as const;

export const ORDER_SORT_OPTIONS: ReadonlyArray<{
  value: SalesOrderSortKey;
  label: string;
}> = [
  { value: "order_date_desc", label: "Order date (newest)" },
  { value: "order_date_asc", label: "Order date (oldest)" },
  { value: "net_sales_desc", label: "Net sales (high to low)" },
  { value: "net_sales_asc", label: "Net sales (low to high)" },
  { value: "gross_desc", label: "Gross sales (high to low)" },
  { value: "gross_asc", label: "Gross sales (low to high)" },
  { value: "refunds_desc", label: "Refunds (high to low)" },
  { value: "discounts_desc", label: "Discounts (high to low)" },
] as const;

export const ORDER_PAGE_SIZE_OPTIONS = [10, 20, 25, 50] as const;
export const DEFAULT_ORDER_PAGE_SIZE = 20;

const OrderStatusFilterSchema = z.enum([
  "all",
  "delivered",
  "fulfilled",
  "partially_refunded",
  "refunded",
]);

const OrderCustomerTypeSchema = z.enum(["all", "new", "returning"]);
const OrderShippingTypeSchema = z.enum(["all", "free", "paid"]);
const OrderSortSchema = z.enum([
  "order_date_desc",
  "order_date_asc",
  "gross_desc",
  "gross_asc",
  "net_sales_desc",
  "net_sales_asc",
  "refunds_desc",
  "discounts_desc",
]);

export interface ExplorerFilterParams {
  status: z.infer<typeof OrderStatusFilterSchema>;
  channel?: string;
  state?: string;
  customerType: z.infer<typeof OrderCustomerTypeSchema>;
  shippingType: z.infer<typeof OrderShippingTypeSchema>;
  search?: string;
  sortBy: SalesOrderSortKey;
  page: number;
  pageSize: (typeof ORDER_PAGE_SIZE_OPTIONS)[number];
}

export interface ParsedSalesParams {
  periodParams: ParsedOverviewParams;
  explorer: ExplorerFilterParams;
  explorerNotices: string[];
}

function takeFirst(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

export function parseSalesSearchParams(
  raw: RawSearchParams,
  options?: {
    bounds?: DatasetDateBounds;
    allowedChannels?: readonly string[];
    allowedStates?: readonly string[];
  }
): ParsedSalesParams {
  const periodParams = parseOverviewSearchParams(raw, options?.bounds);
  const explorerNotices: string[] = [];

  const rawStatus = takeFirst(raw.status);
  let status: ExplorerFilterParams["status"] = "all";
  if (rawStatus !== undefined) {
    const parsedStatus = OrderStatusFilterSchema.safeParse(rawStatus);
    if (parsedStatus.success) {
      status = parsedStatus.data;
    } else {
      explorerNotices.push(`Unrecognized order status "${rawStatus}" defaulted to all statuses.`);
    }
  }

  const rawCustomer = takeFirst(raw.customerType);
  let customerType: ExplorerFilterParams["customerType"] = "all";
  if (rawCustomer !== undefined) {
    const parsedCust = OrderCustomerTypeSchema.safeParse(rawCustomer);
    if (parsedCust.success) {
      customerType = parsedCust.data;
    }
  }

  const rawShipping = takeFirst(raw.shippingType);
  let shippingType: ExplorerFilterParams["shippingType"] = "all";
  if (rawShipping !== undefined) {
    const parsedShip = OrderShippingTypeSchema.safeParse(rawShipping);
    if (parsedShip.success) {
      shippingType = parsedShip.data;
    }
  }

  const rawSort = takeFirst(raw.sort);
  let sortBy: SalesOrderSortKey = "order_date_desc";
  if (rawSort !== undefined) {
    const parsedSort = OrderSortSchema.safeParse(rawSort);
    if (parsedSort.success) {
      sortBy = parsedSort.data;
    } else {
      explorerNotices.push(`Unrecognized order sort "${rawSort}" defaulted to newest orders.`);
    }
  }

  const rawChannel = takeFirst(raw.channel);
  let channel: string | undefined;
  if (rawChannel && rawChannel !== "all") {
    if (!options?.allowedChannels || options.allowedChannels.includes(rawChannel)) {
      channel = rawChannel;
    } else if (/^[a-z0-9_]+$/i.test(rawChannel)) {
      explorerNotices.push(`Unknown channel filter "${rawChannel}" was cleared.`);
    }
  }

  const rawState = takeFirst(raw.state);
  let state: string | undefined;
  if (rawState && rawState !== "all") {
    if (!options?.allowedStates || options.allowedStates.includes(rawState)) {
      state = rawState;
    } else {
      explorerNotices.push(`No orders match state "${rawState}"; state filter was cleared.`);
    }
  }

  const rawSearch = takeFirst(raw.q);
  const search = rawSearch ? rawSearch.slice(0, 64) : undefined;

  const rawPage = takeFirst(raw.page);
  let page = 1;
  if (rawPage !== undefined) {
    const parsedNum = Number(rawPage);
    if (Number.isInteger(parsedNum) && parsedNum >= 1 && parsedNum <= 5000) {
      page = parsedNum;
    } else {
      page = 1;
      explorerNotices.push(`Invalid page "${rawPage}" defaulted to page 1.`);
    }
  }

  const rawPageSize = takeFirst(raw.pageSize);
  let pageSize: ExplorerFilterParams["pageSize"] = DEFAULT_ORDER_PAGE_SIZE;
  if (rawPageSize !== undefined) {
    const parsedSize = Number(rawPageSize);
    if ((ORDER_PAGE_SIZE_OPTIONS as readonly number[]).includes(parsedSize)) {
      pageSize = parsedSize as ExplorerFilterParams["pageSize"];
    }
  }

  return {
    periodParams,
    explorer: {
      status,
      channel,
      state,
      customerType,
      shippingType,
      search,
      sortBy,
      page,
      pageSize,
    },
    explorerNotices,
  };
}

export function toExplorerExtraParams(
  explorer: ExplorerFilterParams,
  options?: { includePage?: boolean }
): Record<string, string | undefined> {
  return {
    status: explorer.status !== "all" ? explorer.status : undefined,
    channel: explorer.channel,
    state: explorer.state,
    customerType: explorer.customerType !== "all" ? explorer.customerType : undefined,
    shippingType: explorer.shippingType !== "all" ? explorer.shippingType : undefined,
    q: explorer.search,
    sort: explorer.sortBy !== "order_date_desc" ? explorer.sortBy : undefined,
    pageSize:
      explorer.pageSize !== DEFAULT_ORDER_PAGE_SIZE ? String(explorer.pageSize) : undefined,
    page:
      options?.includePage && explorer.page > 1 ? String(explorer.page) : undefined,
  };
}

export function hasActiveExplorerFilters(explorer: ExplorerFilterParams): boolean {
  return (
    explorer.status !== "all" ||
    Boolean(explorer.channel) ||
    Boolean(explorer.state) ||
    explorer.customerType !== "all" ||
    explorer.shippingType !== "all" ||
    Boolean(explorer.search) ||
    explorer.sortBy !== "order_date_desc" ||
    explorer.pageSize !== DEFAULT_ORDER_PAGE_SIZE
  );
}

export function buildSalesHref(params: {
  preset: PeriodPreset;
  granularity?: TimeGranularity;
  compareMode: CompareMode;
  startDate?: string;
  endDate?: string;
  explorer: ExplorerFilterParams;
  includePage?: boolean;
}): string {
  return buildModuleHref({
    basePath: "/sales",
    preset: params.preset,
    granularity: params.granularity,
    compareMode: params.compareMode,
    startDate: params.startDate,
    endDate: params.endDate,
    extraParams: toExplorerExtraParams(params.explorer, {
      includePage: params.includePage ?? true,
    }),
  });
}

/** Negates strictly positive deduction magnitudes for parenthetical accounting display. */
export function toDeductionDisplay(value: string): string {
  const dec = d(value);
  return dec.gt(ZERO) ? toMoneyString(dec.negated()) : toMoneyString(dec);
}
