import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { DashboardExplainProvider } from "@/components/analyst/explain-metric-drawer";
import { PnlWaterfallChart } from "@/components/charts/pnl-waterfall-chart";
import { ExecutiveKpiStrip } from "@/components/dashboard/executive-kpi-strip";
import { InventoryHighlightsSection } from "@/components/dashboard/inventory-highlights-section";
import { MarketingHighlightsSection } from "@/components/dashboard/marketing-highlights-section";
import { PeriodControlBar } from "@/components/dashboard/period-control-bar";
import { ProfitabilityBreakdown } from "@/components/dashboard/profitability-breakdown";
import { RevenueProfitabilityChart } from "@/components/dashboard/revenue-profitability-chart";
import { RiskSignalsSection } from "@/components/dashboard/risk-signals-section";
import { ErrorState } from "@/components/feedback/error-state";
import { EmptyState } from "@/components/feedback/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDashboardOverviewData } from "@/lib/dashboard/get-dashboard-overview-data";
import type { RawSearchParams } from "@/lib/dashboard/overview-params";

export const metadata: Metadata = {
  title: "Business Overview",
};

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const resolvedParams = await searchParams;
  const data = await getDashboardOverviewData(resolvedParams);

  if (data.status === "unavailable") {
    return (
      <div className="space-y-6">
        <ErrorState
          as="h2"
          title="Unable to connect to MONARCH reporting dataset"
          description={data.reason}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard">Retry Overview</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* A. Page Introduction & Explicit Synthetic Dataset Context */}
      <section
        aria-label="Business Overview introduction"
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-5 py-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-ink">
              {data.metadata.businessName} — Executive Ledger Overview
            </h2>
            <Badge variant="bronze">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Synthetic Demo Dataset ({data.metadata.seedVersion ?? "monarch-v1-24m"})
            </Badge>
          </div>
          <p className="max-w-[56ch] text-sm leading-relaxed text-ink-secondary">
            Tracks net merchandise sales, profitability margins, P&amp;L flows, inventory health, marketing contribution, and deterministic operating risks across{" "}
            <span className="font-numeric font-medium text-ink">
              {data.metadata.earliestDate} to {data.metadata.asOfDate}
            </span>
            .
          </p>
        </div>

        <div className="hidden shrink-0 text-xs text-ink-muted lg:block lg:text-right">
          <div>Read-only Nigerian Naira (NGN) ledger</div>
          <div className="font-numeric">Timezone: {data.metadata.timezone} (UTC+1)</div>
        </div>
      </section>

      {/* Functional Period Selection Controls */}
      <PeriodControlBar
        key={`${data.status}:${(data.status === "ready" ? data.overview.period : data.period).startDate}:${(data.status === "ready" ? data.overview.period : data.period).endDate}:${data.params.preset}`}
        period={data.status === "ready" ? data.overview.period : data.period}
        parsedParams={data.params}
        bounds={{
          earliestDate: data.metadata.earliestDate ?? "2024-12-01",
          asOfDate: data.metadata.asOfDate ?? "2026-11-30",
        }}
        comparisonCapabilities={data.comparisonCapabilities}
      />

      {data.status === "empty" ? (
        <EmptyState
          as="h2"
          title="No reporting activity in selected range"
          description={data.reason}
          action={
            <Button asChild variant="default" size="sm">
              <Link href="/dashboard">Reset to Latest Complete Month</Link>
            </Button>
          }
        />
      ) : (
        <DashboardExplainProvider granularitySource={data.params.granularitySource}>
          {/* B. Executive KPI Strip */}
          <ExecutiveKpiStrip
            kpis={data.overview.kpis}
            period={data.overview.period}
          />

          {/* C. Revenue/Profitability Trajectory + Gross-to-Net Waterfall */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <RevenueProfitabilityChart
                trend={data.overview.profitabilityTrend}
                granularity={data.overview.period.granularity}
                taxAllocationDisclosure={data.overview.disclosures.taxAllocationMethodology}
              />
            </div>

            <Card
              aria-labelledby="overview-waterfall-heading"
              className="flex flex-col justify-between xl:col-span-5"
            >
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardTitle as="h2" id="overview-waterfall-heading">
                    Gross-to-Net &amp; Profit Waterfall
                  </CardTitle>
                  <CardDescription className="max-w-[46ch]">
                    Visual progression from Gross Merchandise Sales through Delivery Income, OpEx,
                    EBIT, and Illustrative NPAT.
                  </CardDescription>
                </div>
                <CardAction>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/reports">
                      P&amp;L Statement
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <PnlWaterfallChart summary={data.pnlSummary} />
              </CardContent>
              <CardFooter>
                <p className="max-w-[52ch]">
                  Reconciles identically to the Operating P&amp;L Bridge table below (ex-VAT).
                </p>
              </CardFooter>
            </Card>
          </div>

          {/* D. Profitability Breakdown (Accounting Operating P&L Bridge) */}
          <ProfitabilityBreakdown
            rows={data.pnlBreakdownRows}
            summary={data.pnlSummary}
            comparisonSummary={data.pnlComparisonSummary}
            period={data.overview.period}
            disclosures={data.overview.disclosures}
          />

          {/* E. Product and Inventory Highlights */}
          <InventoryHighlightsSection
            inventory={data.inventoryHighlights}
            periodEndDate={data.overview.period.endDate}
          />

          {/* F. Marketing Performance & Attribution Convention */}
          <MarketingHighlightsSection
            marketing={data.marketingHighlights}
            period={data.overview.period}
          />

          {/* G. Business Attention & Deterministic Risk Signals */}
          <RiskSignalsSection
            groups={data.riskSignalGroups}
            totalSignals={data.overview.riskSignals.length}
            period={data.overview.period}
          />
        </DashboardExplainProvider>
      )}
    </div>
  );
}
