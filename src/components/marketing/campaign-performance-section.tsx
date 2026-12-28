"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Columns2,
  Loader2,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Money } from "@/components/finance/money";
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
import { InputControl, SelectControl } from "@/components/ui/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type { MarketingChannelOption } from "@/lib/db/queries/reporting";
import type {
  CampaignLifecycleBucket,
  CampaignPerformanceRow,
  CampaignStatusFilter,
  MarketingAnalyticsReport,
  MarketingSortField,
} from "@/lib/finance/marketing";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d, ZERO } from "@/lib/finance/precision";
import {
  buildMarketingHref,
  CAMPAIGN_PROFITABILITY_OPTIONS,
  CAMPAIGN_STATUS_OPTIONS,
  hasActiveMarketingFilters,
  MARKETING_SORT_OPTIONS,
  type CampaignProfitabilityFilter,
  type ParsedMarketingFilterState,
} from "@/lib/marketing/marketing-params";
import { cn } from "@/lib/utils";

export interface CampaignPerformanceSectionProps {
  campaigns: CampaignPerformanceRow[];
  summary: MarketingAnalyticsReport["filteredCampaignSummary"];
  cohortCutoffDate: string;
  underperformanceThresholdDisclosure: string;
  filters: ParsedMarketingFilterState;
  channelOptions: MarketingChannelOption[];
  period: ResolvedReportingPeriod;
  parsedParams: ParsedOverviewParams;
}

const LIFECYCLE_BADGE: Record<
  CampaignLifecycleBucket,
  { label: string; variant: "positive" | "secondary" | "outline" | "warning" }
> = {
  active_at_period_end: { label: "Active at period end", variant: "positive" },
  ended_in_period: { label: "Ended in period", variant: "secondary" },
  paused_at_period_end: { label: "Paused at period end", variant: "warning" },
  prior_campaign_refund_tail: { label: "Prior refund tail", variant: "outline" },
};

function getCampaignKey(camp: CampaignPerformanceRow): string {
  return camp.campaignId ?? `${camp.channelSlug}:${camp.campaignCode ?? camp.campaignName}`;
}

