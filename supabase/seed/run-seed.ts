import type { PoolClient } from "pg";
import { createPgPool } from "../../src/lib/db/client";
import { generateSyntheticDataset, type GeneratedDataset } from "./generate-dataset";
import { reconcileDatasetInMemory } from "./reconcile";

async function insertBatch(
  client: PoolClient,
  table: string,
  columns: readonly string[],
  rows: ReadonlyArray<readonly unknown[]>,
  batchSize = 500
): Promise<void> {
  if (rows.length === 0) return;

  const colList = columns.join(", ");
  for (let start = 0; start < rows.length; start += batchSize) {
    const chunk = rows.slice(start, start + batchSize);
    const values: unknown[] = [];
    const valueTuples: string[] = [];

    let paramIdx = 1;
    for (const row of chunk) {
      const placeholders: string[] = [];
      for (const val of row) {
        values.push(val);
        placeholders.push(`$${paramIdx++}`);
      }
      valueTuples.push(`(${placeholders.join(", ")})`);
    }

    const sql = `INSERT INTO public.${table} (${colList}) VALUES ${valueTuples.join(", ")}`;
    await client.query(sql, values);
  }
}

export async function truncateBusinessTables(
  client: PoolClient,
  includeAiTables = false
): Promise<void> {
  const businessTables = [
    "refund_items",
    "refunds",
    "order_items",
    "orders",
    "inventory_movements",
    "inventory_receipt_items",
    "inventory_receipts",
    "operating_expenses",
    "expense_categories",
    "non_operating_entries",
    "marketing_spend_daily",
    "marketing_campaigns",
    "marketing_channels",
    "customers",
    "product_variants",
    "products",
    "product_categories",
    "tax_profiles",
    "dataset_metadata",
  ];

  const tablesToTruncate = includeAiTables
    ? [...businessTables, "ai_tool_calls", "ai_messages", "ai_sessions", "rate_limit_windows"]
    : businessTables;

  await client.query(
    `TRUNCATE TABLE ${tablesToTruncate.map((t) => `public.${t}`).join(", ")} RESTART IDENTITY CASCADE`
  );
}

