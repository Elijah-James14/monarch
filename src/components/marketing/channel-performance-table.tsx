import Link from "next/link";
import { ArrowUpRight, Filter } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type { ChannelPerformanceRow } from "@/lib/finance/marketing";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d, ZERO } from "@/lib/finance/precision";
import {
  buildMarketingHref,
  type ParsedMarketingFilterState,
} from "@/lib/marketing/marketing-params";
import { cn } from "@/lib/utils";

export interface ChannelPerformanceTableProps {
  channels: ChannelPerformanceRow[];
  cohortCutoffDate: string;
  activeChannelSlug?: string;
  filters?: ParsedMarketingFilterState;
  period?: ResolvedReportingPeriod;
  parsedParams?: ParsedOverviewParams;
}

export function ChannelPerformanceTable({
  channels,
  cohortCutoffDate,
  activeChannelSlug,
  filters,
  period,
  parsedParams,
}: ChannelPerformanceTableProps) {
  const canFilterChannels = Boolean(filters && period && parsedParams);

  return (
    <Card aria-labelledby="channel-performance-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="channel-performance-heading">
              Channel Efficiency Ledger
            </CardTitle>
            <Badge variant="outline" className="font-numeric">
              {channels.length} channels
            </Badge>
          </div>
          <CardDescription className="max-w-[58ch]">
            Order-Cohort ROAS and post-fee contribution (window orders paired with cohort refunds
            through{" "}
            <span className="font-numeric font-medium text-ink">{cohortCutoffDate}</span>) shown
            alongside Period-Ledger activity.
          </CardDescription>
        </div>

        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/reports">
              P&amp;L Marketing Line
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="p-0">
        {channels.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-ink-secondary">
            No channel records matched this reporting period and channel filter.
          </div>
        ) : (
          <Table bordered={false}>
            <TableHeader>
              <TableRow className="bg-surface-muted/45 hover:bg-surface-muted/45">
                <TableHead stickyColumn className="min-w-[175px]">
                  Channel
                </TableHead>
                <TableHead numeric>Period Spend</TableHead>
                <TableHead numeric>Orders</TableHead>
                <TableHead numeric>Cohort Net Sales</TableHead>
                <TableHead numeric>Cohort ROAS</TableHead>
                <TableHead numeric>Breakeven ROAS</TableHead>
                <TableHead numeric>Cohort Contrib.</TableHead>
                <TableHead numeric>Period Net Sales</TableHead>
                <TableHead numeric>Period ROAS</TableHead>
                <TableHead numeric>CTR / CPC</TableHead>
                {canFilterChannels ? (
                  <TableHead numeric className="print:hidden">
                    Campaigns
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {channels.map((ch) => {
                const isSelected = activeChannelSlug === ch.channelSlug;
                const hasSpend = d(ch.spendAmount).gt(ZERO);

                const filterHref =
                  canFilterChannels && filters && period && parsedParams
                    ? `${buildMarketingHref({
                        preset: parsedParams.preset,
                        granularity:
                          parsedParams.granularitySource === "explicit"
                            ? parsedParams.granularity
                            : undefined,
                        compareMode: parsedParams.compareMode,
                        startDate:
                          parsedParams.preset === "custom" ? period.startDate : undefined,
                        endDate:
                          parsedParams.preset === "custom" ? period.endDate : undefined,
                        filters: {
                          ...filters,
                          channelSlug: isSelected ? undefined : ch.channelSlug,
                        },
                      })}#campaign-explorer`
                    : null;

                return (
                  <TableRow
                    key={ch.channelId}
                    className={cn(isSelected && "bg-brand-subtle/35 hover:bg-brand-subtle/50")}
                  >
                    <TableCell stickyColumn className="font-medium text-ink">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{ch.channelName}</span>
                        <Badge variant={ch.isPaidChannel ? "info" : "secondary"}>
                          {ch.isPaidChannel ? "Paid" : "Owned / Direct"}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell numeric>
                      {hasSpend ? (
                        <Money value={ch.spendAmount} />
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </TableCell>
                    <TableCell numeric>{ch.attributedOrders.toLocaleString("en-NG")}</TableCell>
                    <TableCell numeric>
                      <Money value={ch.cohortNetSales} />
                    </TableCell>
                    <TableCell numeric className="font-medium">
                      {ch.cohortRoas !== null ? `${ch.cohortRoas}x` : "N/A"}
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      {ch.cohortBreakevenRoas !== null ? `${ch.cohortBreakevenRoas}x` : "N/A"}
                    </TableCell>
                    <TableCell numeric className="font-semibold">
                      <Money
                        value={ch.cohortContributionAfterFees}
                        accountingParens
                        emphasizeNegative
                      />
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      <Money value={ch.attributedNetSales} />
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      {ch.roas !== null ? `${ch.roas}x` : "N/A"}
                    </TableCell>
                    <TableCell numeric className="text-xs text-ink-secondary">
                      {hasSpend ? (
                        <div className="flex flex-col items-end">
                          <span>{ch.ctrPct}% CTR</span>
                          {ch.cpc !== null && (
                            <span className="text-ink-muted">
                              <Money value={ch.cpc} /> CPC
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </TableCell>
                    {filterHref ? (
                      <TableCell numeric className="print:hidden">
                        {ch.isPaidChannel ? (
                          <Button
                            asChild
                            size="sm"
                            variant={isSelected ? "default" : "outline"}
                          >
                            <Link href={filterHref}>
                              <Filter className="size-3" aria-hidden="true" />
                              {isSelected ? "Clear" : "Inspect"}
                            </Link>
                          </Button>
                        ) : (
                          <span className="text-xs text-ink-muted">Unattributed direct</span>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
        <p className="max-w-[74ch]">
          ROAS is N/A when direct advertising spend is zero; Breakeven ROAS is N/A when pre-ad
          contribution margin is non-positive. Campaign contribution reflects revenue less COGS,
          ad spend, and payment gateway fees—it is not business net profit.
        </p>
      </CardFooter>
    </Card>
  );
}
