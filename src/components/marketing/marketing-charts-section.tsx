"use client";

import * as React from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { MONARCH_CHART_COLORS, useChartMounted } from "@/components/charts/chart-theme";
import { CompositionDonutChart } from "@/components/charts/composition-donut-chart";
import { RankedHorizontalBarChart } from "@/components/charts/ranked-horizontal-bar-chart";
import { formatAccountingNGN, formatCompactNGN, Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  CampaignPerformanceRow,
  ChannelPerformanceRow,
  MarketingTrendBucket,
} from "@/lib/finance/marketing";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";
import type { PaidChannelSpendShareItem } from "@/lib/marketing/get-marketing-data";
import { cn } from "@/lib/utils";

export interface MarketingChartsSectionProps {
  trend: MarketingTrendBucket[];
  channels: ChannelPerformanceRow[];
  campaigns?: CampaignPerformanceRow[];
  paidSpendComposition: PaidChannelSpendShareItem[];
  totalPaidSpend: string;
  granularity: ResolvedReportingPeriod["granularity"];
}

interface MarketingTrendChartDatum {
  key: string;
  label: string;
  shortLabel: string;
  isPartial: boolean;
  spendNum: number;
  salesNum: number;
  contribNum: number;
  spendExact: string;
  salesExact: string;
  contribExact: string;
  paidRoas: string | null;
  blendedRoas: string | null;
  paidRoasNum: number | null;
  blendedRoasNum: number | null;
}

