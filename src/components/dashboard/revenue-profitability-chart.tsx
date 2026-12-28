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
import { formatAccountingNGN, formatCompactNGN, Money } from "@/components/finance/money";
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
import type { OverviewTrendPoint } from "@/lib/finance/overview";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";
import { cn } from "@/lib/utils";

export interface RevenueProfitabilityChartProps {
  trend: OverviewTrendPoint[];
  granularity: ResolvedReportingPeriod["granularity"];
  taxAllocationDisclosure: string;
}

interface ChartDatum {
  key: string;
  label: string;
  shortLabel: string;
  isPartial: boolean;
  netSalesNum: number;
  grossProfitNum: number;
  ebitNum: number;
  npatNum: number;
  netSalesExact: string;
  grossProfitExact: string;
  ebitExact: string;
  npatExact: string;
}

type SeriesMode = "all" | "sales_vs_ebit";

function formatAxisLabel(
  point: OverviewTrendPoint,
  granularity: ResolvedReportingPeriod["granularity"]
): string {
  if (granularity === "daily") {
    return point.label.slice(5);
  }
  return point.label;
}

function CustomTrendTooltip({
  active,
  payload,
  seriesMode,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: ChartDatum }>;
  seriesMode: SeriesMode;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[230px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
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
            Net Merchandise Sales
          </span>
          <span className="font-numeric font-semibold text-ink">
            {formatAccountingNGN(item.netSalesExact)}
          </span>
        </div>
        {seriesMode === "all" ? (
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-secondary">
              <span className="size-2.5 rounded-full bg-positive" aria-hidden="true" />
              Merchandise Gross Profit
            </span>
            <span className="font-numeric font-medium text-positive">
              {formatAccountingNGN(item.grossProfitExact)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
            Operating Profit (EBIT)
          </span>
          <span
            className={cn(
              "font-numeric font-semibold",
              item.ebitNum < 0 ? "text-negative" : "text-ink"
            )}
          >
            {formatAccountingNGN(item.ebitExact)}
          </span>
        </div>
        {seriesMode === "all" ? (
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-secondary">
              <span className="size-2.5 rounded-full bg-bronze" aria-hidden="true" />
              NPAT (Illustrative)
            </span>
            <span
              className={cn(
                "font-numeric font-medium",
                item.npatNum < 0 ? "text-negative" : "text-ink-secondary"
              )}
            >
              {formatAccountingNGN(item.npatExact)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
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

export function RevenueProfitabilityChart({
  trend,
  granularity,
  taxAllocationDisclosure,
}: RevenueProfitabilityChartProps) {
  const hasMounted = useIsClient();
  const [viewMode, setViewMode] = React.useState<"chart" | "table">("chart");
  const [seriesMode, setSeriesMode] = React.useState<SeriesMode>("all");

  const chartData: ChartDatum[] = React.useMemo(
    () =>
      trend.map((pt) => ({
        key: pt.key,
        label: pt.label,
        shortLabel: formatAxisLabel(pt, granularity),
        isPartial: pt.isPartial,
        netSalesNum: d(pt.netMerchandiseSales).toNumber(),
        grossProfitNum: d(pt.merchandiseGrossProfit).toNumber(),
        ebitNum: d(pt.operatingProfitEbit).toNumber(),
        npatNum: d(pt.netProfitAfterTax).toNumber(),
        netSalesExact: pt.netMerchandiseSales,
        grossProfitExact: pt.merchandiseGrossProfit,
        ebitExact: pt.operatingProfitEbit,
        npatExact: pt.netProfitAfterTax,
      })),
    [trend, granularity]
  );

  const hasNegativeValues = chartData.some(
    (pt) => pt.ebitNum < 0 || pt.npatNum < 0 || pt.grossProfitNum < 0
  );
  const hasPartialBuckets = chartData.some((pt) => pt.isPartial);
  const isSingleBucket = chartData.length === 1;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Revenue &amp; Profitability Trajectory</CardTitle>
            <Badge variant="outline" className="capitalize">
              {granularity} · {chartData.length} bucket{chartData.length === 1 ? "" : "s"}
            </Badge>
            {hasPartialBuckets ? (
              <Badge variant="warning">Contains partial boundary bucket</Badge>
            ) : null}
          </div>
          <CardDescription className="max-w-[56ch]">
            Separates ex-VAT Net Merchandise Sales (bars) from Merchandise Gross Profit, Operating Profit (EBIT), and Illustrative Net Profit (lines).
          </CardDescription>
        </div>

        <CardAction className="flex-wrap">
          {viewMode === "chart" ? (
            <div
              role="group"
              aria-label="Chart series focus"
              className="inline-flex items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={seriesMode === "all"}
                onClick={() => setSeriesMode("all")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                  seriesMode === "all"
                    ? "border-brand bg-brand text-brand-ink shadow-xs"
                    : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                All Tiers
              </button>
              <button
                type="button"
                aria-pressed={seriesMode === "sales_vs_ebit"}
                onClick={() => setSeriesMode("sales_vs_ebit")}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 lg:min-h-8",
                  seriesMode === "sales_vs_ebit"
                    ? "border-brand bg-brand text-brand-ink shadow-xs"
                    : "border-border-control bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Sales vs EBIT
              </button>
            </div>
          ) : null}

          <div
            role="group"
            aria-label="Visualization mode"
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
              <span>Chart</span>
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
              <span>Period Table</span>
            </button>
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className={viewMode === "table" ? "p-0" : "pt-5"}>
        {viewMode === "chart" ? (
          <div className="space-y-4">
            {isSingleBucket ? (
              <p className="max-w-[70ch] rounded-md border border-info-border bg-info-bg/60 px-3 py-2 text-xs text-info">
                Single summary bucket shown at {granularity} granularity.
                {granularity !== "daily"
                  ? " Switch Granularity above to Daily or Weekly for intra-period trajectory."
                  : ""}
              </p>
            ) : null}

            {/* Explicit Accessible Legend */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-secondary">
              <span className="inline-flex items-center gap-2">
                <span className="h-3 w-3 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/25" aria-hidden="true" />
                Net Merchandise Sales (Revenue Bar)
              </span>
              {seriesMode === "all" ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-0.5 w-4 bg-[#34d399]" aria-hidden="true" />
                  Merchandise Gross Profit
                </span>
              ) : null}
              <span className="inline-flex items-center gap-2">
                <span className="h-0.5 w-4 bg-[#10b981]" aria-hidden="true" />
                Operating Profit (EBIT)
              </span>
              {seriesMode === "all" ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-0.5 w-4 border-t-2 border-dashed border-[#d6ad78]" aria-hidden="true" />
                  Net Profit After Tax (Illustrative)
                </span>
              ) : null}
            </div>

            <div
              role="region"
              aria-label="Revenue and profitability chart"
              className="h-[320px] w-full min-w-0"
            >
              {hasMounted ? (
                <ResponsiveContainer width="100%" height={320} minWidth={0}>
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
                      tickLine={false}
                      axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                      minTickGap={22}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={84}
                      tickFormatter={(val: number) => formatCompactNGN(String(val))}
                    />
                    <Tooltip
                      content={<CustomTrendTooltip seriesMode={seriesMode} />}
                      cursor={{ fill: MONARCH_CHART_COLORS.cursor, fillOpacity: 0.7 }}
                    />
                    {hasNegativeValues ? (
                      <ReferenceLine y={0} stroke={MONARCH_CHART_COLORS.axisLine} strokeWidth={1.5} />
                    ) : null}
                    <Bar
                      dataKey="netSalesNum"
                      name="Net Merchandise Sales"
                      fill={MONARCH_CHART_COLORS.blue}
                      fillOpacity={0.22}
                      stroke={MONARCH_CHART_COLORS.blue}
                      strokeWidth={1}
                      maxBarSize={42}
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={false}
                    />
                    {seriesMode === "all" ? (
                      <Line
                        type="monotone"
                        dataKey="grossProfitNum"
                        name="Merchandise Gross Profit"
                        stroke={MONARCH_CHART_COLORS.emeraldSoft}
                        strokeWidth={2}
                        dot={
                          chartData.length <= 16
                            ? { r: 3, fill: MONARCH_CHART_COLORS.emeraldSoft }
                            : false
                        }
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                    ) : null}
                    <Line
                      type="monotone"
                      dataKey="ebitNum"
                      name="Operating Profit (EBIT)"
                      stroke={MONARCH_CHART_COLORS.emerald}
                      strokeWidth={2.5}
                      dot={
                        chartData.length <= 16
                          ? { r: 3.5, fill: MONARCH_CHART_COLORS.emerald }
                          : false
                      }
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                    />
                    {seriesMode === "all" ? (
                      <Line
                        type="monotone"
                        dataKey="npatNum"
                        name="Net Profit After Tax (Illustrative)"
                        stroke={MONARCH_CHART_COLORS.bronze}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={
                          chartData.length <= 16
                            ? { r: 2.5, fill: MONARCH_CHART_COLORS.bronze }
                            : false
                        }
                        activeDot={{ r: 4.5 }}
                        isAnimationActive={false}
                      />
                    ) : null}
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full flex-col justify-between py-4">
                  <Skeleton className="h-56 w-full" />
                  <div className="flex justify-between gap-4">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <Table
            bordered={false}
            containerClassName={
              chartData.length > 24 ? "max-h-[440px] overflow-y-auto" : undefined
            }
          >
            <TableHeader stickyHeader={chartData.length > 24}>
              <TableRow>
                <TableHead stickyColumn>Bucket</TableHead>
                <TableHead numeric>Net Merch. Sales</TableHead>
                <TableHead numeric>Gross Profit</TableHead>
                <TableHead numeric>Operating Profit (EBIT)</TableHead>
                <TableHead numeric>NPAT (Illustrative)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {chartData.map((row) => (
                <TableRow key={row.key}>
                  <TableCell stickyColumn className="font-medium text-ink">
                    <span>{row.label}</span>
                    {row.isPartial ? (
                      <Badge variant="warning" className="ml-2">
                        Partial
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.netSalesExact} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.grossProfitExact} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.ebitExact} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.npatExact} accountingParens />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CardFooter>
        <p className="max-w-[54ch] leading-relaxed">{taxAllocationDisclosure}</p>
      </CardFooter>
    </Card>
  );
}
