import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Info } from "lucide-react";
import { PeriodControlBar } from "@/components/dashboard/period-control-bar";
import { ErrorState } from "@/components/feedback/error-state";
import { EmptyState } from "@/components/feedback/state-blocks";
import { PnlStatementTable } from "@/components/reports/pnl-statement-table";
import {
  ReportsHeadlineStrip,
  ReportsVisualizationsSection,
} from "@/components/reports/reports-composition-charts";
import { ReportsToolbar } from "@/components/reports/reports-toolbar";
import { TaxAndVatDisclosures } from "@/components/reports/tax-and-vat-disclosures";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PERIOD_PRESET_OPTIONS,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import { getFinancialReportsData } from "@/lib/reports/get-reports-data";

export const metadata: Metadata = {
  title: "Financial Reports & P&L",
  description:
    "Authoritative Operating Profit & Loss statement, effective-dated Nigerian illustrative tax calculations, VAT memo, and CSV/Excel exports for MONARCH MENSWEAR.",
};

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const resolvedParams = await searchParams;
  const data = await getFinancialReportsData(resolvedParams);

  if (data.status === "unavailable") {
    return (
      <div className="space-y-6">
        <ErrorState
          title="Financial statement ledger unavailable"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/reports">Retry financial query</Link>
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
  const activePeriod = data.status === "ready" ? data.report.period : data.period;
  const presetDisplayLabel =
    PERIOD_PRESET_OPTIONS.find((opt) => opt.value === activePeriod.preset)?.label ??
    activePeriod.preset;

  return (
    <div className="space-y-6">
      {/* Institutional Management Print Header (only printed on paper / Save as PDF) */}
      <header className="hidden border-b-2 border-border-strong pb-4 print:block">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-ink-muted">
              {data.metadata.businessName} · MONARCH Intelligence
            </p>
            <h2 className="text-xl font-bold tracking-tight text-ink">
              Operating Profit &amp; Loss Statement &amp; Tax/VAT Disclosures
            </h2>
            <p className="font-numeric text-xs text-ink-secondary">
              Reporting Period: {activePeriod.startDate} to {activePeriod.endDate} (
              {presetDisplayLabel} · {activePeriod.granularity})
              {activePeriod.comparison.mode !== "none" &&
              activePeriod.comparison.startDate &&
              activePeriod.comparison.endDate
                ? ` · Baseline: ${activePeriod.comparison.startDate} to ${activePeriod.comparison.endDate} (${activePeriod.comparison.mode.toUpperCase()})`
                : ""}
            </p>
          </div>
          <div className="space-y-0.5 text-right font-numeric text-xs text-ink-secondary">
            <p>Currency: {data.metadata.currencyCode} (Ex-VAT)</p>
            <p>Dataset As Of: {bounds.asOfDate} (WAT)</p>
            <p>Synthetic Demo · {data.metadata.seedVersion ?? "monarch-v1-24m"}</p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Ex-VAT · NGN (₦)</Badge>
          <span>
            Operating P&amp;L statement, effective-dated illustrative tax &amp; VAT reconciliation
          </span>
        </div>
        <Badge variant="bronze">
          Synthetic Demo Dataset · As of {bounds.asOfDate} (WAT)
        </Badge>
      </div>

      <div className="space-y-4 print:hidden">
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <PeriodControlBar
            basePath="/reports"
            parsedParams={data.params}
            period={activePeriod}
            bounds={bounds}
            comparisonCapabilities={data.comparisonCapabilities}
          />
        </Suspense>

        {data.params.paramNotices.length > 0 && (
          <aside
            aria-label="Period parameter notices"
            className="flex items-start gap-2.5 rounded-md border border-info-border bg-info-bg/45 px-4 py-3 text-xs text-ink-secondary"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
            <ul className="space-y-1">
              {data.params.paramNotices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </aside>
        )}

        <ReportsToolbar params={data.params} period={activePeriod} />
      </div>

      {data.status === "empty" ? (
        <EmptyState
          title="No ledger activity in the selected period"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/reports">Reset to Latest Complete Month</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <ReportsHeadlineStrip
            report={data.report}
            headlineDeltas={data.headlineDeltas}
          />

          <PnlStatementTable
            report={data.report}
            rows={data.pnlBreakdownRows}
            taxAllocationDisclosure={data.report.disclosures.taxAllocationMethodology}
          />

          <ReportsVisualizationsSection
            report={data.report}
            opexComposition={data.opexComposition}
            revenueComposition={data.revenueComposition}
            periodComparisonSeries={data.periodComparisonSeries}
          />

          <TaxAndVatDisclosures report={data.report} />
        </div>
      )}
    </div>
  );
}