export function CampaignPerformanceSection({
  campaigns,
  summary,
  cohortCutoffDate,
  underperformanceThresholdDisclosure,
  filters,
  channelOptions,
  period,
  parsedParams,
}: CampaignPerformanceSectionProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const [compareIds, setCompareIds] = React.useState<string[]>([]);

  const applyFilterChange = (nextPartial: Partial<ParsedMarketingFilterState>) => {
    const nextFilters: ParsedMarketingFilterState = {
      ...filters,
      ...nextPartial,
    };
    const href = `${buildMarketingHref({
      preset: parsedParams.preset,
      granularity:
        parsedParams.granularitySource === "explicit"
          ? parsedParams.granularity
          : undefined,
      compareMode: parsedParams.compareMode,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
      filters: nextFilters,
    })}#campaign-explorer`;
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const raw = (searchInputRef.current?.value ?? "").trim();
    applyFilterChange({
      campaignSearch: raw.length > 0 ? raw.slice(0, 64) : undefined,
    });
  };

  const resetFilters = () => {
    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }
    applyFilterChange({
      channelSlug: undefined,
      campaignStatus: "all",
      campaignPerf: "all",
      campaignSearch: undefined,
      sortBy: "spend",
    });
  };

  const toggleCompare = (campaignId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(campaignId)) {
        return prev.filter((id) => id !== campaignId);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), campaignId];
      }
      return [...prev, campaignId];
    });
  };

  const comparedCampaigns = React.useMemo(
    () => campaigns.filter((c) => compareIds.includes(getCampaignKey(c))),
    [campaigns, compareIds]
  );

  const filtersActive = hasActiveMarketingFilters(filters);

  return (
    <Card aria-labelledby="campaign-performance-heading" id="campaign-explorer">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="campaign-performance-heading">
              Campaign Lifecycle &amp; Profitability Ledger
            </CardTitle>
            <Badge variant="outline" className="font-numeric">
              {summary.count.toLocaleString("en-NG")} campaigns
            </Badge>
            {summary.underperformingCount > 0 && (
              <Badge variant="negative" className="font-numeric">
                <AlertTriangle className="size-3" aria-hidden="true" />
                {summary.underperformingCount} underperforming
              </Badge>
            )}
          </div>
          <CardDescription className="max-w-[58ch]">
            Historical campaigns active or incurring spend/refunds inside{" "}
            <span className="font-numeric font-medium text-ink">
              {period.startDate} to {period.endDate}
            </span>
            . Select up to 3 campaigns to compare side-by-side.
          </CardDescription>
        </div>

        <CardAction className="flex flex-wrap items-center gap-2 print:hidden">
          {isPending && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              Updating
            </span>
          )}
          {filtersActive && (
            <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset filters
            </Button>
          )}
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Search & Filter Controls */}
        <div className="space-y-3 border-b border-border/80 pb-4 print:hidden">
          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
              <label
                htmlFor="marketing-campaign-search"
                className="block text-xs font-medium text-ink-secondary"
              >
                Search Campaign Name, Code, or Objective
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 size-3.5 text-ink-muted"
                  aria-hidden="true"
                />
                <InputControl
                  ref={searchInputRef}
                  id="marketing-campaign-search"
                  defaultValue={filters.campaignSearch ?? ""}
                  placeholder="e.g. Festive, CMP-26, Prospecting, Footwear..."
                  className="pl-8"
                />
              </div>
            </div>
            <Button type="submit" size="sm" variant="default" disabled={isPending}>
              Filter Campaigns
            </Button>
          </form>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="marketing-channel-filter"
                className="block text-xs font-medium text-ink-secondary"
              >
                Channel
              </label>
              <SelectControl
                id="marketing-channel-filter"
                value={filters.channelSlug ?? "all"}
                disabled={isPending}
                onChange={(e) =>
                  applyFilterChange({
                    channelSlug: e.target.value === "all" ? undefined : e.target.value,
                  })
                }
              >
                <option value="all">All marketing channels</option>
                {channelOptions.map((opt) => (
                  <option key={opt.slug} value={opt.slug}>
                    {opt.name}
                  </option>
                ))}
              </SelectControl>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="marketing-status-filter"
                className="block text-xs font-medium text-ink-secondary"
              >
                Lifecycle Status
              </label>
              <SelectControl
                id="marketing-status-filter"
                value={filters.campaignStatus}
                disabled={isPending}
                onChange={(e) =>
                  applyFilterChange({
                    campaignStatus: e.target.value as CampaignStatusFilter,
                  })
                }
              >
                {CAMPAIGN_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectControl>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="marketing-perf-filter"
                className="block text-xs font-medium text-ink-secondary"
              >
                Profitability State
              </label>
              <SelectControl
                id="marketing-perf-filter"
                value={filters.campaignPerf}
                disabled={isPending}
                onChange={(e) =>
                  applyFilterChange({
                    campaignPerf: e.target.value as CampaignProfitabilityFilter,
                  })
                }
              >
                {CAMPAIGN_PROFITABILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectControl>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="marketing-sort-select"
                className="block text-xs font-medium text-ink-secondary"
              >
                Sort Campaigns By
              </label>
              <SelectControl
                id="marketing-sort-select"
                value={filters.sortBy}
                disabled={isPending}
                onChange={(e) =>
                  applyFilterChange({
                    sortBy: e.target.value as MarketingSortField,
                  })
                }
              >
                {MARKETING_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectControl>
            </div>
          </div>
        </div>

        {/* Side-by-Side Campaign Comparator (up to 3 selected campaigns) */}
        {comparedCampaigns.length > 0 ? (
          <div
            aria-labelledby="side-by-side-compare-heading"
            className="rounded-md border border-brand-border bg-brand-subtle/20 p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Columns2 className="size-4 text-brand" aria-hidden="true" />
                <h3
                  id="side-by-side-compare-heading"
                  className="text-sm font-semibold text-ink"
                >
                  Side-by-Side Campaign Comparison ({comparedCampaigns.length}/3)
                </h3>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCompareIds([])}
              >
                <X className="size-3.5" aria-hidden="true" />
                Clear selection
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {comparedCampaigns.map((camp) => {
                const campKey = getCampaignKey(camp);
                return (
                <div
                  key={campKey}
                  className="rounded-md border border-border bg-surface p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-border/75 pb-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{camp.campaignName}</p>
                      <p className="font-mono text-ink-muted">
                        {camp.campaignCode} · {camp.channelName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleCompare(campKey)}
                      aria-label={`Remove ${camp.campaignName} from comparison`}
                      className="rounded p-1 text-ink-muted hover:bg-surface-muted hover:text-ink"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <dl className="mt-2.5 space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Period Spend</dt>
                      <dd className="font-numeric font-medium text-ink">
                        <Money value={camp.spendAmount} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Attributed Orders / CPA</dt>
                      <dd className="font-numeric text-ink-secondary">
                        {camp.attributedOrders} · {camp.cpa ? <Money value={camp.cpa} /> : "N/A"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Cohort Net Sales</dt>
                      <dd className="font-numeric font-medium text-ink">
                        <Money value={camp.cohortNetSales} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Cohort ROAS / Breakeven</dt>
                      <dd className="font-numeric font-semibold text-ink">
                        {camp.cohortRoas !== null ? `${camp.cohortRoas}x` : "N/A"} /{" "}
                        {camp.cohortBreakevenRoas !== null ? `${camp.cohortBreakevenRoas}x` : "N/A"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-t border-border/60 pt-1.5">
                      <dt className="text-ink-muted">Cohort Contrib. After Fees</dt>
                      <dd className="font-numeric font-semibold">
                        <Money
                          value={camp.cohortContributionAfterFees}
                          accountingParens
                          emphasizeNegative
                        />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Period-Ledger Net Sales</dt>
                      <dd className="font-numeric text-ink-secondary">
                        <Money value={camp.attributedNetSales} />
                      </dd>
                    </div>
                  </dl>
                </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Filtered Totals Strip */}
        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border/80 bg-surface-subtle/55 p-3.5 text-xs sm:grid-cols-5">
          <div>
            <dt className="text-ink-muted">Filtered Paid Spend</dt>
            <dd className="mt-1 font-numeric text-sm font-semibold text-ink">
              <Money value={summary.spendAmount} />
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Orders</dt>
            <dd className="mt-1 font-numeric text-sm font-semibold text-ink">
              {summary.attributedOrders.toLocaleString("en-NG")}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Cohort Net Sales</dt>
            <dd className="mt-1 font-numeric text-sm font-semibold text-ink">
              <Money value={summary.cohortNetSales} />
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Cohort Contrib. After Fees</dt>
            <dd className="mt-1 font-numeric text-sm font-semibold">
              <Money
                value={summary.cohortContributionAfterFees}
                accountingParens
                emphasizeNegative
              />
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Period Net Sales</dt>
            <dd className="mt-1 font-numeric text-sm font-semibold text-ink-secondary">
              <Money value={summary.attributedNetSales} />
            </dd>
          </div>
        </dl>

        {/* Campaign Table */}
        {campaigns.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-surface-subtle/40 px-4 py-10 text-center text-sm text-ink-secondary">
            No campaigns match the active filters in this reporting window.
          </div>
        ) : (
          <div className="-mx-6 overflow-x-auto border-y border-border/80">
            <Table bordered={false}>
              <TableHeader>
                <TableRow className="bg-surface-muted/45 hover:bg-surface-muted/45">
                  <TableHead stickyColumn className="min-w-[220px]">
                    Campaign
                  </TableHead>
                  <TableHead>Channel &amp; Lifecycle</TableHead>
                  <TableHead numeric>Period Spend / CTR</TableHead>
                  <TableHead numeric>Orders / CPA</TableHead>
                  <TableHead numeric>Cohort Net Sales</TableHead>
                  <TableHead numeric>Cohort ROAS</TableHead>
                  <TableHead numeric>Breakeven</TableHead>
                  <TableHead numeric>Contrib. After Fees</TableHead>
                  <TableHead numeric>Period Net Sales</TableHead>
                  <TableHead>Signal</TableHead>
                  <TableHead numeric className="print:hidden">
                    Compare
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((camp) => {
                  const campKey = getCampaignKey(camp);
                  const lifecycleMeta = LIFECYCLE_BADGE[camp.lifecycleBucket];
                  const hasSpend = d(camp.spendAmount).gt(ZERO);
                  const isCompared = compareIds.includes(campKey);

                  return (
                    <TableRow
                      key={campKey}
                      className={cn(
                        camp.isUnderperforming && "bg-negative-bg/15 hover:bg-negative-bg/25",
                        isCompared && "bg-brand-subtle/25"
                      )}
                    >
                      <TableCell stickyColumn className="align-top">
                        <div className="space-y-0.5">
                          <p className="font-medium text-ink">{camp.campaignName}</p>
                          <p className="font-numeric text-xs text-ink-muted">
                            {camp.campaignCode} · {camp.campaignStartDate ?? "—"} →{" "}
                            {camp.campaignEndDate ?? "Ongoing"}
                          </p>
                          {camp.objective ? (
                            <p className="text-xs text-ink-muted">{camp.objective}</p>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-xs font-medium text-ink-secondary">
                            {camp.channelName}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            <Badge variant={lifecycleMeta.variant}>{lifecycleMeta.label}</Badge>
                            {camp.datasetStatus === "paused" && (
                              <Badge variant="warning">Paused (snapshot)</Badge>
                            )}
                            {camp.isZeroSpendRefundTail && (
                              <Badge variant="outline">Zero-Spend Tail</Badge>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell numeric className="align-top">
                        {hasSpend ? (
                          <div className="flex flex-col items-end">
                            <Money value={camp.spendAmount} />
                            <span className="font-numeric text-xs text-ink-muted">
                              {camp.ctrPct}% CTR · {camp.clicks.toLocaleString("en-NG")} clk
                            </span>
                          </div>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell numeric className="align-top">
                        <div className="flex flex-col items-end font-numeric">
                          <span>{camp.attributedOrders.toLocaleString("en-NG")}</span>
                          <span className="text-xs text-ink-muted">
                            {camp.cpa ? <Money value={camp.cpa} /> : "—"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell numeric className="align-top">
                        <Money value={camp.cohortNetSales} />
                      </TableCell>
                      <TableCell numeric className="align-top font-medium">
                        {camp.cohortRoas !== null ? `${camp.cohortRoas}x` : "N/A"}
                      </TableCell>
                      <TableCell numeric className="align-top text-ink-secondary">
                        {camp.cohortBreakevenRoas !== null
                          ? `${camp.cohortBreakevenRoas}x`
                          : "N/A"}
                      </TableCell>
                      <TableCell numeric className="align-top font-semibold">
                        <div className="flex flex-col items-end">
                          <Money
                            value={camp.cohortContributionAfterFees}
                            accountingParens
                            emphasizeNegative
                          />
                          <span className="font-numeric text-xs font-normal text-ink-muted">
                            Pre-fee:{" "}
                            <Money
                              value={camp.cohortContributionAfterCogsAndAdSpend}
                              accountingParens
                            />
                          </span>
                        </div>
                      </TableCell>
                      <TableCell numeric className="align-top text-ink-secondary">
                        <Money value={camp.attributedNetSales} />
                      </TableCell>
                      <TableCell className="align-top">
                        {camp.isUnderperforming ? (
                          <Badge variant="negative">Negative Margin</Badge>
                        ) : camp.isZeroSpendRefundTail ? (
                          <Badge variant="secondary">Post-End Refunds</Badge>
                        ) : (
                          <Badge variant="positive">Contributing</Badge>
                        )}
                      </TableCell>
                      <TableCell numeric className="align-top print:hidden">
                        <Button
                          type="button"
                          size="sm"
                          variant={isCompared ? "default" : "outline"}
                          onClick={() => toggleCompare(campKey)}
                        >
                          {isCompared ? "Selected" : "Compare"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
        <div className="max-w-[78ch] space-y-1">
          <p>{underperformanceThresholdDisclosure}</p>
          <p>
            Cohort metrics reflect window orders matched to associated refunds recorded up to{" "}
            <span className="font-numeric font-medium text-ink-secondary">{cohortCutoffDate}</span>
            . Historical active/ended classification uses start and end dates because no{" "}
            <span className="font-mono">paused_at</span> date exists in the schema.
          </p>
        </div>
      </CardFooter>
    </Card>
  );
}