export async function seedDatabase(options?: {
  force?: boolean;
}): Promise<{ status: "seeded" | "skipped_already_seeded"; dataset: GeneratedDataset }> {
  const dataset = generateSyntheticDataset();
  const inMemoryReport = reconcileDatasetInMemory(dataset);

  const failedInMemory = inMemoryReport.assertions.filter((a) => !a.passed);
  if (failedInMemory.length > 0) {
    throw new Error(
      `Refusing to seed database because in-memory assertions failed: ${JSON.stringify(failedInMemory)}`
    );
  }

  const pool = createPgPool();
  const client = await pool.connect();

  try {
    const existingRes = await client.query<{ seed_version: string }>(
      "SELECT seed_version FROM public.dataset_metadata WHERE id = 1"
    );
    const existingSeed = existingRes.rows[0]?.seed_version;

    if (existingSeed === dataset.metadata.seedVersion && !options?.force) {
      return { status: "skipped_already_seeded", dataset };
    }

    await client.query("BEGIN");
    try {
      await truncateBusinessTables(client, false);

      await insertBatch(
        client,
        "dataset_metadata",
        [
          "id",
          "business_name",
          "currency_code",
          "timezone",
          "earliest_date",
          "as_of_date",
          "assumed_fixed_assets_value",
          "seed_version",
        ],
        [
          [
            dataset.metadata.id,
            dataset.metadata.businessName,
            dataset.metadata.currencyCode,
            dataset.metadata.timezone,
            dataset.metadata.earliestDate,
            dataset.metadata.asOfDate,
            dataset.metadata.assumedFixedAssetsValue,
            dataset.metadata.seedVersion,
          ],
        ]
      );

      await insertBatch(
        client,
        "tax_profiles",
        [
          "regime_code",
          "profile_name",
          "effective_from",
          "effective_to",
          "vat_rate",
          "vat_inclusive_pricing",
          "input_vat_recoverable_goods",
          "input_vat_recoverable_services",
          "small_company_turnover_threshold",
          "small_company_fixed_assets_threshold",
          "medium_company_turnover_threshold",
          "medium_cit_rate",
          "standard_cit_rate",
          "tertiary_education_tax_rate",
          "development_levy_rate",
          "methodology_notes",
          "is_active",
        ],
        dataset.taxProfiles.map((tp) => [
          tp.regimeCode,
          tp.profileName,
          tp.effectiveFrom,
          tp.effectiveTo,
          tp.vatRate,
          tp.vatInclusivePricing,
          tp.inputVatRecoverableGoods,
          tp.inputVatRecoverableServices,
          tp.smallCompanyTurnoverThreshold,
          tp.smallCompanyFixedAssetsThreshold,
          tp.mediumCompanyTurnoverThreshold,
          tp.mediumCitRate,
          tp.standardCitRate,
          tp.tertiaryEducationTaxRate,
          tp.developmentLevyRate,
          tp.methodologyNotes,
          true,
        ])
      );

      await insertBatch(
        client,
        "product_categories",
        ["id", "slug", "name", "return_alert_threshold", "sort_order"],
        dataset.categories.map((c) => [c.id, c.slug, c.name, c.returnAlertThreshold, c.sortOrder])
      );

      await insertBatch(
        client,
        "products",
        ["id", "category_id", "sku_prefix", "name", "collection_name", "season_tag", "is_active"],
        dataset.products.map((p) => [
          p.id,
          p.categoryId,
          p.skuPrefix,
          p.name,
          p.collectionName,
          p.seasonTag,
          p.isActive,
        ])
      );

      await insertBatch(
        client,
        "product_variants",
        [
          "id",
          "product_id",
          "sku",
          "size",
          "color",
          "retail_price_vat_incl",
          "current_moving_avg_cost",
          "current_inventory_value",
          "on_hand_qty",
          "reorder_point",
          "is_active",
        ],
        dataset.variants.map((v) => [
          v.id,
          v.productId,
          v.sku,
          v.size,
          v.color,
          v.retailPriceVatIncl,
          v.currentMovingAvgCost,
          v.currentInventoryValue,
          v.onHandQty,
          v.reorderPoint,
          v.isActive,
        ])
      );

      await insertBatch(
        client,
        "inventory_receipts",
        [
          "id",
          "receipt_number",
          "supplier_name",
          "supplier_vat_registered",
          "received_at",
          "received_date_wat",
          "notes",
        ],
        dataset.inventoryReceipts.map((r) => [
          r.id,
          r.receiptNumber,
          r.supplierName,
          r.supplierVatRegistered,
          r.receivedAt,
          r.receivedDateWat,
          r.notes,
        ])
      );

      await insertBatch(
        client,
        "inventory_receipt_items",
        [
          "id",
          "receipt_id",
          "variant_id",
          "quantity_received",
          "gross_cost_paid",
          "recoverable_input_vat",
          "non_recoverable_vat_included",
          "net_capitalized_cost",
          "unit_capitalized_cost",
          "has_valid_vat_invoice",
        ],
        dataset.inventoryReceiptItems.map((ri) => [
          ri.id,
          ri.receiptId,
          ri.variantId,
          ri.quantityReceived,
          ri.grossCostPaid,
          ri.recoverableInputVat,
          ri.nonRecoverableVatIncluded,
          ri.netCapitalizedCost,
          ri.unitCapitalizedCost,
          ri.hasValidVatInvoice,
        ])
      );

      await insertBatch(
        client,
        "marketing_channels",
        ["id", "slug", "name", "is_paid_channel", "attribution_model"],
        dataset.marketingChannels.map((ch) => [
          ch.id,
          ch.slug,
          ch.name,
          ch.isPaidChannel,
          ch.attributionModel,
        ])
      );

      await insertBatch(
        client,
        "marketing_campaigns",
        [
          "id",
          "channel_id",
          "campaign_code",
          "name",
          "objective",
          "start_date",
          "end_date",
          "status",
        ],
        dataset.marketingCampaigns.map((cmp) => [
          cmp.id,
          cmp.channelId,
          cmp.campaignCode,
          cmp.name,
          cmp.objective,
          cmp.startDate,
          cmp.endDate,
          cmp.status,
        ])
      );

      await insertBatch(
        client,
        "marketing_spend_daily",
        [
          "id",
          "channel_id",
          "campaign_id",
          "spend_date",
          "gross_amount_paid",
          "recoverable_input_vat",
          "non_recoverable_vat_included",
          "spend_amount",
          "has_valid_vat_invoice",
          "vat_recovery_eligibility",
          "impressions",
          "clicks",
          "notes",
        ],
        dataset.marketingSpendDaily.map((ms) => [
          ms.id,
          ms.channelId,
          ms.campaignId,
          ms.spendDate,
          ms.grossAmountPaid,
          ms.recoverableInputVat,
          ms.nonRecoverableVatIncluded,
          ms.spendAmount,
          ms.hasValidVatInvoice,
          ms.vatRecoveryEligibility,
          ms.impressions,
          ms.clicks,
          ms.notes,
        ])
      );

      await insertBatch(
        client,
        "customers",
        ["id", "customer_code", "city", "state", "first_order_date_wat"],
        dataset.customers.map((c) => [c.id, c.customerCode, c.city, c.state, c.firstOrderDateWat])
      );

      await insertBatch(
        client,
        "orders",
        [
          "id",
          "order_number",
          "customer_id",
          "marketing_channel_id",
          "campaign_id",
          "ordered_at",
          "order_date_wat",
          "status",
          "currency_code",
          "gross_merchandise_vat_incl",
          "discount_vat_incl",
          "gross_merchandise_ex_vat",
          "discount_ex_vat",
          "net_merchandise_ex_vat",
          "merchandise_vat_amount",
          "delivery_fee_charged",
          "delivery_fee_ex_vat",
          "delivery_vat_amount",
          "payment_gateway_fee",
          "shipping_state",
          "is_first_customer_order",
        ],
        dataset.orders.map((o) => [
          o.id,
          o.orderNumber,
          o.customerId,
          o.marketingChannelId,
          o.campaignId,
          o.orderedAt,
          o.orderDateWat,
          o.status,
          o.currencyCode,
          o.grossMerchandiseVatIncl,
          o.discountVatIncl,
          o.grossMerchandiseExVat,
          o.discountExVat,
          o.netMerchandiseExVat,
          o.merchandiseVatAmount,
          o.deliveryFeeCharged,
          o.deliveryFeeExVat,
          o.deliveryVatAmount,
          o.paymentGatewayFee,
          o.shippingState,
          o.isFirstCustomerOrder,
        ])
      );

      await insertBatch(
        client,
        "order_items",
        [
          "id",
          "order_id",
          "variant_id",
          "quantity",
          "unit_retail_vat_incl",
          "line_gross_ex_vat",
          "line_discount_ex_vat",
          "line_net_ex_vat",
          "line_vat_amount",
          "unit_cost_snapshot",
          "line_cogs_total",
        ],
        dataset.orderItems.map((oi) => [
          oi.id,
          oi.orderId,
          oi.variantId,
          oi.quantity,
          oi.unitRetailVatIncl,
          oi.lineGrossExVat,
          oi.lineDiscountExVat,
          oi.lineNetExVat,
          oi.lineVatAmount,
          oi.unitCostSnapshot,
          oi.lineCogsTotal,
        ])
      );

      await insertBatch(
        client,
        "refunds",
        [
          "id",
          "refund_number",
          "order_id",
          "refunded_at",
          "refund_date_wat",
          "refund_scope",
          "primary_disposition",
          "merchandise_refund_ex_vat",
          "merchandise_vat_reversed",
          "delivery_fee_refund_vat_incl",
          "delivery_fee_refund_ex_vat",
          "delivery_vat_reversed",
          "payment_fee_reversed",
          "reason_code",
          "notes",
        ],
        dataset.refunds.map((r) => [
          r.id,
          r.refundNumber,
          r.orderId,
          r.refundedAt,
          r.refundDateWat,
          r.refundScope,
          r.primaryDisposition,
          r.merchandiseRefundExVat,
          r.merchandiseVatReversed,
          r.deliveryFeeRefundVatIncl,
          r.deliveryFeeRefundExVat,
          r.deliveryVatReversed,
          r.paymentFeeReversed,
          r.reasonCode,
          r.notes,
        ])
      );

      await insertBatch(
        client,
        "refund_items",
        [
          "id",
          "refund_id",
          "order_item_id",
          "variant_id",
          "disposition",
          "quantity_refunded",
          "line_refund_ex_vat",
          "line_vat_reversed",
          "unit_cost_snapshot",
          "cogs_reversed_amount",
          "damaged_cost_memo",
        ],
        dataset.refundItems.map((ri) => [
          ri.id,
          ri.refundId,
          ri.orderItemId,
          ri.variantId,
          ri.disposition,
          ri.quantityRefunded,
          ri.lineRefundExVat,
          ri.lineVatReversed,
          ri.unitCostSnapshot,
          ri.cogsReversedAmount,
          ri.damagedCostMemo,
        ])
      );

      await insertBatch(
        client,
        "expense_categories",
        ["id", "code", "name", "pnl_group"],
        dataset.expenseCategories.map((ec) => [ec.id, ec.code, ec.name, ec.pnlGroup])
      );

      await insertBatch(
        client,
        "operating_expenses",
        [
          "id",
          "expense_date",
          "expense_category_id",
          "vendor_name",
          "description",
          "gross_amount_paid",
          "recoverable_input_vat",
          "non_recoverable_vat_included",
          "amount_recognized",
          "has_valid_vat_invoice",
          "vat_recovery_eligibility",
          "reference_type",
          "reference_id",
        ],
        dataset.operatingExpenses.map((e) => [
          e.id,
          e.expenseDate,
          e.expenseCategoryId,
          e.vendorName,
          e.description,
          e.grossAmountPaid,
          e.recoverableInputVat,
          e.nonRecoverableVatIncluded,
          e.amountRecognized,
          e.hasValidVatInvoice,
          e.vatRecoveryEligibility,
          e.referenceType,
          e.referenceId,
        ])
      );

      await insertBatch(
        client,
        "non_operating_entries",
        ["id", "entry_date", "entry_type", "category_name", "description", "amount"],
        dataset.nonOperatingEntries.map((n) => [
          n.id,
          n.entryDate,
          n.entryType,
          n.categoryName,
          n.description,
          n.amount,
        ])
      );

      await insertBatch(
        client,
        "inventory_movements",
        [
          "variant_id",
          "movement_type",
          "qty_delta",
          "qty_after",
          "unit_cost_applied",
          "total_cost_delta",
          "inventory_value_after",
          "moving_avg_cost_after",
          "reference_type",
          "reference_id",
          "occurred_at",
          "occurred_date_wat",
          "notes",
        ],
        dataset.inventoryMovements.map((m) => [
          m.variantId,
          m.movementType,
          m.qtyDelta,
          m.qtyAfter,
          m.unitCostApplied,
          m.totalCostDelta,
          m.inventoryValueAfter,
          m.movingAvgCostAfter,
          m.referenceType,
          m.referenceId,
          m.occurredAt,
          m.occurredDateWat,
          m.notes,
        ])
      );

      await client.query("COMMIT");
      return { status: "seeded", dataset };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  const force = process.argv.includes("--force");
  seedDatabase({ force })
    .then(({ status }) => {
      console.log(`Seed status: ${status}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
