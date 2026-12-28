import type { Metadata } from "next";
import Link from "next/link";
import { PeriodControlBar } from "@/components/dashboard/period-control-bar";
import { ErrorState } from "@/components/feedback/error-state";
import { EmptyState } from "@/components/feedback/state-blocks";
import { CategorySalesSection } from "@/components/sales/category-sales-section";
import { CustomerShippingSection } from "@/components/sales/customer-shipping-section";
import { GeographicSalesSection } from "@/components/sales/geographic-sales-section";
import { GrossToNetBreakdown } from "@/components/sales/gross-to-net-breakdown";
import { OrderExplorerSection } from "@/components/sales/order-explorer-section";
import { SalesKpiStrip } from "@/components/sales/sales-kpi-strip";
import { SalesTrendSection } from "@/components/sales/sales-trend-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RawSearchParams } from "@/lib/dashboard/overview-params";
import { getSalesAnalyticsPageData } from "@/lib/sales/get-sales-analytics-data";
import { toExplorerExtraParams } from "@/lib/sales/sales-params";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sales & Revenue Analytics",
};

interface SalesPageProps {
  searchParams: Promise<RawSearchParams>;
}

export default async function SalesPage({ searchParams }: SalesPageProps) {
  const resolvedSearchParams = await searchParams;
  const data = await getSalesAnalyticsPageData(resolvedSearchParams);

  if (data.status === "unavailable") {
    return (
      <div className="space-y-6">
        <ErrorState
          title="Unable to retrieve Sales Analytics"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/sales">Retry sales query</Link>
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
          basePath="/sales"
          period={data.period}
          parsedParams={data.params}
          bounds={bounds}
          comparisonCapabilities={data.comparisonCapabilities}
        />

        <EmptyState
          title="No sales activity recorded in this window"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/sales">Reset to Latest Complete Month</Link>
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
          <Badge variant="outline">Ex-VAT · NGN (₦)</Badge>
          <span>Gross-to-net revenue, order-cohort vs. refund-date timing &amp; order lookup</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="bronze">
            Synthetic Demo Dataset ·{" "}
            {data.metadata.seedVersion ?? "monarch-v1-24m"}
          </Badge>
          <span>
            Historical Coverage:{" "}
            <strong className="font-numeric font-medium text-ink">
              {bounds.earliestDate} – {bounds.asOfDate}
            </strong>{" "}
            (WAT)
          </span>
        </div>
      </div>

      {/* Period & Comparison Controls (reused cleanly from Milestone 3 engine) */}
      <PeriodControlBar
        basePath="/sales"
        preservedParams={toExplorerExtraParams(data.explorer, { includePage: false })}
        period={data.report.period}
        parsedParams={data.params}
        bounds={bounds}
        comparisonCapabilities={data.comparisonCapabilities}
      />

      {/* A. Sales Performance KPIs */}
      <SalesKpiStrip report={data.report} />

      {/* B. Sales & Order Volume Trend */}
      <SalesTrendSection
        trend={data.report.trend}
        granularity={data.report.period.granularity}
        period={data.report.period}
        kpisWithComparison={data.report.kpisWithComparison}
      />

      {/* C. Gross-to-Net Sales Breakdown & Refund Timing Disclosure */}
      <GrossToNetBreakdown
        rows={data.grossToNetRows}
        report={data.report}
        period={data.report.period}
        asOfDate={data.metadata.asOfDate}
      />

      {/* Product & Category Sales Performance */}
      <CategorySalesSection
        categories={data.categoryComposition}
        totalNetMerchandiseSales={data.report.summary.netMerchandiseSales}
      />

      {/* D. Geographic Sales Analysis */}
      <GeographicSalesSection
        rows={data.report.regionalBreakdown}
        highlights={data.regionalHighlights}
      />

      {/* E & F. Customer Split & Shipping Economics */}
      <CustomerShippingSection
        report={data.report}
        asOfDate={data.metadata.asOfDate}
      />

      {/* G. Server-Paginated Order Explorer */}
      <OrderExplorerSection
        ordersPage={data.ordersPage}
        explorer={data.explorer}
        explorerNotices={data.explorerNotices}
        period={data.report.period}
        parsedParams={data.params}
        totalPages={data.totalPages}
        isPageOutOfRange={data.isPageOutOfRange}
        channelOptions={data.channelOptions}
        stateOptions={data.stateOptions}
        asOfDate={data.metadata.asOfDate}
      />
    </div>
  );
}