function MarketingTrendTooltip({
  active,
  payload,
  basisLabel,
  revenueScopeLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: MarketingTrendChartDatum }>;
  basisLabel: string;
  revenueScopeLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[245px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/80 pb-1.5">
        <span className="font-semibold text-ink">{item.label}</span>
        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-ink-secondary">
          {basisLabel}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Paid Ad Spend</span>
          <span className="font-numeric font-medium text-ink">
            {formatAccountingNGN(item.spendExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">{revenueScopeLabel}</span>
          <span className="font-numeric font-semibold text-info">
            {formatAccountingNGN(item.salesExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Paid Contrib. After Fees</span>
          <span
            className={cn(
              "font-numeric font-semibold",
              item.contribNum < 0 ? "text-negative" : "text-positive"
            )}
          >
            {formatAccountingNGN(item.contribExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1 text-ink-muted">
          <span>Paid / Blended ROAS</span>
          <span className="font-numeric font-medium text-ink">
            {item.paidRoas ? `${item.paidRoas}x` : "N/A"} /{" "}
            {item.blendedRoas ? `${item.blendedRoas}x` : "N/A"}
          </span>
        </div>
      </div>
    </div>
  );
}

function RoasTrendTooltip({
  active,
  payload,
  basisLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: MarketingTrendChartDatum }>;
  basisLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[235px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/80 pb-1.5">
        <span className="font-semibold text-ink">{item.label}</span>
        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-ink-secondary">
          {basisLabel}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Paid ROAS</span>
          <span className="font-numeric font-semibold text-positive">
            {item.paidRoas !== null ? `${item.paidRoas}x` : "N/A (₦0 spend)"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Blended ROAS</span>
          <span className="font-numeric font-semibold text-info">
            {item.blendedRoas !== null ? `${item.blendedRoas}x` : "N/A (₦0 spend)"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1 text-ink-muted">
          <span>Paid Spend</span>
          <span className="font-numeric text-ink-secondary">
            {formatAccountingNGN(item.spendExact)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function MarketingChartsSection({
  trend,
  channels,
  campaigns = [],
  paidSpendComposition,
  totalPaidSpend,
  granularity,
}: MarketingChartsSectionProps) {
  const mounted = useChartMounted();
  const [basis, setBasis] = React.useState<"cohort" | "period">("cohort");
  const [revenueScope, setRevenueScope] = React.useState<"paid" | "total">("paid");
  const [viewMode, setViewMode] = React.useState<"chart" | "table">("chart");
  const [channelBarMetric, setChannelBarMetric] = React.useState<
    "net_sales" | "roas" | "contribution"
  >("net_sales");
  const [campaignBarMetric, setCampaignBarMetric] = React.useState<
    "net_sales" | "roas" | "contribution"
  >("net_sales");

  const chartData: MarketingTrendChartDatum[] = React.useMemo(
    () =>
      trend.map((pt) => {
        const salesExact =
          basis === "cohort"
            ? revenueScope === "paid"
              ? pt.cohortAttributedPaidNetSales
              : pt.cohortTotalAttributedNetSales
            : revenueScope === "paid"
              ? pt.attributedPaidNetSales
              : pt.totalAttributedNetSales;
        const contribExact =
          basis === "cohort"
            ? pt.cohortPaidContributionAfterFees
            : pt.paidNetContributionAfterFees;
        const paidRoas = basis === "cohort" ? pt.cohortPaidRoas : pt.paidRoas;
        const blendedRoas = basis === "cohort" ? pt.cohortBlendedRoas : pt.blendedRoas;
        return {
          key: pt.key,
          label: pt.label,
          shortLabel: granularity === "daily" ? pt.label.slice(5) : pt.label,
          isPartial: pt.isPartial,
          spendNum: d(pt.totalPaidSpend).toNumber(),
          salesNum: d(salesExact).toNumber(),
          contribNum: d(contribExact).toNumber(),
          spendExact: pt.totalPaidSpend,
          salesExact,
          contribExact,
          paidRoas,
          blendedRoas,
          paidRoasNum: paidRoas !== null ? Number(paidRoas) : null,
          blendedRoasNum: blendedRoas !== null ? Number(blendedRoas) : null,
        };
      }),
    [trend, basis, revenueScope, granularity]
  );

  const hasNegatives = chartData.some((pt) => pt.contribNum < 0 || pt.salesNum < 0);

  const comparableCampaigns = React.useMemo(() => {
    const eligible =
      campaignBarMetric === "roas"
        ? campaigns.filter((c) => c.cohortRoas !== null)
        : campaigns;
    return eligible.slice(0, 10);
  }, [campaigns, campaignBarMetric]);

  return (
    <div className="space-y-6">
      {/* Row 1: Spend vs Attributed Revenue & Contribution + Spend Allocation Donut */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card aria-labelledby="marketing-trend-heading" className="xl:col-span-7">
          <CardHeader className="flex flex-col gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle as="h2" id="marketing-trend-heading">
                  Spend vs. Attributed Revenue &amp; Contribution
                </CardTitle>
                <Badge variant="outline" className="capitalize">
                  {granularity}
                </Badge>
              </div>
              <CardDescription className="max-w-[56ch]">
                Compare marketing spend over time against paid or total attributed net sales
                and paid contribution after COGS, spend, and payment fees.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Attribution timing basis"
                  className="inline-flex flex-wrap items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={basis === "cohort"}
                    onClick={() => setBasis("cohort")}
                    className={cn(
                      "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      basis === "cohort"
                        ? "border-brand bg-brand font-semibold text-brand-ink"
                        : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    )}
                  >
                    Order-Cohort
                  </button>
                  <button
                    type="button"
                    aria-pressed={basis === "period"}
                    onClick={() => setBasis("period")}
                    className={cn(
                      "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      basis === "period"
                        ? "border-brand bg-brand font-semibold text-brand-ink"
                        : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    )}
                  >
                    Period-Ledger
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Revenue series scope"
                  className="inline-flex flex-wrap items-center gap-1 print:hidden"
                >
                  <button
                    type="button"
                    aria-pressed={revenueScope === "paid"}
                    onClick={() => setRevenueScope("paid")}
                    className={cn(
                      "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      revenueScope === "paid"
                        ? "border-border-strong bg-surface-elevated font-semibold text-ink"
                        : "border-border-control bg-surface-subtle text-ink-muted hover:text-ink"
                    )}
                  >
                    Paid Sales
                  </button>
                  <button
                    type="button"
                    aria-pressed={revenueScope === "total"}
                    onClick={() => setRevenueScope("total")}
                    className={cn(
                      "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      revenueScope === "total"
                        ? "border-border-strong bg-surface-elevated font-semibold text-ink"
                        : "border-border-control bg-surface-subtle text-ink-muted hover:text-ink"
                    )}
                  >
                    Total Sales
                  </button>
                </div>
              </div>

              <div
                role="group"
                aria-label="Trend display format"
                className="inline-flex flex-wrap items-center gap-1 print:hidden"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "chart"}
                  onClick={() => setViewMode("chart")}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                    viewMode === "chart"
                      ? "border-brand bg-brand font-semibold text-brand-ink"
                      : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  )}
                >
                  <BarChart3 className="size-3.5" aria-hidden="true" />
                  Chart
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "table"}
                  onClick={() => setViewMode("table")}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                    viewMode === "table"
                      ? "border-brand bg-brand font-semibold text-brand-ink"
                      : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  )}
                >
                  <Table2 className="size-3.5" aria-hidden="true" />
                  Table
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent className={viewMode === "table" ? "p-0" : "space-y-3"}>
            {viewMode === "chart" ? (
              <>
                <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2.5 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/35"
                      aria-hidden="true"
                    />
                    {revenueScope === "paid"
                      ? "Attributed Paid Net Sales"
                      : "Total Attributed Net Sales"}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-4 bg-[#d6ad78]" aria-hidden="true" />
                    Paid Ad Spend
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-4 bg-[#10b981]" aria-hidden="true" />
                    Paid Contribution After Fees
                  </span>
                </div>

                <div
                  className="h-[290px] w-full"
                  role="img"
                  aria-label="Marketing spend, attributed sales, and contribution chart"
                >
                  {!mounted ? (
                    <Skeleton className="h-full w-full" />
                  ) : (
                    <ResponsiveContainer width="100%" height={290}>
                      <ComposedChart
                        data={chartData}
                        margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid
                          stroke={MONARCH_CHART_COLORS.grid}
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="shortLabel"
                          tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                          axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                          tickLine={false}
                          minTickGap={18}
                        />
                        <YAxis
                          tickFormatter={(v: number) => formatCompactNGN(String(v))}
                          tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                          axisLine={false}
                          tickLine={false}
                          width={68}
                        />
                        <Tooltip
                          content={
                            <MarketingTrendTooltip
                              basisLabel={
                                basis === "cohort" ? "Order-Cohort" : "Period-Ledger"
                              }
                              revenueScopeLabel={
                                revenueScope === "paid"
                                  ? "Attributed Paid Net Sales"
                                  : "Total Attributed Net Sales"
                              }
                            />
                          }
                          cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
                        />
                        {hasNegatives ? (
                          <ReferenceLine y={0} stroke={MONARCH_CHART_COLORS.axisLine} />
                        ) : null}
                        <Bar
                          dataKey="salesNum"
                          name={
                            revenueScope === "paid"
                              ? "Attributed Paid Net Sales"
                              : "Total Attributed Net Sales"
                          }
                          fill={MONARCH_CHART_COLORS.blue}
                          fillOpacity={0.22}
                          stroke={MONARCH_CHART_COLORS.blue}
                          radius={[3, 3, 0, 0]}
                          maxBarSize={32}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="spendNum"
                          name="Paid Spend"
                          stroke={MONARCH_CHART_COLORS.bronze}
                          strokeWidth={2}
                          dot={chartData.length <= 16 ? { r: 2.5 } : false}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="contribNum"
                          name="Contribution After Fees"
                          stroke={MONARCH_CHART_COLORS.emerald}
                          strokeWidth={2.5}
                          dot={chartData.length <= 16 ? { r: 3 } : false}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </>
            ) : (
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    <TableHead stickyColumn>Bucket</TableHead>
                    <TableHead numeric>Paid Spend</TableHead>
                    <TableHead numeric>
                      {revenueScope === "paid" ? "Paid Net Sales" : "Total Net Sales"}
                    </TableHead>
                    <TableHead numeric>Paid ROAS</TableHead>
                    <TableHead numeric>Blended ROAS</TableHead>
                    <TableHead numeric>Contrib. After Fees</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {chartData.map((pt) => (
                    <TableRow key={pt.key}>
                      <TableCell stickyColumn className="font-medium text-ink">
                        {pt.label}
                        {pt.isPartial ? (
                          <Badge variant="warning" className="ml-2">
                            Partial
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell numeric>
                        <Money value={pt.spendExact} />
                      </TableCell>
                      <TableCell numeric>
                        <Money value={pt.salesExact} />
                      </TableCell>
                      <TableCell numeric>{pt.paidRoas ? `${pt.paidRoas}x` : "N/A"}</TableCell>
                      <TableCell numeric>{pt.blendedRoas ? `${pt.blendedRoas}x` : "N/A"}</TableCell>
                      <TableCell numeric>
                        <Money value={pt.contribExact} accountingParens emphasizeNegative />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Paid Spend Allocation Donut */}
        <Card aria-labelledby="spend-mix-heading" className="xl:col-span-5">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle as="h2" id="spend-mix-heading">
                Paid Ad Spend Allocation
              </CardTitle>
              <CardDescription className="max-w-[44ch]">
                Share of paid advertising investment across active paid acquisition channels.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <CompositionDonutChart
              data={paidSpendComposition.map((item) => ({
                key: item.channelSlug,
                label: item.channelName,
                value: item.spendAmount,
                sharePct: item.shareOfSpendPct,
                secondaryLabel: item.cohortRoas ? `${item.cohortRoas}x` : undefined,
              }))}
              centerLabel="Paid Spend"
              centerValue={totalPaidSpend}
              ariaLabel="Paid marketing spend composition by channel"
            />
          </CardContent>
          <CardFooter>
            <p className="max-w-[48ch]">
              Organic &amp; Direct operates at ₦0.00 ad spend and is compared separately in the
              channel benchmark chart below.
            </p>
          </CardFooter>
        </Card>
      </div>

      {/* Row 2: ROAS Trend Trajectory + Channel Efficiency Bar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card aria-labelledby="roas-trend-heading" className="xl:col-span-6">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle as="h2" id="roas-trend-heading">
                Paid vs. Blended ROAS Trend
              </CardTitle>
              <Badge variant={basis === "cohort" ? "emerald" : "outline"}>
                {basis === "cohort" ? "Order-Cohort" : "Period-Ledger"}
              </Badge>
            </div>
            <CardDescription className="max-w-[50ch]">
              Return on ad spend trajectory over time. Null only when period ad spend is ₦0.00;
              negative-profitability periods keep numeric ROAS intact.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-[#10b981]" aria-hidden="true" />
                Paid ROAS (Paid Sales / Spend)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-[#60a5fa]" aria-hidden="true" />
                Blended ROAS (Total Sales / Spend)
              </span>
              <span className="font-numeric text-ink-muted">Reference: 1.00x Parity</span>
            </div>

            <div
              className="h-[255px] w-full"
              role="img"
              aria-label="Paid ROAS and Blended ROAS trend over time"
            >
              {!mounted ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={255}>
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke={MONARCH_CHART_COLORS.grid}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                      tickLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `${v.toFixed(1)}x`}
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                      width={54}
                    />
                    <Tooltip
                      content={
                        <RoasTrendTooltip
                          basisLabel={
                            basis === "cohort" ? "Order-Cohort" : "Period-Ledger"
                          }
                        />
                      }
                      cursor={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                    />
                    <ReferenceLine
                      y={1}
                      stroke={MONARCH_CHART_COLORS.amber}
                      strokeDasharray="4 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="blendedRoasNum"
                      name="Blended ROAS"
                      stroke={MONARCH_CHART_COLORS.blue}
                      strokeWidth={2}
                      connectNulls={false}
                      dot={chartData.length <= 16 ? { r: 2.5 } : false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="paidRoasNum"
                      name="Paid ROAS"
                      stroke={MONARCH_CHART_COLORS.emerald}
                      strokeWidth={2.5}
                      connectNulls={false}
                      dot={chartData.length <= 16 ? { r: 3 } : false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Channel Efficiency Horizontal Bar Comparison */}
        <Card aria-labelledby="channel-comparison-heading" className="xl:col-span-6">
          <CardHeader className="flex flex-col gap-3">
            <div className="min-w-0 space-y-1">
              <CardTitle as="h2" id="channel-comparison-heading">
                Channel Benchmark Comparison
              </CardTitle>
              <CardDescription className="max-w-[46ch]">
                Single-touch attribution across paid acquisition channels and Organic &amp; Direct.
              </CardDescription>
            </div>
            <div
              role="group"
              aria-label="Channel chart metric"
              className="inline-flex flex-wrap items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={channelBarMetric === "net_sales"}
                onClick={() => setChannelBarMetric("net_sales")}
                className={cn(
                  "min-h-11 rounded-md border px-2 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  channelBarMetric === "net_sales"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Cohort Sales
              </button>
              <button
                type="button"
                aria-pressed={channelBarMetric === "roas"}
                onClick={() => setChannelBarMetric("roas")}
                className={cn(
                  "min-h-11 rounded-md border px-2 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  channelBarMetric === "roas"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Paid ROAS
              </button>
              <button
                type="button"
                aria-pressed={channelBarMetric === "contribution"}
                onClick={() => setChannelBarMetric("contribution")}
                className={cn(
                  "min-h-11 rounded-md border px-2 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  channelBarMetric === "contribution"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Contrib.
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <RankedHorizontalBarChart
              data={channels
                .filter((ch) => channelBarMetric !== "roas" || ch.cohortRoas !== null)
                .map((ch, idx) => {
                  const val =
                    channelBarMetric === "net_sales"
                      ? ch.cohortNetSales
                      : channelBarMetric === "roas"
                        ? (ch.cohortRoas ?? "0")
                        : ch.cohortContributionAfterFees;
                  const isNeg = d(val).lt(0);
                  return {
                    key: ch.channelSlug,
                    label: ch.channelName,
                    value: val,
                    tone: isNeg
                      ? ("coral" as const)
                      : !ch.isPaidChannel
                        ? ("slate" as const)
                        : idx === 0
                          ? ("emerald" as const)
                          : ("blue" as const),
                    secondaryMeta: `${ch.attributedOrders.toLocaleString("en-NG")} orders · Spend: ${formatAccountingNGN(ch.spendAmount)}`,
                  };
                })}
              valueFormat={channelBarMetric === "roas" ? "multiplier" : "currency"}
              valueLabel={
                channelBarMetric === "net_sales"
                  ? "Cohort Net Sales"
                  : channelBarMetric === "roas"
                    ? "Order-Cohort ROAS"
                    : "Cohort Contribution After Fees"
              }
              ariaLabel="Channel performance comparison bar chart"
              height={265}
            />
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Campaign Performance Comparison Visualization */}
      {campaigns.length > 0 ? (
        <Card aria-labelledby="campaign-bar-comparison-heading">
          <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle as="h2" id="campaign-bar-comparison-heading">
                  Campaign Performance Comparison
                </CardTitle>
                <Badge variant="outline" className="font-numeric">
                  Top {comparableCampaigns.length} filtered campaigns
                </Badge>
              </div>
              <CardDescription className="max-w-[60ch]">
                Visual benchmark across active, ended, and filtered campaigns by Order-Cohort
                revenue, ROAS, or post-fee contribution (excluding fixed OpEx and courier zone fees).
              </CardDescription>
            </div>
            <div
              role="group"
              aria-label="Campaign comparison metric"
              className="inline-flex shrink-0 flex-wrap items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={campaignBarMetric === "net_sales"}
                onClick={() => setCampaignBarMetric("net_sales")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  campaignBarMetric === "net_sales"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Cohort Sales
              </button>
              <button
                type="button"
                aria-pressed={campaignBarMetric === "roas"}
                onClick={() => setCampaignBarMetric("roas")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  campaignBarMetric === "roas"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Cohort ROAS
              </button>
              <button
                type="button"
                aria-pressed={campaignBarMetric === "contribution"}
                onClick={() => setCampaignBarMetric("contribution")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  campaignBarMetric === "contribution"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Contrib. After Fees
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {comparableCampaigns.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                No campaigns with direct ad spend &gt; ₦0.00 qualify for ROAS comparison in this view.
              </p>
            ) : (
              <RankedHorizontalBarChart
                data={comparableCampaigns.map((camp) => {
                  const val =
                    campaignBarMetric === "net_sales"
                      ? camp.cohortNetSales
                      : campaignBarMetric === "roas"
                        ? (camp.cohortRoas ?? "0")
                        : camp.cohortContributionAfterFees;
                  const isNeg = d(camp.cohortContributionAfterFees).lte(0) && !camp.isZeroSpendRefundTail;
                  return {
                    key:
                      camp.campaignId ??
                      `${camp.channelSlug}:${camp.campaignCode ?? camp.campaignName}`,
                    label: `${camp.campaignName}`,
                    value: val,
                    tone: isNeg ? ("coral" as const) : ("emerald" as const),
                    secondaryMeta: `${camp.channelName} · ${camp.attributedOrders} orders · Spend: ${formatAccountingNGN(camp.spendAmount)} · Breakeven: ${camp.cohortBreakevenRoas ? `${camp.cohortBreakevenRoas}x` : "N/A"}`,
                  };
                })}
                valueFormat={campaignBarMetric === "roas" ? "multiplier" : "currency"}
                valueLabel={
                  campaignBarMetric === "net_sales"
                    ? "Cohort Net Sales"
                    : campaignBarMetric === "roas"
                      ? "Order-Cohort ROAS"
                      : "Cohort Contrib. After Fees"
                }
                ariaLabel="Campaign performance comparison horizontal bar chart"
                height={Math.max(220, comparableCampaigns.length * 42)}
              />
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
