import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as envMod from "../../../src/lib/config/env";
import { InventoryCategoryTable } from "../../../src/components/inventory/inventory-category-table";
import { InventoryKpiStrip } from "../../../src/components/inventory/inventory-kpi-strip";
import { InventoryVisualizations } from "../../../src/components/inventory/inventory-visualizations";
import { MovementExplorerSection } from "../../../src/components/inventory/movement-explorer-section";
import { ProductPerformanceSection } from "../../../src/components/inventory/product-performance-section";
import { StockAlertsSection } from "../../../src/components/inventory/stock-alerts-section";
import { VariantExplorerSection } from "../../../src/components/inventory/variant-explorer-section";
import type {
  DatasetContextInfo,
  InventoryMovementFeedPage,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import {
  buildProductRollups,
  buildValuationCheckpointDates,
  composeInventoryAnalyticsPayload,
  getInventoryIntelligenceData,
} from "../../../src/lib/inventory/get-inventory-data";
import {
  buildInventoryHref,
  hasActiveInventoryFilters,
  hasActiveMovementFilters,
  parseInventorySearchParams,
  toInventoryExtraParams,
  toVariantFilterOptions,
} from "../../../src/lib/inventory/inventory-params";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

const CTX: DatasetContextInfo = {
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
  seedVersion: "monarch-v1-24m",
  taxProfiles: [...TAX_PROFILES],
};

const META: WorkspaceMetadata = {
  connected: true,
  businessName: CTX.businessName,
  currencyCode: CTX.currencyCode,
  timezone: CTX.timezone,
  earliestDate: CTX.earliestDate,
  asOfDate: CTX.asOfDate,
  seedVersion: CTX.seedVersion,
};

function makeVariantRow(
  overrides: Partial<VariantPeriodDbRow> & Pick<VariantPeriodDbRow, "variant_id" | "sku">
): VariantPeriodDbRow {
  return {
    product_id: "00000000-0000-4000-8000-000000000101",
    sku_prefix: "MNR-SH-001",
    product_name: "Abuja Cotton Poplin Shirt",
    collection_name: "Core Tailored",
    season_tag: "All-Season",
    category_slug: "shirts",
    category_name: "Shirts",
    category_sort_order: 1,
    return_alert_threshold: "0.0900",
    size: "L",
    color: "White",
    retail_price_vat_incl: "45000.00",
    reorder_point: 5,
    units_sold: 20,
    gross_sales_ex_vat: "900000.00",
    discounts_ex_vat: "0.00",
    net_sales_before_refunds_ex_vat: "900000.00",
    gross_cogs: "400000.00",
    units_restocked: 0,
    units_damaged_non_restock: 0,
    goodwill_refund_count: 0,
    refunds_ex_vat: "0.00",
    cogs_reversed: "0.00",
    period_damaged_cost_memo: "0.00",
    cohort_units_restocked: 0,
    cohort_units_damaged_non_restock: 0,
    cohort_goodwill_refund_count: 0,
    cohort_refunds_ex_vat: "0.00",
    cohort_damaged_cost_memo: "0.00",
    on_hand_qty_as_of_end: 18,
    moving_avg_cost_as_of_end: "20000.0000",
    inventory_value_as_of_end: "360000.00",
    first_stock_date_wat: "2024-12-01",
    trailing_30d_units_sold: 20,
    trailing_60d_units_sold: 40,
    trailing_90d_units_sold: 60,
    ...overrides,
  };
}

describe("Inventory Intelligence Stage 4 helpers, rollups, movement explorer, and SSR views", () => {
  it("generates up to 12 deterministic valuation checkpoint dates spanning period bounds", () => {
    expect(buildValuationCheckpointDates("2026-11-30", "2026-11-30")).toEqual([
      "2026-11-30",
    ]);
    expect(buildValuationCheckpointDates("2026-11-28", "2026-11-30")).toEqual([
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
    ]);
    const monthCheckpoints = buildValuationCheckpointDates("2026-11-01", "2026-11-30");
    expect(monthCheckpoints).toHaveLength(12);
    expect(monthCheckpoints[0]).toBe("2026-11-01");
    expect(monthCheckpoints[monthCheckpoints.length - 1]).toBe("2026-11-30");
  });

  it("parses variant and movement query parameters cleanly with validation notices", () => {
    const valid = parseInventorySearchParams(
      {
        preset: "last_30_days",
        category: "shirts",
        alert: "OUT_OF_STOCK",
        sort: "inventory_value",
        dir: "asc",
        size: "L",
        movType: "return_restock",
        movScope: "all",
        movQ: "Oxford",
        movVariant: "00000000-0000-4000-8000-000000000001",
        movSort: "value_desc",
        movPage: "2",
        movSize: "50",
      },
      { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate }
    );
    expect(valid.notices).toEqual([]);
    expect(valid.filters).toEqual({
      categorySlug: "shirts",
      collectionName: undefined,
      seasonTag: undefined,
      size: "L",
      color: undefined,
      alertStatus: "OUT_OF_STOCK",
      sortBy: "inventory_value",
      sortDir: "asc",
      movementType: "return_restock",
      movementScope: "all",
      movementSearch: "Oxford",
      movementVariantId: "00000000-0000-4000-8000-000000000001",
      movementSort: "value_desc",
      movementPage: 2,
      movementPageSize: 50,
    });
    expect(hasActiveInventoryFilters(valid.filters)).toBe(true);
    expect(hasActiveMovementFilters(valid.filters)).toBe(true);
    expect(toInventoryExtraParams(valid.filters)).toMatchObject({
      category: "shirts",
      alert: "OUT_OF_STOCK",
      sort: "inventory_value",
      dir: "asc",
      size: "L",
      movType: "return_restock",
      movScope: "all",
      movQ: "Oxford",
      movPage: "2",
      movSize: "50",
    });
    expect(
      buildInventoryHref({
        preset: "latest_month",
        filters: valid.filters,
      })
    ).toContain("movType=return_restock");

    const invalid = parseInventorySearchParams({
      alert: "NONEXISTENT_ALERT",
      sort: "unknown_metric",
      movType: "bad_movement_type",
      movVariant: "not-a-uuid",
    });
    expect(invalid.filters.alertStatus).toBe("all");
    expect(invalid.filters.sortBy).toBe("net_sales");
    expect(invalid.filters.movementType).toBe("all");
    expect(invalid.filters.movementVariantId).toBeUndefined();
    expect(invalid.notices).toHaveLength(4);
  });

  it("computes parent product rollups, attribute gross profits, and renders all Inventory Stage 4 sections via SSR", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const period = resolveReportingPeriod({
      bounds,
      preset: "latest_month",
      granularity: "monthly",
      compareMode: "none",
    });
    const parsed = parseInventorySearchParams({}, bounds);

    const rows: VariantPeriodDbRow[] = [
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000001",
        sku: "MNR-SHT-001-WHT-L",
        size: "L",
        color: "White",
        on_hand_qty_as_of_end: 0,
        moving_avg_cost_as_of_end: "0.0000",
        inventory_value_as_of_end: "0.00",
        trailing_90d_units_sold: 45,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000003",
        sku: "MNR-SHT-001-BLK-M",
        size: "M",
        color: "Black",
        on_hand_qty_as_of_end: 10,
        moving_avg_cost_as_of_end: "20000.0000",
        inventory_value_as_of_end: "200000.00",
        gross_sales_ex_vat: "450000.00",
        net_sales_before_refunds_ex_vat: "450000.00",
        gross_cogs: "200000.00",
        units_sold: 10,
      }),
      makeVariantRow({
        variant_id: "00000000-0000-4000-8000-000000000002",
        sku: "MNR-TRO-002-NVY-M",
        product_id: "00000000-0000-4000-8000-000000000102",
        sku_prefix: "MNR-TRO-002",
        product_name: "Lagos Tailored Trouser",
        collection_name: "Evening Suiting",
        category_slug: "trousers",
        category_name: "Trousers",
        category_sort_order: 2,
        size: "M",
        color: "Navy",
        on_hand_qty_as_of_end: 12,
        moving_avg_cost_as_of_end: "32000.0000",
        inventory_value_as_of_end: "384000.00",
        gross_sales_ex_vat: "640000.00",
        net_sales_before_refunds_ex_vat: "640000.00",
        gross_cogs: "320000.00",
        units_sold: 10,
      }),
    ];

    const report = buildProductInventoryAnalytics({
      period,
      rows,
      filters: toVariantFilterOptions(parsed.filters),
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });

    const movementsPage: InventoryMovementFeedPage = {
      totalCount: 2,
      limit: 20,
      offset: 0,
      rows: [
        {
          movementId: 102,
          variantId: "00000000-0000-4000-8000-000000000002",
          sku: "MNR-TRO-002-NVY-M",
          productId: "00000000-0000-4000-8000-000000000102",
          productName: "Lagos Tailored Trouser",
          categorySlug: "trousers",
          categoryName: "Trousers",
          size: "M",
          color: "Navy",
          movementType: "sale_deduction",
          qtyDelta: -2,
          qtyAfter: 12,
          unitCostApplied: "32000.0000",
          totalCostDelta: "-64000.00",
          inventoryValueAfter: "384000.00",
          movingAvgCostAfter: "32000.0000",
          referenceType: "order_item",
          referenceId: "00000000-0000-4000-8000-000000000901",
          referenceLabel: "ORD-2026-04120",
          occurredAt: "2026-11-18T11:30:00.000Z",
          occurredDateWat: "2026-11-18",
          notes: null,
        },
        {
          movementId: 101,
          variantId: "00000000-0000-4000-8000-000000000003",
          sku: "MNR-SHT-001-BLK-M",
          productId: "00000000-0000-4000-8000-000000000101",
          productName: "Abuja Cotton Poplin Shirt",
          categorySlug: "shirts",
          categoryName: "Shirts",
          size: "M",
          color: "Black",
          movementType: "purchase_receipt",
          qtyDelta: 10,
          qtyAfter: 10,
          unitCostApplied: "20000.0000",
          totalCostDelta: "200000.00",
          inventoryValueAfter: "200000.00",
          movingAvgCostAfter: "20000.0000",
          referenceType: "receipt_item",
          referenceId: "00000000-0000-4000-8000-000000000902",
          referenceLabel: "RCP-2026-00192",
          occurredAt: "2026-11-05T09:00:00.000Z",
          occurredDateWat: "2026-11-05",
          notes: "Supplier restock batch ex-VAT",
        },
      ],
    };

    const { rollups, counts } = buildProductRollups(
      report.variants,
      report.totals.totalInventoryValuation
    );
    expect(counts.totalProducts).toBe(2);
    expect(counts.activeStockedSkus).toBe(2);
    expect(counts.outOfStockProducts).toBe(1);
    const shirtProduct = rollups.find((p) => p.skuPrefix === "MNR-SH-001")!;
    expect(shirtProduct.unitsSold).toBe(30);
    expect(shirtProduct.netMerchandiseSales).toBe("1350000.00");
    expect(shirtProduct.cogs).toBe("600000.00");
    expect(shirtProduct.merchandiseGrossProfit).toBe("750000.00");
    expect(shirtProduct.weightedAvgUnitCost).toBe("20000.0000");

    const payload = composeInventoryAnalyticsPayload({
      metadata: META,
      params: parsed.periodParams,
      filters: parsed.filters,
      notices: [],
      comparisonCapabilities: { yoyAvailable: false, yoyUnavailableReason: null },
      allVariantsReport: report,
      filteredReport: report,
      valuationHistory: [
        { date: "2026-11-01", label: "2026-11-01", totalUnits: 32, totalValuation: "680000.00" },
        { date: "2026-11-30", label: "2026-11-30", totalUnits: 22, totalValuation: "584000.00" },
      ],
      movementsPage,
      movementsError: null,
    });

    expect(payload.sizeBreakdown.find((s) => s.label === "M")?.merchandiseGrossProfit).toBe(
      "570000.00"
    );

    const kpiHtml = renderToStaticMarkup(
      React.createElement(InventoryKpiStrip, {
        report,
        productCounts: payload.productCounts,
      })
    );
    expect(kpiHtml).toContain("584,000.00");
    expect(kpiHtml).toContain("Active SKUs");
    expect(kpiHtml).toContain("22 units");

    const alertHtml = renderToStaticMarkup(
      React.createElement(StockAlertsSection, {
        report,
        filters: payload.filters,
        parsedParams: payload.params,
      })
    );
    expect(alertHtml).toContain("MNR-SHT-001-WHT-L");
    expect(alertHtml).toContain("Velocity-Prioritized Stockouts");

    const vizHtml = renderToStaticMarkup(
      React.createElement(InventoryVisualizations, {
        categories: report.categories,
        categoryDistribution: payload.categoryDistribution,
        productRollups: payload.productRollups,
        totalInventoryValuation: report.totals.totalInventoryValuation,
        valuationHistory: payload.valuationHistory,
        sizeBreakdown: payload.sizeBreakdown,
        colorBreakdown: payload.colorBreakdown,
      })
    );
    expect(vizHtml).toContain("MWAC Accounting Methodology");
    expect(vizHtml).toContain("Top Products");

    const catHtml = renderToStaticMarkup(
      React.createElement(InventoryCategoryTable, {
        categories: report.categories,
        totals: report.totals,
        returnRateDisclosure: report.returnRateMethodologyDisclosure,
      })
    );
    expect(catHtml).toContain("Cohort Return %");
    expect(catHtml).toContain("Period Returns");

    const productHtml = renderToStaticMarkup(
      React.createElement(ProductPerformanceSection, {
        products: payload.productRollups,
        categories: report.categories,
        endDate: report.period.endDate,
      })
    );
    expect(productHtml).toContain("Abuja Cotton Poplin Shirt");
    expect(productHtml).toContain("750,000.00");

    const explorerHtml = renderToStaticMarkup(
      React.createElement(VariantExplorerSection, {
        variants: report.variants,
        totalCatalogVariants: report.totals.totalVariants,
        categories: report.categories,
        collections: report.availableCollections,
        seasons: report.availableSeasons,
        sizes: payload.availableSizes,
        colors: payload.availableColors,
        filters: payload.filters,
        notices: [],
        period: report.period,
        parsedParams: payload.params,
        velocityDisclosure: report.velocityAssumptionsDisclosure,
      })
    );
    expect(explorerHtml).toContain("MNR-SHT-001-WHT-L");
    expect(explorerHtml).toContain("Hist. Unit Cost");
    expect(explorerHtml).toContain("Gross Profit");

    const movHtml = renderToStaticMarkup(
      React.createElement(MovementExplorerSection, {
        movementsPage: payload.movementsPage,
        movementsError: null,
        allVariantOptions: payload.allVariantOptions,
        filters: payload.filters,
        period: report.period,
        parsedParams: payload.params,
      })
    );
    expect(movHtml).toContain("Inventory Movement Explorer");
    expect(movHtml).toContain("ORD-2026-04120");
    expect(movHtml).toContain("RCP-2026-00192");
    expect(movHtml).toContain("Lagos Tailored Trouser");

    const movErrHtml = renderToStaticMarkup(
      React.createElement(MovementExplorerSection, {
        movementsPage: { totalCount: 0, limit: 20, offset: 0, rows: [] },
        movementsError: "Unable to load movements feed.",
        allVariantOptions: payload.allVariantOptions,
        filters: payload.filters,
        period: report.period,
        parsedParams: payload.params,
      })
    );
    expect(movErrHtml).toContain("Unable to load movements feed.");
  });

  it("degrades cleanly to unavailable when Supabase env variables are absent", async () => {
    const spy = vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValue(false);
    try {
      const result = await getInventoryIntelligenceData({});
      expect(result.status).toBe("unavailable");
      expect(result.metadata.connected).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
