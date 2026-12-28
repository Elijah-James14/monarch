import { createPgPool } from "../../src/lib/db/client";
import { d } from "../../src/lib/finance/precision";
import { generateSyntheticDataset } from "./generate-dataset";
import { reconcileDatasetInMemory } from "./reconcile";

export interface DbVerificationResult {
  sqlAssertions: Array<{
    check_name: string;
    passed: boolean;
    discrepancy_count: string;
    details: string;
  }>;
  tableCounts: Record<string, number>;
  sqlVsTsMatches: boolean;
  rlsTablesEnabled: number;
  rlsMissingTables: string[];
}

export async function verifyDatabase(): Promise<DbVerificationResult> {
  const dataset = generateSyntheticDataset();
  const tsReport = reconcileDatasetInMemory(dataset);
  const pool = createPgPool();

  try {
    const sqlRes = await pool.query<{
      check_name: string;
      passed: boolean;
      discrepancy_count: string;
      details: string;
    }>("SELECT * FROM public.reconcile_monarch_ledger()");

    const failedSql = sqlRes.rows.filter((r) => !r.passed);
    if (failedSql.length > 0) {
      throw new Error(`SQL reconciliation checks failed: ${JSON.stringify(failedSql)}`);
    }

    const tables = [
      "dataset_metadata",
      "tax_profiles",
      "product_categories",
      "products",
      "product_variants",
      "inventory_receipts",
      "inventory_receipt_items",
      "inventory_movements",
      "marketing_channels",
      "marketing_campaigns",
      "marketing_spend_daily",
      "customers",
      "orders",
      "order_items",
      "refunds",
      "refund_items",
      "expense_categories",
      "operating_expenses",
      "non_operating_entries",
    ];

    const tableCounts: Record<string, number> = {};
    for (const t of tables) {
      const res = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.${t}`);
      tableCounts[t] = Number(res.rows[0]!.cnt);
    }

    // Verify exact SQL-to-TypeScript parity across 24M revenue, COGS, delivery, expenses & VAT
    const sqlTotalsRes = await pool.query<{
      gross_merch: string;
      discounts: string;
      merch_refunds: string;
      gross_cogs: string;
      cogs_reversed: string;
      delivery_ex_vat: string;
      delivery_refund_ex_vat: string;
      mkt_spend: string;
      gateway_fee: string;
      gateway_fee_reversed: string;
      opex_other: string;
      other_income: string;
      finance_cost: string;
      output_vat_orders: string;
      output_vat_reversed: string;
      rec_vat_inventory: string;
      rec_vat_opex: string;
      rec_vat_mkt: string;
      inv_val: string;
    }>(`
      SELECT
        (SELECT COALESCE(SUM(line_gross_ex_vat), 0)::text FROM public.order_items) AS gross_merch,
        (SELECT COALESCE(SUM(line_discount_ex_vat), 0)::text FROM public.order_items) AS discounts,
        (SELECT COALESCE(SUM(line_refund_ex_vat), 0)::text FROM public.refund_items) AS merch_refunds,
        (SELECT COALESCE(SUM(line_cogs_total), 0)::text FROM public.order_items) AS gross_cogs,
        (SELECT COALESCE(SUM(cogs_reversed_amount), 0)::text FROM public.refund_items WHERE disposition = 'restocked') AS cogs_reversed,
        (SELECT COALESCE(SUM(delivery_fee_ex_vat), 0)::text FROM public.orders) AS delivery_ex_vat,
        (SELECT COALESCE(SUM(delivery_fee_refund_ex_vat), 0)::text FROM public.refunds) AS delivery_refund_ex_vat,
        (SELECT COALESCE(SUM(spend_amount), 0)::text FROM public.marketing_spend_daily) AS mkt_spend,
        (SELECT COALESCE(SUM(payment_gateway_fee), 0)::text FROM public.orders) AS gateway_fee,
        (SELECT COALESCE(SUM(payment_fee_reversed), 0)::text FROM public.refunds) AS gateway_fee_reversed,
        (SELECT COALESCE(SUM(amount_recognized), 0)::text FROM public.operating_expenses) AS opex_other,
        (SELECT COALESCE(SUM(amount), 0)::text FROM public.non_operating_entries WHERE entry_type = 'other_income') AS other_income,
        (SELECT COALESCE(SUM(amount), 0)::text FROM public.non_operating_entries WHERE entry_type = 'finance_cost') AS finance_cost,
        (SELECT COALESCE(SUM(merchandise_vat_amount + delivery_vat_amount), 0)::text FROM public.orders) AS output_vat_orders,
        (SELECT COALESCE(SUM(merchandise_vat_reversed + delivery_vat_reversed), 0)::text FROM public.refunds) AS output_vat_reversed,
        (SELECT COALESCE(SUM(recoverable_input_vat), 0)::text FROM public.inventory_receipt_items) AS rec_vat_inventory,
        (SELECT COALESCE(SUM(recoverable_input_vat), 0)::text FROM public.operating_expenses) AS rec_vat_opex,
        (SELECT COALESCE(SUM(recoverable_input_vat), 0)::text FROM public.marketing_spend_daily) AS rec_vat_mkt,
        (SELECT COALESCE(SUM(current_inventory_value), 0)::text FROM public.product_variants) AS inv_val
    `);

    const row = sqlTotalsRes.rows[0]!;
    const p24 = tsReport.pnlFull24Months;

    const sqlNetSales = d(row.gross_merch).minus(d(row.discounts)).minus(d(row.merch_refunds));
    const sqlCogs = d(row.gross_cogs).minus(d(row.cogs_reversed));
    const sqlDelivery = d(row.delivery_ex_vat).minus(d(row.delivery_refund_ex_vat));
    const sqlGateway = d(row.gateway_fee).minus(d(row.gateway_fee_reversed));
    const sqlRecExpVat = d(row.rec_vat_opex).plus(d(row.rec_vat_mkt));
    const tsNonMktNonGatewayOpex = d(p24.operatingExpenses.fulfillmentAndCourier)
      .plus(d(p24.operatingExpenses.payrollAndOperations))
      .plus(d(p24.operatingExpenses.rentAndUtilities))
      .plus(d(p24.operatingExpenses.softwareAndPlatform))
      .plus(d(p24.operatingExpenses.inventoryWriteoffs));

    const sqlVsTsMatches =
      sqlNetSales.eq(d(p24.netMerchandiseSales)) &&
      sqlCogs.eq(d(p24.cogs)) &&
      sqlDelivery.eq(d(p24.deliveryFeeIncome)) &&
      d(row.mkt_spend).eq(d(p24.operatingExpenses.marketingAndAdvertising)) &&
      sqlGateway.eq(d(p24.operatingExpenses.paymentProcessingFees)) &&
      d(row.opex_other).eq(tsNonMktNonGatewayOpex) &&
      d(row.other_income).eq(d(p24.otherNonOperatingIncome)) &&
      d(row.finance_cost).eq(d(p24.financeCosts)) &&
      d(row.output_vat_orders).eq(d(p24.vatReconciliationMemo.outputVatCollected)) &&
      d(row.output_vat_reversed).eq(d(p24.vatReconciliationMemo.outputVatReversed)) &&
      d(row.rec_vat_inventory).eq(d(p24.vatReconciliationMemo.recoverableInputVatInventory)) &&
      sqlRecExpVat.eq(d(p24.vatReconciliationMemo.recoverableInputVatExpensesAndMarketing)) &&
      d(row.inv_val).eq(d(tsReport.inventoryTotals.totalCurrentInventoryValue));

    if (!sqlVsTsMatches) {
      throw new Error("SQL totals diverged from deterministic TypeScript reconciliation totals!");
    }

    const rlsRes = await pool.query<{ tablename: string; rowsecurity: boolean }>(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename <> 'schema_migrations'
      ORDER BY tablename
    `);

    const rlsMissingTables = rlsRes.rows.filter((r) => !r.rowsecurity).map((r) => r.tablename);
    if (rlsMissingTables.length > 0) {
      throw new Error(`RLS is disabled on tables: ${rlsMissingTables.join(", ")}`);
    }

    return {
      sqlAssertions: sqlRes.rows,
      tableCounts,
      sqlVsTsMatches,
      rlsTablesEnabled: rlsRes.rows.length,
      rlsMissingTables,
    };
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  verifyDatabase()
    .then((res) => {
      console.log("Table Counts:", res.tableCounts);
      console.log("SQL Reconciliation Checks:", res.sqlAssertions);
      console.log(`SQL <-> TypeScript Parity: ${res.sqlVsTsMatches}`);
      console.log(`RLS Enabled Tables: ${res.rlsTablesEnabled}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
