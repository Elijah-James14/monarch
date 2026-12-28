import type { Metadata } from "next";
import Link from "next/link";
import { PeriodControlBar } from "@/components/dashboard/period-control-bar";
import { ErrorState } from "@/components/feedback/error-state";
import { EmptyState } from "@/components/feedback/state-blocks";
import { InventoryCategoryTable } from "@/components/inventory/inventory-category-table";
import { InventoryKpiStrip } from "@/components/inventory/inventory-kpi-strip";
import { InventoryVisualizations } from "@/components/inventory/inventory-visualizations";
import { MovementExplorerSection } from "@/components/inventory/movement-explorer-section";
import { ProductPerformanceSection } from "@/components/inventory/product-performance-section";
import { StockAlertsSection } from "@/components/inventory/stock-alerts-section";
import { VariantExplorerSection } from "@/components/inventory/variant-explorer-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RawSearchParams } from "@/lib/dashboard/overview-params";
import { getInventoryIntelligenceData } from "@/lib/inventory/get-inventory-data";
import { toInventoryExtraParams } from "@/lib/inventory/inventory-params";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Product & Inventory Intelligence",
};

interface InventoryPageProps {
  searchParams: Promise<RawSearchParams>;
}

export default async function InventoryPage({ searchParams }: InventoryPageProps) {
  const resolved = await searchParams;
  const data = await getInventoryIntelligenceData(resolved);

  if (data.status === "unavailable") {
    return (
      <div className="space-y-6">
        <ErrorState
          title="Unable to retrieve Inventory Intelligence"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/inventory">Retry inventory query</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const bounds = {
    earliestDate: data.metadata.earliestDate ?? "2024-12-01",
    asOfDate: data.metadata.asOfDate ?? "2026-11-30",
  };

  if (data.status === "empty") {
    return (
      <div className="space-y-6">
        <PeriodControlBar
          basePath="/inventory"
          showGranularity={false}
          showComparison={false}
          period={data.period}
          parsedParams={data.params}
          bounds={bounds}
          comparisonCapabilities={data.comparisonCapabilities}
        />

        <EmptyState
          title="No inventory records in this reporting window"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/inventory">Reset to Latest Complete Month</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">MWAC · Ex-Recoverable VAT</Badge>
          <span>
            Closing valuation snapshot vs. period sales, COGS, stock alerts &amp; 30d/90d
            velocity
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="bronze">
            Synthetic Demo Dataset · {data.metadata.seedVersion ?? "monarch-v1-24m"}
          </Badge>
          <span>
            Snapshot Close:{" "}
            <strong className="font-numeric font-medium text-ink">
              {data.report.period.endDate}
            </strong>
          </span>
        </div>
      </div>

      <PeriodControlBar
        basePath="/inventory"
        preservedParams={toInventoryExtraParams(data.filters)}
        showGranularity={false}
        showComparison={false}
        period={data.report.period}
        parsedParams={data.params}
        bounds={bounds}
        comparisonCapabilities={data.comparisonCapabilities}
      />

      <InventoryKpiStrip report={data.report} productCounts={data.productCounts} />

      <StockAlertsSection
        report={data.report}
        filters={data.filters}
        parsedParams={data.params}
      />

      <InventoryVisualizations
        categories={data.report.categories}
        categoryDistribution={data.categoryDistribution}
        productRollups={data.productRollups}
        totalInventoryValuation={data.report.totals.totalInventoryValuation}
        valuationHistory={data.valuationHistory}
        sizeBreakdown={data.sizeBreakdown}
        colorBreakdown={data.colorBreakdown}
      />

      <InventoryCategoryTable
        categories={data.report.categories}
        totals={data.report.totals}
        returnRateDisclosure={data.report.returnRateMethodologyDisclosure}
      />

      <ProductPerformanceSection
        products={data.productRollups}
        categories={data.report.categories}
        endDate={data.report.period.endDate}
      />

      <VariantExplorerSection
        variants={data.report.variants}
        totalCatalogVariants={data.report.totals.totalVariants}
        categories={data.report.categories}
        collections={data.report.availableCollections}
        seasons={data.report.availableSeasons}
        sizes={data.availableSizes}
        colors={data.availableColors}
        filters={data.filters}
        notices={data.notices}
        period={data.report.period}
        parsedParams={data.params}
        velocityDisclosure={data.report.velocityAssumptionsDisclosure}
      />

      <MovementExplorerSection
        movementsPage={data.movementsPage}
        movementsError={data.movementsError}
        allVariantOptions={data.allVariantOptions}
        filters={data.filters}
        period={data.report.period}
        parsedParams={data.params}
      />
    </div>
  );
}
