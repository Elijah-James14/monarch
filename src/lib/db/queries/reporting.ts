import { cache } from "react";
import { z } from "zod";
import { createReadOnlyAnonClient } from "../client";
import { d, toMoneyString } from "../../finance/precision";
import type { TaxProfileRecord } from "../../finance/vat-and-tax";

const NumericStringSchema = z.string().regex(/^-?\d+(\.\d+)?$/);

const TRANSIENT_TRANSPORT_ERROR_RE =
  /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|TimeoutError|AbortError|aborted|socket hang up/i;

function isTransientTransportMessage(message: string): boolean {
  return TRANSIENT_TRANSPORT_ERROR_RE.test(message);
}

/**
 * Executes an idempotent read-only Supabase query/RPC with bounded retries strictly
 * on transient HTTP/TLS transport drops (never retrying SQL or permission errors).
 */
async function executeReadOnlyWithRetry<T>(
  operationLabel: string,
  runner: () => Promise<{ data: T | null; error: { message: string } | null }>
): Promise<T | null> {
  const backoffsMs = [250, 750];

  for (let attempt = 0; attempt <= backoffsMs.length; attempt++) {
    try {
      const res = await runner();
      if (!res.error) {
        return res.data;
      }
      if (isTransientTransportMessage(res.error.message) && attempt < backoffsMs.length) {
        await new Promise((resolve) => setTimeout(resolve, backoffsMs[attempt]));
        continue;
      }
      throw new Error(`${operationLabel} failed: ${res.error.message}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isTransientTransportMessage(msg) && attempt < backoffsMs.length) {
        await new Promise((resolve) => setTimeout(resolve, backoffsMs[attempt]));
        continue;
      }
      throw err;
    }
  }

  throw new Error(`${operationLabel} failed after transient retries`);
}

const DatasetMetadataRowSchema = z.object({
  business_name: z.string(),
  currency_code: z.string(),
  timezone: z.string(),
  earliest_date: z.string(),
  as_of_date: z.string(),
  assumed_fixed_assets_value: NumericStringSchema,
  seed_version: z.string(),
});

const TaxProfileRowSchema = z.object({
  regime_code: z.string(),
  profile_name: z.string(),
  effective_from: z.string(),
  effective_to: z.string().nullable(),
  vat_rate: NumericStringSchema,
  vat_inclusive_pricing: z.boolean(),
  input_vat_recoverable_goods: z.boolean(),
  input_vat_recoverable_services: z.boolean(),
  small_company_turnover_threshold: NumericStringSchema,
  small_company_fixed_assets_threshold: NumericStringSchema.nullable(),
  medium_company_turnover_threshold: NumericStringSchema.nullable(),
  medium_cit_rate: NumericStringSchema.nullable(),
  standard_cit_rate: NumericStringSchema,
  tertiary_education_tax_rate: NumericStringSchema,
  development_levy_rate: NumericStringSchema,
  methodology_notes: z.string(),
});

export interface DatasetContextInfo {
  businessName: string;
  currencyCode: string;
  timezone: string;
  earliestDate: string;
  asOfDate: string;
  assumedFixedAssetsValue: string;
  seedVersion: string;
  taxProfiles: TaxProfileRecord[];
}

export const fetchDatasetContext = cache(async (): Promise<DatasetContextInfo> => {
  const client = createReadOnlyAnonClient();

  const [metaData, taxRows] = await Promise.all([
    executeReadOnlyWithRetry<Record<string, unknown>>(
      "Failed to fetch dataset_metadata",
      async () =>
        await client
          .from("dataset_metadata")
          .select(
            "business_name, currency_code, timezone, earliest_date, as_of_date, assumed_fixed_assets_value, seed_version"
          )
          .eq("id", 1)
          .single()
    ),
    executeReadOnlyWithRetry<Array<Record<string, unknown>>>(
      "Failed to fetch tax_profiles",
      async () =>
        await client
          .from("tax_profiles")
          .select(
            "regime_code, profile_name, effective_from, effective_to, vat_rate, vat_inclusive_pricing, input_vat_recoverable_goods, input_vat_recoverable_services, small_company_turnover_threshold, small_company_fixed_assets_threshold, medium_company_turnover_threshold, medium_cit_rate, standard_cit_rate, tertiary_education_tax_rate, development_levy_rate, methodology_notes"
          )
          .eq("is_active", true)
          .order("effective_from", { ascending: true })
    ),
  ]);

  if (!metaData) {
    throw new Error("Failed to fetch dataset_metadata: no metadata row returned");
  }

  // Note: PostgREST returns NUMERIC as JSON numbers when selected directly on tables unless cast,
  // so normalize string/number safely via toMoneyString() before NumericStringSchema validation.
  const metaRaw = {
    ...metaData,
    assumed_fixed_assets_value: toMoneyString(String(metaData.assumed_fixed_assets_value)),
  };
  const meta = DatasetMetadataRowSchema.parse(metaRaw);

  const taxProfiles: TaxProfileRecord[] = (taxRows ?? []).map((row) => {
    const parsed = TaxProfileRowSchema.parse({
      ...row,
      vat_rate: String(row.vat_rate),
      small_company_turnover_threshold: String(row.small_company_turnover_threshold),
      small_company_fixed_assets_threshold:
        row.small_company_fixed_assets_threshold === null
          ? null
          : String(row.small_company_fixed_assets_threshold),
      medium_company_turnover_threshold:
        row.medium_company_turnover_threshold === null
          ? null
          : String(row.medium_company_turnover_threshold),
      medium_cit_rate: row.medium_cit_rate === null ? null : String(row.medium_cit_rate),
      standard_cit_rate: String(row.standard_cit_rate),
      tertiary_education_tax_rate: String(row.tertiary_education_tax_rate),
      development_levy_rate: String(row.development_levy_rate),
    });

    return {
      regimeCode: parsed.regime_code,
      profileName: parsed.profile_name,
      effectiveFrom: parsed.effective_from,
      effectiveTo: parsed.effective_to,
      vatRate: parsed.vat_rate,
      vatInclusivePricing: parsed.vat_inclusive_pricing,
      inputVatRecoverableGoods: parsed.input_vat_recoverable_goods,
      inputVatRecoverableServices: parsed.input_vat_recoverable_services,
      smallCompanyTurnoverThreshold: parsed.small_company_turnover_threshold,
      smallCompanyFixedAssetsThreshold: parsed.small_company_fixed_assets_threshold,
      mediumCompanyTurnoverThreshold: parsed.medium_company_turnover_threshold,
      mediumCitRate: parsed.medium_cit_rate,
      standardCitRate: parsed.standard_cit_rate,
      tertiaryEducationTaxRate: parsed.tertiary_education_tax_rate,
      developmentLevyRate: parsed.development_levy_rate,
      methodologyNotes: parsed.methodology_notes,
    };
  });

  return {
    businessName: meta.business_name,
    currencyCode: meta.currency_code,
    timezone: meta.timezone,
    earliestDate: meta.earliest_date,
    asOfDate: meta.as_of_date,
    assumedFixedAssetsValue: meta.assumed_fixed_assets_value,
    seedVersion: meta.seed_version,
    taxProfiles,
  };
});

const DailyPnlRowSchema = z.object({
  report_date: z.string(),
  order_count: z.number().int(),
  order_item_count: z.number().int(),
  refund_count: z.number().int(),
  gross_merchandise_ex_vat: NumericStringSchema,
  discounts_ex_vat: NumericStringSchema,
  merchandise_refunds_ex_vat: NumericStringSchema,
  gross_cogs: NumericStringSchema,
  cogs_reversed_restocked: NumericStringSchema,
  delivery_fee_ex_vat: NumericStringSchema,
  delivery_fee_refund_ex_vat: NumericStringSchema,
  payment_gateway_fee: NumericStringSchema,
  payment_fee_reversed: NumericStringSchema,
  opex_marketing: NumericStringSchema,
  opex_fulfillment: NumericStringSchema,
  opex_payroll: NumericStringSchema,
  opex_rent: NumericStringSchema,
  opex_software: NumericStringSchema,
  opex_writeoff: NumericStringSchema,
  other_non_operating_income: NumericStringSchema,
  finance_costs: NumericStringSchema,
  output_vat_collected: NumericStringSchema,
  output_vat_reversed: NumericStringSchema,
  recoverable_input_vat_inventory: NumericStringSchema,
  recoverable_input_vat_expenses: NumericStringSchema,
  non_recoverable_vat_costs: NumericStringSchema,
});
export type DailyPnlDbRow = z.infer<typeof DailyPnlRowSchema>;

export async function fetchDailyPnlSeries(
  startDate: string,
  endDate: string
): Promise<DailyPnlDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_daily_pnl_series", async () =>
    await client.rpc("get_daily_pnl_series", {
      p_start_date: startDate,
      p_end_date: endDate,
    })
  );
  return z.array(DailyPnlRowSchema).parse(data ?? []);
}

const SalesCompDailyRowSchema = z.object({
  report_date: z.string(),
  free_shipping_orders: z.number().int(),
  paid_shipping_orders: z.number().int(),
  new_customer_orders: z.number().int(),
  returning_customer_orders: z.number().int(),
  new_customer_net_before_refunds_ex_vat: NumericStringSchema,
  returning_customer_net_before_refunds_ex_vat: NumericStringSchema,
  new_customer_period_refunds_ex_vat: NumericStringSchema,
  returning_customer_period_refunds_ex_vat: NumericStringSchema,
  order_cohort_refunds_ex_vat: NumericStringSchema,
  order_cohort_refunded_orders: z.number().int(),
  new_customer_cohort_refunds_ex_vat: NumericStringSchema,
  returning_customer_cohort_refunds_ex_vat: NumericStringSchema,
  lagos_courier_expense: NumericStringSchema,
  interstate_courier_expense: NumericStringSchema,
});
export type SalesCompDailyDbRow = z.infer<typeof SalesCompDailyRowSchema>;

export async function fetchSalesCompositionDaily(
  startDate: string,
  endDate: string
): Promise<SalesCompDailyDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_sales_composition_daily", async () =>
    await client.rpc("get_sales_composition_daily", {
      p_start_date: startDate,
      p_end_date: endDate,
    })
  );
  return z.array(SalesCompDailyRowSchema).parse(data ?? []);
}

const SalesByStateRowSchema = z.object({
  shipping_state: z.string(),
  order_count: z.number().int(),
  free_shipping_orders: z.number().int(),
  paid_shipping_orders: z.number().int(),
  gross_merchandise_ex_vat: NumericStringSchema,
  discounts_ex_vat: NumericStringSchema,
  period_refunds_ex_vat: NumericStringSchema,
  delivery_fee_charged_ex_vat: NumericStringSchema,
  delivery_fee_refunded_ex_vat: NumericStringSchema,
});
export type SalesByStateDbRow = z.infer<typeof SalesByStateRowSchema>;

export async function fetchSalesByState(
  startDate: string,
  endDate: string
): Promise<SalesByStateDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_sales_by_state", async () =>
    await client.rpc("get_sales_by_state", {
      p_start_date: startDate,
      p_end_date: endDate,
    })
  );
  return z.array(SalesByStateRowSchema).parse(data ?? []);
}

const SalesOrderPageRowSchema = z.object({
  total_count: z.number().int(),
  order_id: z.string().uuid(),
  order_number: z.string(),
  customer_code: z.string(),
  order_date_wat: z.string(),
  status: z.string(),
  channel_slug: z.string(),
  channel_name: z.string(),
  shipping_state: z.string(),
  is_first_customer_order: z.boolean(),
  item_units: z.number().int(),
  category_summary: z.string(),
  gross_merchandise_ex_vat: NumericStringSchema,
  discount_ex_vat: NumericStringSchema,
  net_merchandise_ex_vat: NumericStringSchema,
  delivery_fee_ex_vat: NumericStringSchema,
  delivery_fee_charged: NumericStringSchema,
  delivery_fee_refund_ex_vat: NumericStringSchema,
  payment_gateway_fee: NumericStringSchema,
  merchandise_vat_amount: NumericStringSchema,
  refund_total_ex_vat: NumericStringSchema,
  refund_dispositions: z.string(),
  net_after_refunds_ex_vat: NumericStringSchema,
});
export type SalesOrderPageDbRow = z.infer<typeof SalesOrderPageRowSchema>;

export type SalesOrderSortKey =
  | "order_date_desc"
  | "order_date_asc"
  | "gross_desc"
  | "gross_asc"
  | "net_sales_desc"
  | "net_sales_asc"
  | "refunds_desc"
  | "discounts_desc";

export async function fetchSalesOrdersPage(params: {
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
}): Promise<SalesOrderPageDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_sales_orders_page", async () =>
    await client.rpc("get_sales_orders_page", {
      p_start_date: params.startDate,
      p_end_date: params.endDate,
      p_status: params.status ?? null,
      p_channel_slug: params.channelSlug ?? null,
      p_state: params.state ?? null,
      p_limit: params.limit ?? 25,
      p_offset: params.offset ?? 0,
      p_customer_type: params.customerType ?? null,
      p_shipping_type: params.shippingType ?? null,
      p_search: params.search ?? null,
      p_sort_by: params.sortBy ?? "order_date_desc",
    })
  );
  return z.array(SalesOrderPageRowSchema).parse(data ?? []);
}

export async function fetchSalesOrdersCount(params: {
  startDate: string;
  endDate: string;
  status?: string | null;
  channelSlug?: string | null;
  state?: string | null;
  customerType?: "new" | "returning" | null;
  shippingType?: "free" | "paid" | null;
  search?: string | null;
}): Promise<number> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_sales_orders_count", async () =>
    await client.rpc("get_sales_orders_count", {
      p_start_date: params.startDate,
      p_end_date: params.endDate,
      p_status: params.status ?? null,
      p_channel_slug: params.channelSlug ?? null,
      p_state: params.state ?? null,
      p_customer_type: params.customerType ?? null,
      p_shipping_type: params.shippingType ?? null,
      p_search: params.search ?? null,
    })
  );
  return z.number().int().parse(data ?? 0);
}

const MarketingChannelOptionSchema = z.object({
  slug: z.string(),
  name: z.string(),
  is_paid_channel: z.boolean(),
});
export type MarketingChannelOption = z.infer<typeof MarketingChannelOptionSchema>;

export const fetchMarketingChannelOptions = cache(
  async (): Promise<MarketingChannelOption[]> => {
    const client = createReadOnlyAnonClient();
    const data = await executeReadOnlyWithRetry("fetch_marketing_channel_options", async () =>
      await client
        .from("marketing_channels")
        .select("slug, name, is_paid_channel")
        .order("is_paid_channel", { ascending: false })
        .order("name", { ascending: true })
    );
    return z.array(MarketingChannelOptionSchema).parse(data ?? []);
  }
);

const ProductCategoryOptionSchema = z.object({
  slug: z.string(),
  name: z.string(),
  return_alert_threshold: NumericStringSchema,
  sort_order: z.number().int(),
});
export type ProductCategoryOption = z.infer<typeof ProductCategoryOptionSchema>;

export const fetchProductCategoryOptions = cache(
  async (): Promise<ProductCategoryOption[]> => {
    const client = createReadOnlyAnonClient();
    const data = await executeReadOnlyWithRetry("fetch_product_category_options", async () =>
      await client
        .from("product_categories")
        .select("slug, name, return_alert_threshold, sort_order")
        .order("sort_order", { ascending: true })
    );
    const normalized = (data ?? []).map((row) => ({
      ...row,
      return_alert_threshold: String(row.return_alert_threshold),
    }));
    return z.array(ProductCategoryOptionSchema).parse(normalized);
  }
);

const InventoryValuationAsOfRowSchema = z.object({
  variant_id: z.string().uuid(),
  on_hand_qty: z.number().int(),
  moving_avg_cost: NumericStringSchema,
  inventory_value: NumericStringSchema,
});
export type InventoryValuationAsOfDbRow = z.infer<typeof InventoryValuationAsOfRowSchema>;

export async function fetchInventoryValuationAsOf(
  asOfDate: string
): Promise<InventoryValuationAsOfDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_inventory_valuation_as_of", async () =>
    await client.rpc("get_inventory_valuation_as_of", {
      p_as_of_date: asOfDate,
    })
  );
  return z.array(InventoryValuationAsOfRowSchema).parse(data ?? []);
}

const VariantPeriodRowSchema = z.object({
  variant_id: z.string().uuid(),
  sku: z.string(),
  product_id: z.string().uuid(),
  sku_prefix: z.string(),
  product_name: z.string(),
  collection_name: z.string(),
  season_tag: z.string(),
  category_slug: z.string(),
  category_name: z.string(),
  category_sort_order: z.number().int(),
  return_alert_threshold: NumericStringSchema,
  size: z.string(),
  color: z.string(),
  retail_price_vat_incl: NumericStringSchema,
  reorder_point: z.number().int(),
  units_sold: z.number().int(),
  gross_sales_ex_vat: NumericStringSchema,
  discounts_ex_vat: NumericStringSchema,
  net_sales_before_refunds_ex_vat: NumericStringSchema,
  gross_cogs: NumericStringSchema,
  units_restocked: z.number().int(),
  units_damaged_non_restock: z.number().int(),
  goodwill_refund_count: z.number().int(),
  refunds_ex_vat: NumericStringSchema,
  cogs_reversed: NumericStringSchema,
  period_damaged_cost_memo: NumericStringSchema,
  cohort_units_restocked: z.number().int(),
  cohort_units_damaged_non_restock: z.number().int(),
  cohort_goodwill_refund_count: z.number().int(),
  cohort_refunds_ex_vat: NumericStringSchema,
  cohort_damaged_cost_memo: NumericStringSchema,
  on_hand_qty_as_of_end: z.number().int(),
  moving_avg_cost_as_of_end: NumericStringSchema,
  inventory_value_as_of_end: NumericStringSchema,
  first_stock_date_wat: z.string(),
  trailing_30d_units_sold: z.number().int(),
  trailing_60d_units_sold: z.number().int(),
  trailing_90d_units_sold: z.number().int(),
});
export type VariantPeriodDbRow = z.infer<typeof VariantPeriodRowSchema>;

export async function fetchVariantPeriodMetrics(
  startDate: string,
  endDate: string
): Promise<VariantPeriodDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_variant_period_metrics", async () =>
    await client.rpc("get_variant_period_metrics", {
      p_start_date: startDate,
      p_end_date: endDate,
    })
  );
  return z.array(VariantPeriodRowSchema).parse(data ?? []);
}

const VariantMovementRowSchema = z.object({
  total_count: z.number().int(),
  movement_id: z.number().int(),
  movement_type: z.string(),
  qty_delta: z.number().int(),
  qty_after: z.number().int(),
  unit_cost_applied: NumericStringSchema,
  total_cost_delta: NumericStringSchema,
  inventory_value_after: NumericStringSchema,
  moving_avg_cost_after: NumericStringSchema,
  reference_type: z.string(),
  reference_id: z.string().uuid().nullable(),
  occurred_at: z.string(),
  occurred_date_wat: z.string(),
  notes: z.string().nullable(),
});
export type VariantMovementDbRow = z.infer<typeof VariantMovementRowSchema>;

export async function fetchVariantMovements(
  variantId: string,
  limit = 100,
  offset = 0
): Promise<VariantMovementDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_variant_movements", async () =>
    await client.rpc("get_variant_movements", {
      p_variant_id: variantId,
      p_limit: limit,
      p_offset: offset,
    })
  );
  return z.array(VariantMovementRowSchema).parse(data ?? []);
}

export async function fetchVariantMovementsCount(variantId: string): Promise<number> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_variant_movements_count", async () =>
    await client.rpc("get_variant_movements_count", {
      p_variant_id: variantId,
    })
  );
  return z.number().int().parse(data ?? 0);
}

const MarketingPeriodRowSchema = z.object({
  channel_id: z.string().uuid(),
  channel_slug: z.string(),
  channel_name: z.string(),
  is_paid_channel: z.boolean(),
  campaign_id: z.string().uuid().nullable(),
  campaign_code: z.string().nullable(),
  campaign_name: z.string().nullable(),
  campaign_objective: z.string().nullable(),
  campaign_status: z.string().nullable(),
  campaign_start_date: z.string().nullable(),
  campaign_end_date: z.string().nullable(),
  spend_amount: NumericStringSchema,
  impressions: z.number().int(),
  clicks: z.number().int(),
  attributed_orders: z.number().int(),
  attributed_gross_sales_ex_vat: NumericStringSchema,
  attributed_discounts_ex_vat: NumericStringSchema,
  attributed_net_before_refunds_ex_vat: NumericStringSchema,
  attributed_refunds_ex_vat: NumericStringSchema,
  attributed_gross_cogs: NumericStringSchema,
  attributed_cogs_reversed: NumericStringSchema,
  attributed_payment_fees: NumericStringSchema,
  cohort_refunds_ex_vat: NumericStringSchema,
  cohort_cogs_reversed: NumericStringSchema,
  cohort_payment_fees: NumericStringSchema,
});
export type MarketingPeriodDbRow = z.infer<typeof MarketingPeriodRowSchema>;

export async function fetchMarketingPeriodMetrics(
  startDate: string,
  endDate: string,
  cutoffDate?: string
): Promise<MarketingPeriodDbRow[]> {
  const client = createReadOnlyAnonClient();
  const data = await executeReadOnlyWithRetry("get_marketing_period_metrics", async () =>
    await client.rpc("get_marketing_period_metrics", {
      p_start_date: startDate,
      p_end_date: endDate,
      ...(cutoffDate ? { p_cutoff_date: cutoffDate } : {}),
    })
  );
  return z.array(MarketingPeriodRowSchema).parse(data ?? []);
}

const MarketingDailyChannelRowSchema = z.object({
  report_date: z.string(),
  channel_id: z.string().uuid(),
  channel_slug: z.string(),
  channel_name: z.string(),
  is_paid_channel: z.boolean(),
  spend_amount: NumericStringSchema,
  impressions: z.number().int(),
  clicks: z.number().int(),
  attributed_orders: z.number().int(),
  attributed_gross_sales_ex_vat: NumericStringSchema,
  attributed_discounts_ex_vat: NumericStringSchema,
  attributed_net_before_refunds_ex_vat: NumericStringSchema,
  attributed_refunds_ex_vat: NumericStringSchema,
  attributed_gross_cogs: NumericStringSchema,
  attributed_cogs_reversed: NumericStringSchema,
  attributed_payment_fees: NumericStringSchema,
  cohort_refunds_ex_vat: NumericStringSchema,
  cohort_cogs_reversed: NumericStringSchema,
  cohort_payment_fees: NumericStringSchema,
});
export type MarketingDailyChannelDbRow = z.infer<typeof MarketingDailyChannelRowSchema>;

/**
 * Fetches daily marketing channel series with PostgREST range pagination so multi-year
 * requests (>1,000 rows) never suffer silent row-limit truncation.
 */
export async function fetchMarketingDailyChannelMetrics(
  startDate: string,
  endDate: string,
  cutoffDate?: string
): Promise<MarketingDailyChannelDbRow[]> {
  const client = createReadOnlyAnonClient();
  const pageSize = 1000;
  const rows: MarketingDailyChannelDbRow[] = [];
  let offset = 0;

  while (true) {
    const data = await executeReadOnlyWithRetry("get_marketing_daily_channel_metrics", async () =>
      await client
        .rpc("get_marketing_daily_channel_metrics", {
          p_start_date: startDate,
          p_end_date: endDate,
          ...(cutoffDate ? { p_cutoff_date: cutoffDate } : {}),
        })
        .range(offset, offset + pageSize - 1)
    );

    const batch = z.array(MarketingDailyChannelRowSchema).parse(data ?? []);
    rows.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return rows;
}

export type InventoryMovementTypeFilter =
  | "all"
  | "initial_stock"
  | "purchase_receipt"
  | "sale_deduction"
  | "return_restock"
  | "warehouse_writeoff"
  | "stock_adjustment";

export type InventoryMovementSortKey =
  | "date_desc"
  | "date_asc"
  | "value_desc"
  | "qty_desc";

export interface InventoryMovementFeedRow {
  movementId: number;
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  categorySlug: string;
  categoryName: string;
  size: string;
  color: string;
  movementType: Exclude<InventoryMovementTypeFilter, "all">;
  qtyDelta: number;
  qtyAfter: number;
  unitCostApplied: string;
  totalCostDelta: string;
  inventoryValueAfter: string;
  movingAvgCostAfter: string;
  referenceType: string;
  referenceId: string | null;
  referenceLabel: string;
  occurredAt: string;
  occurredDateWat: string;
  notes: string | null;
}

export interface InventoryMovementFeedPage {
  totalCount: number;
  limit: number;
  offset: number;
  rows: InventoryMovementFeedRow[];
}

function sanitizePostgrestLikeTerm(raw: string): string {
  return raw.replace(/[,()\\*%_]/g, " ").trim().slice(0, 64);
}

/**
 * Queries the immutable capitalized inventory_movements ledger using read-only anon RLS
 * permissions, supporting search across Product/SKU/Reference/Notes, movement-type filters,
 * date scoping, and server-side pagination without modifying DB schemas or finance calculations.
 */
export async function fetchInventoryMovementsPage(params: {
  startDate?: string;
  endDate?: string;
  movementType?: InventoryMovementTypeFilter;
  variantId?: string;
  matchingVariantIds?: string[];
  searchText?: string;
  sortBy?: InventoryMovementSortKey;
  limit?: number;
  offset?: number;
}): Promise<InventoryMovementFeedPage> {
  const client = createReadOnlyAnonClient();
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);
  const sortBy: InventoryMovementSortKey = params.sortBy ?? "date_desc";

  const cleanSearch = params.searchText ? sanitizePostgrestLikeTerm(params.searchText) : "";
  const extraVariantIds = new Set<string>(params.matchingVariantIds ?? []);
  const matchedReferenceIds: string[] = [];

  if (cleanSearch.length > 0) {
    const upper = cleanSearch.toUpperCase();
    const lookups: Array<Promise<void>> = [];

    if (upper.startsWith("ORD-") || upper.includes("ORD")) {
      lookups.push(
        (async () => {
          const { data: ordItems } = await client
            .from("order_items")
            .select("id, orders!inner(order_number)")
            .ilike("orders.order_number", `%${cleanSearch}%`)
            .limit(40);
          for (const item of ordItems ?? []) {
            if (typeof item.id === "string") matchedReferenceIds.push(item.id);
          }
        })()
      );
    }

    if (upper.startsWith("RF-") || upper.includes("RF")) {
      lookups.push(
        (async () => {
          const { data: refItems } = await client
            .from("refund_items")
            .select("id, refunds!inner(refund_number)")
            .ilike("refunds.refund_number", `%${cleanSearch}%`)
            .limit(40);
          for (const item of refItems ?? []) {
            if (typeof item.id === "string") matchedReferenceIds.push(item.id);
          }
        })()
      );
    }

    if (upper.startsWith("RCP-") || upper.includes("RCP")) {
      lookups.push(
        (async () => {
          const { data: rcpItems } = await client
            .from("inventory_receipt_items")
            .select("id, inventory_receipts!inner(receipt_number)")
            .ilike("inventory_receipts.receipt_number", `%${cleanSearch}%`)
            .limit(40);
          for (const item of rcpItems ?? []) {
            if (typeof item.id === "string") matchedReferenceIds.push(item.id);
          }
        })()
      );
    }

    if (lookups.length > 0) {
      await Promise.all(lookups);
    }
  }

  let query = client
    .from("inventory_movements")
    .select(
      "id, variant_id, movement_type, qty_delta, qty_after, unit_cost_applied, total_cost_delta, inventory_value_after, moving_avg_cost_after, reference_type, reference_id, occurred_at, occurred_date_wat, notes, product_variants!inner(sku, size, color, products!inner(id, name, product_categories!inner(slug, name)))",
      { count: "exact" }
    );

  if (params.startDate && params.endDate) {
    query = query.gte("occurred_date_wat", params.startDate).lte("occurred_date_wat", params.endDate);
  }
  if (params.movementType && params.movementType !== "all") {
    query = query.eq("movement_type", params.movementType);
  }
  if (params.variantId) {
    query = query.eq("variant_id", params.variantId);
  }

  if (cleanSearch.length > 0) {
    const orClauses: string[] = [`notes.ilike.%${cleanSearch}%`];
    const variantList = Array.from(extraVariantIds).slice(0, 45);
    if (variantList.length > 0) {
      orClauses.push(`variant_id.in.(${variantList.join(",")})`);
    }
    const refList = matchedReferenceIds.slice(0, 30);
    if (refList.length > 0) {
      orClauses.push(`reference_id.in.(${refList.join(",")})`);
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(cleanSearch)) {
      orClauses.push(`reference_id.eq.${cleanSearch}`);
    }
    query = query.or(orClauses.join(","));
  }

  if (sortBy === "date_asc") {
    query = query.order("occurred_date_wat", { ascending: true }).order("id", { ascending: true });
  } else if (sortBy === "value_desc") {
    query = query.order("total_cost_delta", { ascending: false }).order("id", { ascending: false });
  } else if (sortBy === "qty_desc") {
    query = query.order("qty_delta", { ascending: false }).order("id", { ascending: false });
  } else {
    query = query.order("occurred_date_wat", { ascending: false }).order("id", { ascending: false });
  }

  query = query.range(offset, offset + limit - 1);

  const pageRes = await query;
  if (pageRes.error) {
    throw new Error(`fetchInventoryMovementsPage failed: ${pageRes.error.message}`);
  }

  const rawRows = (pageRes.data ?? []) as Array<Record<string, unknown>>;
  const totalCount = pageRes.count ?? 0;

  // Enrich only the visible slice (<= 100 rows) with business document references
  const orderItemIds: string[] = [];
  const refundItemIds: string[] = [];
  const receiptItemIds: string[] = [];
  for (const r of rawRows) {
    if (typeof r.reference_id !== "string") continue;
    if (r.reference_type === "order_item") orderItemIds.push(r.reference_id);
    else if (r.reference_type === "refund_item") refundItemIds.push(r.reference_id);
    else if (r.reference_type === "receipt_item") receiptItemIds.push(r.reference_id);
  }

  const refMap = new Map<string, string>();
  await Promise.all([
    orderItemIds.length > 0
      ? client
          .from("order_items")
          .select("id, orders(order_number)")
          .in("id", orderItemIds)
          .then(({ data }) => {
            for (const row of data ?? []) {
              const ord = Array.isArray(row.orders) ? row.orders[0] : row.orders;
              if (ord && typeof ord.order_number === "string") {
                refMap.set(String(row.id), ord.order_number);
              }
            }
          })
      : Promise.resolve(),
    refundItemIds.length > 0
      ? client
          .from("refund_items")
          .select("id, refunds(refund_number)")
          .in("id", refundItemIds)
          .then(({ data }) => {
            for (const row of data ?? []) {
              const rf = Array.isArray(row.refunds) ? row.refunds[0] : row.refunds;
              if (rf && typeof rf.refund_number === "string") {
                refMap.set(String(row.id), rf.refund_number);
              }
            }
          })
      : Promise.resolve(),
    receiptItemIds.length > 0
      ? client
          .from("inventory_receipt_items")
          .select("id, inventory_receipts(receipt_number)")
          .in("id", receiptItemIds)
          .then(({ data }) => {
            for (const row of data ?? []) {
              const rcp = Array.isArray(row.inventory_receipts)
                ? row.inventory_receipts[0]
                : row.inventory_receipts;
              if (rcp && typeof rcp.receipt_number === "string") {
                refMap.set(String(row.id), rcp.receipt_number);
              }
            }
          })
      : Promise.resolve(),
  ]);

  const rows: InventoryMovementFeedRow[] = rawRows.map((raw) => {
    const pv = (Array.isArray(raw.product_variants)
      ? raw.product_variants[0]
      : raw.product_variants) as Record<string, unknown>;
    const prod = (Array.isArray(pv.products) ? pv.products[0] : pv.products) as Record<
      string,
      unknown
    >;
    const cat = (Array.isArray(prod.product_categories)
      ? prod.product_categories[0]
      : prod.product_categories) as Record<string, unknown>;

    const refType = String(raw.reference_type ?? "");
    const refId = typeof raw.reference_id === "string" ? raw.reference_id : null;
    const resolvedDoc = refId ? refMap.get(refId) : undefined;
    const referenceLabel =
      resolvedDoc ??
      (refType === "seed_init"
        ? "SEED-INIT"
        : refType === "warehouse_writeoff" && refId
          ? `WO-${refId.slice(0, 8)}`
          : refId
            ? `${refType}:${refId.slice(0, 8)}`
            : refType);

    return {
      movementId: Number(raw.id),
      variantId: String(raw.variant_id),
      sku: String(pv.sku ?? ""),
      productId: String(prod.id ?? ""),
      productName: String(prod.name ?? ""),
      categorySlug: String(cat.slug ?? ""),
      categoryName: String(cat.name ?? ""),
      size: String(pv.size ?? ""),
      color: String(pv.color ?? ""),
      movementType: String(raw.movement_type) as InventoryMovementFeedRow["movementType"],
      qtyDelta: Number(raw.qty_delta),
      qtyAfter: Number(raw.qty_after),
      unitCostApplied: d(String(raw.unit_cost_applied ?? "0")).toFixed(4),
      totalCostDelta: toMoneyString(String(raw.total_cost_delta ?? "0")),
      inventoryValueAfter: toMoneyString(String(raw.inventory_value_after ?? "0")),
      movingAvgCostAfter: d(String(raw.moving_avg_cost_after ?? "0")).toFixed(4),
      referenceType: refType,
      referenceId: refId,
      referenceLabel,
      occurredAt: String(raw.occurred_at ?? ""),
      occurredDateWat: String(raw.occurred_date_wat ?? ""),
      notes: typeof raw.notes === "string" ? raw.notes : null,
    };
  });

  return {
    totalCount,
    limit,
    offset,
    rows,
  };
}
