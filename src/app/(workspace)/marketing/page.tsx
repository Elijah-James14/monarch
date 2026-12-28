import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Info } from "lucide-react";
import { PeriodControlBar } from "@/components/dashboard/period-control-bar";
import { ErrorState } from "@/components/feedback/error-state";
import { EmptyState } from "@/components/feedback/state-blocks";
import { CampaignPerformanceSection } from "@/components/marketing/campaign-performance-section";
import { ChannelPerformanceTable } from "@/components/marketing/channel-performance-table";
import { MarketingChartsSection } from "@/components/marketing/marketing-charts-section";
import { MarketingKpiStrip } from "@/components/marketing/marketing-kpi-strip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { RawSearchParams } from "@/lib/dashboard/overview-params";
import { getMarketingIntelligenceData } from "@/lib/marketing/get-marketing-data";
import { toMarketingExtraParams } from "@/lib/marketing/marketing-params";

export const metadata: Metadata = {
  title: "Marketing Intelligence",
  description:
    "Single-touch channel attribution, Order-Cohort ROAS vs Period-Ledger performance, and campaign profitability for MONARCH MENSWEAR.",
};

export const dynamic = "force-dynamic";

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const resolvedParams = await searchParams;
  const data = await getMarketingIntelligenceData(resolvedParams);

  if (data.status === "unavailable") {
    return (
      <div className="space-y-6">
        <ErrorState
          title="Marketing telemetry unavailable"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/marketing">Retry marketing query</Link>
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
  const extraParams =
    data.status === "ready" ? toMarketingExtraParams(data.filters) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Single-Touch Attribution</Badge>
          <span>
            Order-Cohort ROAS &amp; post-fee contribution paired with Period-Ledger sales
          </span>
        </div>
        <Badge variant="bronze">
          Synthetic Demo Dataset · As of {bounds.asOfDate} (WAT)
        </Badge>
      </div>

      <Suspense fallback={<Skeleton className="h-24 w-full" />}>
        <PeriodControlBar
          basePath="/marketing"
          preservedParams={extraParams}
          parsedParams={data.params}
          period={activePeriod}
          bounds={bounds}
          comparisonCapabilities={data.comparisonCapabilities}
        />
      </Suspense>

      {data.status === "ready" && data.notices.length > 0 && (
        <aside
          aria-label="Filter notices"
          className="flex items-start gap-2.5 rounded-md border border-info-border bg-info-bg/45 px-4 py-3 text-xs text-ink-secondary"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
          <ul className="space-y-1">
            {data.notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        </aside>
      )}

      {data.status === "empty" ? (
        <EmptyState
          title="No marketing activity in the selected window"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/marketing">Reset to Latest Complete Month</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <MarketingKpiStrip report={data.report} />

          <MarketingChartsSection
            trend={data.report.trend}
            channels={data.report.channels}
            campaigns={data.report.campaigns}
            paidSpendComposition={data.paidSpendComposition}
            totalPaidSpend={data.report.summary.totalPaidSpend}
            granularity={data.report.period.granularity}
          />

          <ChannelPerformanceTable
            channels={data.report.channels}
            cohortCutoffDate={data.report.cohortCutoffDate}
            activeChannelSlug={data.filters.channelSlug}
            filters={data.filters}
            period={data.report.period}
            parsedParams={data.params}
          />

          <CampaignPerformanceSection
            campaigns={data.report.campaigns}
            summary={data.report.filteredCampaignSummary}
            cohortCutoffDate={data.report.cohortCutoffDate}
            underperformanceThresholdDisclosure={
              data.report.underperformanceThresholdDisclosure
            }
            filters={data.filters}
            channelOptions={data.channelOptions}
            period={data.report.period}
            parsedParams={data.params}
          />
        </div>
      )}
    </div>
  );
}
