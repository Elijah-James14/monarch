"use client";

import * as React from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { MONARCH_CHART_COLORS } from "@/components/charts/chart-theme";
import { formatAccountingNGN, formatCompactNGN, Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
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
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";
import type { SalesAnalyticsReport, SalesTrendBucket } from "@/lib/finance/sales";
import { toDeductionDisplay } from "@/lib/sales/sales-params";
import { cn } from "@/lib/utils";

export interface SalesTrendSectionProps {
  trend: SalesTrendBucket[];
  granularity: ResolvedReportingPeriod["granularity"];
  period: ResolvedReportingPeriod;
  kpisWithComparison: SalesAnalyticsReport["kpisWithComparison"];
}

type TrendFocusMode = "revenue" | "volume";

interface SalesChartDatum {
  key: string;
  label: string;
  shortLabel: string;
  isPartial: boolean;
  grossNum: number;
  netNum: number;
  refundsNum: number;
  orderCount: number;
  netAovNum: number;
  grossExact: string;
  discountsExact: string;
  refundsExact: string;
  netExact: string;
  grossAovExact: string;
  netAovExact: string;
}

function emptySubscribe() {
  return () => {};
}

function useIsClient(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function formatAxisLabel(
  bucket: SalesTrendBucket,
  granularity: ResolvedReportingPeriod["granularity"]
): string {
  if (granularity === "daily") {
    return bucket.label.slice(5);
  }
  return bucket.label;
}

function SalesTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: SalesChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[248px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/80 pb-1.5">
        <span className="font-semibold text-ink">{item.label}</span>
        {item.isPartial ? (
          <span className="rounded bg-warning-bg px-1.5 py-0.5 text-xs font-medium text-warning">
            Partial bucket
          </span>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span className="size-2.5 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/30" aria-hidden="true" />
            Gross Merchandise
          </span>
          <span className="font-numeric font-medium text-ink">
            {formatAccountingNGN(item.grossExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Less: Discounts</span>
          <span className="font-numeric text-ink-secondary">
            {formatAccountingNGN(toDeductionDisplay(item.discountsExact))}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Less: Refunds (Period)</span>
          <span className="font-numeric text-negative">
            {formatAccountingNGN(toDeductionDisplay(item.refundsExact))}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1">
          <span className="flex items-center gap-1.5 font-medium text-ink">
            <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
            Net Merchandise
          </span>
          <span
            className={cn(
              "font-numeric font-semibold",
              item.netNum < 0 ? "text-negative" : "text-ink"
            )}
          >
            {formatAccountingNGN(item.netExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1">
          <span className="text-ink-secondary">Order Count</span>
          <span className="font-numeric font-semibold text-ink">
            {item.orderCount.toLocaleString("en-NG")} orders
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Net AOV (pre-refund)</span>
          <span className="font-numeric text-ink-secondary">
            {formatAccountingNGN(item.netAovExact)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SalesTrendSection({
  trend,
  granularity,
  period,
  kpisWithComparison,
}: SalesTrendSectionProps) {
  const hasMounted = useIsClient();
  const [viewMode, setViewMode] = React.useState<"chart" | "table">("chart");
  const [focusMode, setFocusMode] = React.useState<TrendFocusMode>("revenue");

  const chartData: SalesChartDatum[] = React.useMemo(
    () =>
      trend.map((pt) => ({
        key: pt.key,
        label: pt.label,
        shortLabel: formatAxisLabel(pt, granularity),
        isPartial: pt.isPartial,
        grossNum: d(pt.grossMerchandiseSales).toNumber(),
        netNum: d(pt.netMerchandiseSales).toNumber(),
        refundsNum: d(pt.merchandiseReturnsAndRefunds).toNumber(),
        orderCount: pt.orderCount,
        netAovNum: d(pt.netAov).toNumber(),
        grossExact: pt.grossMerchandiseSales,
        discountsExact: pt.discounts,
        refundsExact: pt.merchandiseReturnsAndRefunds,
        netExact: pt.netMerchandiseSales,
        grossAovExact: pt.grossAov,
        netAovExact: pt.netAov,
      })),
    [trend, granularity]
  );

  const hasNegativeNet = chartData.some((pt) => pt.netNum < 0);
  const hasPartialBuckets = chartData.some((pt) => pt.isPartial);
  const isSingleBucket = chartData.length === 1;

  return (
    <Card aria-labelledby="sales-trend-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="sales-trend-heading">
              Sales &amp; Order Volume Trend
            </CardTitle>
            <Badge variant="outline" className="capitalize">
              {granularity} buckets
            </Badge>
            {hasPartialBuckets ? <Badge variant="warning">Includes partial bucket</Badge> : null}
          </div>
          <CardDescription className="max-w-[56ch]">
            Tracks Gross Merchandise Sales (order date) vs. Net Merchandise Sales (after
            discounts and refund-date returns) alongside order volume and pre-refund Net AOV.
          </CardDescription>
        </div>

        <CardAction className="flex-wrap">
          {viewMode === "chart" ? (
            <div
              role="group"
              aria-label="Chart focus series"
              className="inline-flex items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={focusMode === "revenue"}
                onClick={() => setFocusMode("revenue")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                  focusMode === "revenue"
                    ? "border-brand bg-brand text-brand-ink shadow-xs"
                    : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Gross vs Net
              </button>
              <button
                type="button"
                aria-pressed={focusMode === "volume"}
                onClick={() => setFocusMode("volume")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                  focusMode === "volume"
                    ? "border-brand bg-brand text-brand-ink shadow-xs"
                    : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Orders &amp; Net AOV
              </button>
            </div>
          ) : null}

          <div
            role="group"
            aria-label="View format"
            className="inline-flex items-center gap-1 print:hidden"
          >
            <button
              type="button"
              aria-pressed={viewMode === "chart"}
              onClick={() => setViewMode("chart")}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                viewMode === "chart"
                  ? "border-brand bg-brand text-brand-ink shadow-xs"
                  : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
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
                "inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                viewMode === "table"
                  ? "border-brand bg-brand text-brand-ink shadow-xs"
                  : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
              )}
            >
              <Table2 className="size-3.5" aria-hidden="true" />
              Period Table
            </button>
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Comparison Summary Context Strip */}
        {period.comparison.available ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border/80 pb-3 text-xs">
            <span className="font-medium text-ink-secondary">
              Baseline ({period.comparison.label}):
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-ink-muted">Gross:</span>
              {kpisWithComparison.grossMerchandiseSales.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.grossMerchandiseSales.deltaPct}
                  direction="positive-good"
                />
              ) : (
                <span className="font-numeric text-ink-muted">—</span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-ink-muted">Net:</span>
              {kpisWithComparison.netMerchandiseSales.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.netMerchandiseSales.deltaPct}
                  direction="positive-good"
                />
              ) : (
                <span className="font-numeric text-ink-muted">—</span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-ink-muted">Orders:</span>
              {kpisWithComparison.orderCount.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.orderCount.deltaPct}
                  direction="positive-good"
                />
              ) : (
                <span className="font-numeric text-ink-muted">—</span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-ink-muted">Net AOV:</span>
              {kpisWithComparison.netAov.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.netAov.deltaPct}
                  direction="positive-good"
                />
              ) : (
                <span className="font-numeric text-ink-muted">—</span>
              )}
            </span>
          </div>
        ) : null}

        {viewMode === "chart" ? (
          <>
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              {focusMode === "revenue" ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/30" aria-hidden="true" />
                    Gross Merchandise Sales (Ex-VAT)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-4 rounded-full bg-[#10b981]" aria-hidden="true" />
                    Net Merchandise Sales (Period Ledger)
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-xs bg-[#60a5fa]" aria-hidden="true" />
                    Order Count (Left Axis)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-4 rounded-full bg-[#10b981]" aria-hidden="true" />
                    Net AOV Ex-VAT (Right Axis)
                  </span>
                </>
              )}
            </div>

            {chartData.length === 0 ? (
              <div className="flex h-[320px] items-center justify-center rounded-md border border-dashed border-border bg-surface-subtle text-sm text-ink-muted">
                No time-series buckets available for this date range.
              </div>
            ) : !hasMounted ? (
              <div className="h-[320px] w-full">
                <Skeleton className="h-full w-full" />
              </div>
            ) : (
              <div
                className="h-[320px] w-full"
                role="img"
                aria-label="Sales performance and order volume chart"
              >
                <ResponsiveContainer width="100%" height={320}>
                  {focusMode === "revenue" ? (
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
                        tickFormatter={(val: number) => formatCompactNGN(String(val))}
                        tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                        axisLine={false}
                        tickLine={false}
                        width={68}
                      />
                      <Tooltip
                        content={<SalesTrendTooltip />}
                        cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
                      />
                      {hasNegativeNet ? (
                        <ReferenceLine
                          y={0}
                          stroke={MONARCH_CHART_COLORS.axisLine}
                          strokeDasharray="2 2"
                        />
                      ) : null}
                      <Bar
                        dataKey="grossNum"
                        name="Gross Merchandise Sales"
                        fill={MONARCH_CHART_COLORS.blue}
                        fillOpacity={0.22}
                        stroke={MONARCH_CHART_COLORS.blue}
                        strokeOpacity={0.65}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={isSingleBucket ? 64 : 34}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="netNum"
                        name="Net Merchandise Sales"
                        stroke={MONARCH_CHART_COLORS.emerald}
                        strokeWidth={2.5}
                        dot={{
                          r: isSingleBucket ? 5 : 2.5,
                          fill: MONARCH_CHART_COLORS.emerald,
                          strokeWidth: 0,
                        }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  ) : (
                    <ComposedChart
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
                        yAxisId="orders"
                        tickFormatter={(val: number) => val.toLocaleString("en-NG")}
                        tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                      />
                      <YAxis
                        yAxisId="aov"
                        orientation="right"
                        tickFormatter={(val: number) => formatCompactNGN(String(val))}
                        tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.emeraldSoft }}
                        axisLine={false}
                        tickLine={false}
                        width={68}
                      />
                      <Tooltip
                        content={<SalesTrendTooltip />}
                        cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
                      />
                      <Bar
                        yAxisId="orders"
                        dataKey="orderCount"
                        name="Order Count"
                        fill={MONARCH_CHART_COLORS.blue}
                        fillOpacity={0.75}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={isSingleBucket ? 64 : 34}
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="aov"
                        type="monotone"
                        dataKey="netAovNum"
                        name="Net AOV"
                        stroke={MONARCH_CHART_COLORS.emerald}
                        strokeWidth={2.5}
                        dot={{
                          r: isSingleBucket ? 5 : 2.5,
                          fill: MONARCH_CHART_COLORS.emerald,
                          strokeWidth: 0,
                        }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </>
        ) : (
          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn className="whitespace-nowrap">
                  Period Bucket
                </TableHead>
                <TableHead numeric>Orders</TableHead>
                <TableHead numeric>Gross Merch.</TableHead>
                <TableHead numeric>Discounts</TableHead>
                <TableHead numeric>Refunds (Period)</TableHead>
                <TableHead numeric>Net Merch.</TableHead>
                <TableHead numeric>Net AOV</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trend.map((pt) => (
                <TableRow key={pt.key}>
                  <TableCell stickyColumn className="whitespace-nowrap font-medium text-ink">
                    <span>{pt.label}</span>
                    {pt.isPartial ? (
                      <Badge variant="warning" className="ml-2">
                        Partial
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell numeric className="font-numeric text-ink-secondary">
                    {pt.orderCount.toLocaleString("en-NG")}
                  </TableCell>
                  <TableCell numeric>
                    <Money value={pt.grossMerchandiseSales} />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={toDeductionDisplay(pt.discounts)} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money
                      value={toDeductionDisplay(pt.merchandiseReturnsAndRefunds)}
                      accountingParens
                    />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={pt.netMerchandiseSales} emphasizeNegative className="font-semibold" />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={pt.netAov} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="max-w-[58ch]">
          Bucket totals sum identically to period Gross, Discounts, Refunds, and Net Merchandise
          Sales. Hover or switch to Period Table for exact kobo-level NGN figures.
        </span>
        {hasPartialBuckets ? (
          <span className="font-medium text-warning">
            Partial boundary buckets cover fewer calendar days than a full week, month, or quarter.
          </span>
        ) : null}
      </CardFooter>
    </Card>
  );
}
