import Link from "next/link";
import { ArrowUpRight, Info } from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DashboardOverviewReadyData } from "@/lib/dashboard/get-dashboard-overview-data";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";

export interface MarketingHighlightsSectionProps {
  marketing: DashboardOverviewReadyData["marketingHighlights"];
  period: ResolvedReportingPeriod;
}

export function MarketingHighlightsSection({
  marketing,
  period,
}: MarketingHighlightsSectionProps) {
  const {
    cohortCutoffDate,
    summary,
    kpisWithComparison,
    channels,
    flaggedActiveCampaigns,
    flaggedEndedCampaigns,
    activeUnderperformingCount,
    endedUnderperformingCount,
    attributionConventionNotice,
    cohortMethodologyDisclosure,
    underperformanceThresholdDisclosure,
  } = marketing;

  const cohortRoasDelta = kpisWithComparison.cohortPaidRoas.delta;
  const cohortRoasDeltaDec = cohortRoasDelta !== null ? d(cohortRoasDelta) : null;
  const cohortSalesDiffer =
    summary.cohortTotalAttributedNetSales !== summary.totalAttributedNetSales;
  const totalFlaggedCount = activeUnderperformingCount + endedUnderperformingCount;

  const renderCampaignAlertItem = (cmp: (typeof flaggedActiveCampaigns)[number], endedLabel?: string) => (
    <li
      key={cmp.campaignId ?? cmp.campaignCode ?? cmp.campaignName}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <strong className="font-semibold text-ink">{cmp.campaignName}</strong>{" "}
        <span>({cmp.channelName})</span>
        {endedLabel ? (
          <Badge variant="outline">{endedLabel}</Badge>
        ) : cmp.isLifecycleDateDerived && cmp.campaignEndDate ? (
          <Badge variant="outline">Active at close (ended {cmp.campaignEndDate})</Badge>
        ) : null}
        <span>
          · Cohort ROAS{" "}
          <span className="font-numeric">{cmp.cohortRoas ?? "—"}x</span>
          {cmp.cohortBreakevenRoas
            ? ` vs. ${cmp.cohortBreakevenRoas}x breakeven`
            : " (margin below breakeven)"}
        </span>
      </span>
      <span className="font-numeric font-medium text-negative">
        Campaign Contribution After COGS, Ad Spend &amp; Payment Fees:{" "}
        <Money value={cmp.cohortContributionAfterFees} accountingParens />
      </span>
    </li>
  );

  return (
    <Card aria-labelledby="marketing-highlights-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="marketing-highlights-heading">
              Marketing Performance &amp; Attribution Summary
            </CardTitle>
            <Badge variant="info">Single-Touch Last-Click</Badge>
            <Badge variant="outline" className="font-numeric">
              Cohort Cutoff: {cohortCutoffDate}
            </Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Period-Ledger Net Sales (reconciling to P&amp;L) paired transparently with Order-Cohort ROAS and Campaign Contribution After COGS, Ad Spend &amp; Payment Fees.
          </CardDescription>
        </div>

        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/marketing">
              Open Marketing Analytics
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      {/* Mandatory Attribution & Date-Basis Banner */}
      <div className="border-b border-info-border bg-info-bg/55 px-5 py-3">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-info">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="max-w-[65ch]">{attributionConventionNotice}</p>
            <p className="max-w-[65ch] text-ink-secondary">{cohortMethodologyDisclosure}</p>
          </div>
        </div>
      </div>

      {/* Marketing KPI Strip */}
      <div className="grid grid-cols-1 gap-px border-b border-border/80 bg-border/80 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5 bg-surface px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Paid Advertising Spend</span>
            <Badge variant="secondary">Spend Date</Badge>
          </div>
          <div className="text-xl font-semibold text-ink">
            <Money value={summary.totalPaidSpend} />
          </div>
          <div className="text-xs text-ink-muted">
            {period.comparison.available &&
            kpisWithComparison.totalPaidSpend.previous !== null ? (
              <span>
                Prior:{" "}
                <Money
                  value={kpisWithComparison.totalPaidSpend.previous}
                  accountingParens
                  className="text-ink-secondary"
                />
                {kpisWithComparison.totalPaidSpend.deltaAmount !== null ? (
                  <>
                    {" "}
                    (
                    <Money
                      value={kpisWithComparison.totalPaidSpend.deltaAmount}
                      showPositiveSign
                      emphasizeNegative={false}
                    />
                    )
                  </>
                ) : null}
              </span>
            ) : (
              "No baseline comparison"
            )}
          </div>
        </div>

        <div className="space-y-1.5 bg-surface px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Paid ROAS (Order-Cohort)</span>
            <Badge variant="outline">Cohort Basis</Badge>
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-numeric text-xl font-semibold text-ink">
              {summary.cohortPaidRoas ? `${summary.cohortPaidRoas}x` : "—"}
            </span>
            <span className="font-numeric text-xs text-ink-muted">
              Blended Cohort:{" "}
              {summary.cohortBlendedRoas ? `${summary.cohortBlendedRoas}x` : "—"}
            </span>
          </div>
          <div className="space-y-0.5 text-xs text-ink-muted">
            <div>
              {period.comparison.available &&
              kpisWithComparison.cohortPaidRoas.previous !== null ? (
                <span className="font-numeric">
                  Prior Cohort ROAS: {kpisWithComparison.cohortPaidRoas.previous}x
                  {cohortRoasDelta !== null && cohortRoasDeltaDec !== null
                    ? ` (${cohortRoasDeltaDec.gt(0) ? "+" : ""}${cohortRoasDelta}x)`
                    : ""}
                </span>
              ) : (
                `${summary.paidOrders.toLocaleString("en-NG")} paid orders`
              )}
            </div>
            <div className="font-numeric">
              Period-Ledger Paid ROAS: {summary.paidRoas ? `${summary.paidRoas}x` : "—"} · Blended:{" "}
              {summary.blendedRoas ? `${summary.blendedRoas}x` : "—"}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 bg-surface px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">
              Attributed Net Sales (Paid)
            </span>
            <Badge variant="outline">Period-Ledger</Badge>
          </div>
          <div className="text-xl font-semibold text-ink">
            <Money value={summary.attributedPaidNetSales} accountingParens />
          </div>
          <div className="space-y-0.5 text-xs text-ink-muted">
            <div>
              Organic/Direct: <Money value={summary.attributedOrganicNetSales} accountingParens /> ·
              P&amp;L Total: <Money value={summary.totalAttributedNetSales} accountingParens />
            </div>
            <div>
              Order-Cohort Net Sales:{" "}
              <Money value={summary.cohortTotalAttributedNetSales} accountingParens />
              {cohortSalesDiffer ? " (cohort refunds)" : ""}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 bg-surface px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">
              Paid Contrib. (Cohort)
            </span>
            {activeUnderperformingCount > 0 && endedUnderperformingCount > 0 ? (
              <Badge variant="warning">
                {activeUnderperformingCount} active · {endedUnderperformingCount} ended
              </Badge>
            ) : activeUnderperformingCount > 0 ? (
              <Badge variant="warning">
                {activeUnderperformingCount} active flagged
              </Badge>
            ) : endedUnderperformingCount > 0 ? (
              <Badge variant="warning">
                {endedUnderperformingCount} ended in period
              </Badge>
            ) : d(summary.totalPaidSpend).isZero() ? (
              <Badge variant="secondary">No paid spend</Badge>
            ) : (
              <Badge variant="positive">No flagged campaigns</Badge>
            )}
          </div>
          <div className="text-xl font-semibold text-ink">
            <Money value={summary.cohortPaidContributionAfterFees} accountingParens />
          </div>
          <div className="space-y-0.5 text-xs text-ink-muted">
            <div className="flex flex-wrap items-center gap-2">
              {period.comparison.available &&
              kpisWithComparison.cohortPaidContributionAfterFees.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.cohortPaidContributionAfterFees.deltaPct}
                  direction="positive-good"
                />
              ) : null}
              <span>After COGS, Ad Spend &amp; Fees (excl. courier/OpEx)</span>
            </div>
            <div>
              Period-Ledger Contrib.:{" "}
              <Money value={summary.paidNetContributionAfterFees} accountingParens />
            </div>
          </div>
        </div>
      </div>

      {/* Channel Attribution Table */}
      <CardContent className="p-0">
        <Table bordered={false}>
          <TableHeader>
            <TableRow>
              <TableHead stickyColumn className="max-w-[185px] sm:max-w-none">
                Channel (Single-Touch)
              </TableHead>
              <TableHead numeric>
                <span>Ad Spend</span>
                <span className="block font-normal normal-case tracking-normal text-ink-muted">
                  Spend Date
                </span>
              </TableHead>
              <TableHead numeric>Orders</TableHead>
              <TableHead numeric>
                <span>Attributed Net Sales</span>
                <span className="block font-normal normal-case tracking-normal text-ink-muted">
                  Period-Ledger (vs. Cohort)
                </span>
              </TableHead>
              <TableHead numeric>
                <span>ROAS</span>
                <span className="block font-normal normal-case tracking-normal text-ink-muted">
                  Order-Cohort (vs. Ledger)
                </span>
              </TableHead>
              <TableHead numeric>CPA</TableHead>
              <TableHead numeric>
                <span>Contrib. After COGS, Spend &amp; Fees</span>
                <span className="block font-normal normal-case tracking-normal text-ink-muted">
                  Order-Cohort (vs. Ledger)
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {channels.length > 0 ? (
              channels.map((ch) => (
                <TableRow key={ch.channelId}>
                  <TableCell
                    stickyColumn
                    className="max-w-[185px] font-medium text-ink sm:max-w-none"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{ch.channelName}</span>
                      {!ch.isPaidChannel ? (
                        <Badge variant="outline">Organic / ₦0 Spend</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell numeric>
                    <Money value={ch.spendAmount} />
                  </TableCell>
                  <TableCell numeric>{ch.attributedOrders.toLocaleString("en-NG")}</TableCell>
                  <TableCell numeric>
                    <div className="inline-flex flex-col items-end">
                      <Money value={ch.attributedNetSales} accountingParens />
                      {ch.cohortNetSales !== ch.attributedNetSales ? (
                        <span className="text-xs text-ink-muted">
                          Cohort: <Money value={ch.cohortNetSales} accountingParens />
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell numeric>
                    <div className="inline-flex flex-col items-end">
                      <span className="font-numeric">
                        {ch.cohortRoas ? `${ch.cohortRoas}x` : "—"}
                      </span>
                      {ch.cohortRoas && ch.roas && ch.roas !== ch.cohortRoas ? (
                        <span className="font-numeric text-xs text-ink-muted">
                          Ledger: {ch.roas}x
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell numeric>
                    {ch.cpa ? <Money value={ch.cpa} /> : "—"}
                  </TableCell>
                  <TableCell numeric>
                    <div className="inline-flex flex-col items-end">
                      <Money value={ch.cohortContributionAfterFees} accountingParens />
                      {ch.netContributionAfterFees !== ch.cohortContributionAfterFees ? (
                        <span className="text-xs text-ink-muted">
                          Ledger: <Money value={ch.netContributionAfterFees} accountingParens />
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="py-6 text-center text-sm text-ink-muted">
                  No marketing attribution activity recorded in the selected period.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>

      {/* Flagged Underperforming Campaigns (Active at Close + Ended Inside Selected Window) */}
      {totalFlaggedCount > 0 ? (
        <div className="space-y-3 border-t border-warning-border bg-warning-bg/50 px-5 py-3.5">
          {flaggedActiveCampaigns.length > 0 ? (
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-warning">
                Active Paid Campaigns Below Breakeven at Period Close (
                {activeUnderperformingCount > flaggedActiveCampaigns.length
                  ? `Top ${flaggedActiveCampaigns.length} of ${activeUnderperformingCount}`
                  : activeUnderperformingCount}
                )
              </div>
              <ul className="space-y-1.5 text-xs text-ink-secondary">
                {flaggedActiveCampaigns.map((cmp) => renderCampaignAlertItem(cmp))}
              </ul>
            </div>
          ) : null}

          {flaggedEndedCampaigns.length > 0 ? (
            <div className={flaggedActiveCampaigns.length > 0 ? "border-t border-warning-border/60 pt-2.5" : undefined}>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Ended Paid Campaigns Unprofitable Within Selected Period (
                {endedUnderperformingCount > flaggedEndedCampaigns.length
                  ? `Top ${flaggedEndedCampaigns.length} of ${endedUnderperformingCount}`
                  : endedUnderperformingCount}
                )
              </div>
              <ul className="space-y-1.5 text-xs text-ink-secondary">
                {flaggedEndedCampaigns.map((cmp) =>
                  renderCampaignAlertItem(
                    cmp,
                    cmp.campaignEndDate ? `Ended ${cmp.campaignEndDate}` : "Ended"
                  )
                )}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <CardFooter>
        <p className="max-w-[65ch] leading-relaxed">
          {underperformanceThresholdDisclosure}
        </p>
      </CardFooter>
    </Card>
  );
}
