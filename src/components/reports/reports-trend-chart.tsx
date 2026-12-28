"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, GitCompareArrows, Table2 } from "lucide-react";
import { MONARCH_CHART_COLORS, useChartMounted } from "@/components/charts/chart-theme";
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
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import type { PnlBucketColumn } from "@/lib/finance/pnl";
import { d } from "@/lib/finance/precision";
import type { PeriodComparisonSeriesPoint } from "@/lib/reports/get-reports-data";
import { cn } from "@/lib/utils";

interface FinancialTrendDatum {
  key: string;
  label: string;
  shortLabel: string;
  isPartial: boolean;
  netSalesNum: number;
  grossProfitNum: number;
  opexNum: number;
  ebitNum: number;
  npatNum: number;
  netSalesExact: string;
  grossProfitExact: string;
  opexExact: string;
  ebitExact: string;
  npatExact: string;
}

type TrendSeriesFocus = "all" | "profit_margin" | "cost_efficiency";

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: FinancialTrendDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[240px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/80 pb-1.5">
        <span className="font-semibold text-ink">{item.label}</span>
        {item.isPartial ? (
          <span className="rounded bg-warning-bg px-1.5 py-0.5 text-xs font-medium text-warning">
            Partial
          </span>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span
              className="size-2.5 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/35"
              aria-hidden="true"
            />
            Net Merch. Sales
          </span>
          <span className="font-numeric font-semibold text-ink">
            {formatAccountingNGN(item.netSalesExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span className="size-2.5 rounded-full bg-positive" aria-hidden="true" />
            Gross Profit
          </span>
          <span className="font-numeric font-medium text-positive">
            {formatAccountingNGN(item.grossProfitExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span className="size-2.5 rounded-full bg-warning" aria-hidden="true" />
            Total OpEx
          </span>
          <span className="font-numeric text-warning">
            {formatAccountingNGN(item.opexExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
            NPAT (Illustrative)
          </span>
          <span
            className={cn(
              "font-numeric font-semibold",
              item.npatNum < 0 ? "text-negative" : "text-brand-ink-subtle"
            )}
          >
            {formatAccountingNGN(item.npatExact)}
          </span>
        </div>
      </div>
    </div>
  );
}

export interface ReportsFinancialTrendCardProps {
  columns: PnlBucketColumn[];
  granularity: ResolvedReportingPeriod["granularity"];
  taxAllocationDisclosure: string;
}

export function ReportsFinancialTrendCard({
  columns,
  granularity,
  taxAllocationDisclosure,
}: ReportsFinancialTrendCardProps) {
  const mounted = useChartMounted();
  const [seriesFocus, setSeriesFocus] = React.useState<TrendSeriesFocus>("all");
  const [viewMode, setViewMode] = React.useState<"chart" | "table">("chart");

  const data: FinancialTrendDatum[] = React.useMemo(
    () =>
      columns.map((col) => ({
        key: col.key,
        label: col.label,
        shortLabel: granularity === "daily" ? col.label.slice(5) : col.label,
        isPartial: col.isPartial,
        netSalesNum: d(col.netMerchandiseSales).toNumber(),
        grossProfitNum: d(col.merchandiseGrossProfit).toNumber(),
        opexNum: d(col.operatingExpenses.totalOperatingExpenses).toNumber(),
        ebitNum: d(col.operatingProfitEbit).toNumber(),
        npatNum: d(col.netProfitAfterTax).toNumber(),
        netSalesExact: col.netMerchandiseSales,
        grossProfitExact: col.merchandiseGrossProfit,
        opexExact: col.operatingExpenses.totalOperatingExpenses,
        ebitExact: col.operatingProfitEbit,
        npatExact: col.netProfitAfterTax,
      })),
    [columns, granularity]
  );

  const hasNegatives = data.some(
    (pt) => pt.grossProfitNum < 0 || pt.ebitNum < 0 || pt.npatNum < 0
  );
  const isSubMonthly = granularity === "daily" || granularity === "weekly";

  return (
    <Card aria-labelledby="reports-trend-heading" className="xl:col-span-7">
      <CardHeader className="flex flex-col gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h3" id="reports-trend-heading">
              Revenue, Gross Profit, Expenses &amp; Net Profit Trend
            </CardTitle>
            <Badge variant="outline" className="capitalize">
              {granularity} · {data.length} bucket{data.length === 1 ? "" : "s"}
            </Badge>
          </div>
          <CardDescription className="max-w-[60ch]">
            Tracks ex-VAT Net Merchandise Sales alongside Merchandise Gross Profit, Operating
            Expenses, and Illustrative Net Profit After Tax from the P&amp;L column schedule.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          {viewMode === "chart" ? (
            <div
              role="group"
              aria-label="Trend series focus"
              className="inline-flex flex-wrap items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={seriesFocus === "all"}
                onClick={() => setSeriesFocus("all")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  seriesFocus === "all"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                All Series
              </button>
              <button
                type="button"
                aria-pressed={seriesFocus === "profit_margin"}
                onClick={() => setSeriesFocus("profit_margin")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  seriesFocus === "profit_margin"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Revenue &amp; Net Profit
              </button>
              <button
                type="button"
                aria-pressed={seriesFocus === "cost_efficiency"}
                onClick={() => setSeriesFocus("cost_efficiency")}
                className={cn(
                  "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                  seriesFocus === "cost_efficiency"
                    ? "border-brand bg-brand font-semibold text-brand-ink"
                    : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                )}
              >
                Gross Profit vs. OpEx
              </button>
            </div>
          ) : (
            <span className="text-xs text-ink-muted">Tabular period ledger values</span>
          )}

          <div
            role="group"
            aria-label="Trend display mode"
            className="inline-flex flex-wrap items-center gap-1"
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
              {seriesFocus !== "cost_efficiency" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2.5 rounded-xs border border-[#60a5fa] bg-[#60a5fa]/35"
                    aria-hidden="true"
                  />
                  Net Merch. Sales
                </span>
              ) : null}
              {seriesFocus !== "profit_margin" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-positive" aria-hidden="true" />
                  Gross Profit
                </span>
              ) : null}
              {seriesFocus !== "profit_margin" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-warning" aria-hidden="true" />
                  Operating Expenses
                </span>
              ) : null}
              {seriesFocus !== "cost_efficiency" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
                  NPAT (Illustrative)
                </span>
              ) : null}
            </div>

            <div
              className="h-[285px] w-full"
              role="img"
              aria-label="Revenue, Gross Profit, Operating Expenses, and Net Profit trend chart"
            >
              {!mounted ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={285}>
                  <ComposedChart
                    data={data}
                    margin={{ top: 10, right: 10, left: 4, bottom: 4 }}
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
                      minTickGap={22}
                    />
                    <YAxis
                      tickFormatter={(val: number) => formatCompactNGN(String(val))}
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                      width={68}
                    />
                    <Tooltip
                      content={<TrendTooltip />}
                      cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
                    />
                    {hasNegatives ? (
                      <ReferenceLine
                        y={0}
                        stroke={MONARCH_CHART_COLORS.axis}
                        strokeDasharray="2 2"
                      />
                    ) : null}
                    {seriesFocus !== "cost_efficiency" ? (
                      <Bar
                        dataKey="netSalesNum"
                        name="Net Merchandise Sales"
                        fill={MONARCH_CHART_COLORS.blue}
                        fillOpacity={0.28}
                        stroke={MONARCH_CHART_COLORS.blue}
                        strokeWidth={1}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={false}
                      />
                    ) : null}
                    {seriesFocus !== "profit_margin" ? (
                      <Line
                        type="monotone"
                        dataKey="grossProfitNum"
                        name="Merchandise Gross Profit"
                        stroke={MONARCH_CHART_COLORS.emeraldSoft}
                        strokeWidth={2}
                        dot={data.length <= 2}
                        isAnimationActive={false}
                      />
                    ) : null}
                    {seriesFocus !== "profit_margin" ? (
                      <Line
                        type="monotone"
                        dataKey="opexNum"
                        name="Operating Expenses"
                        stroke={MONARCH_CHART_COLORS.amber}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        dot={data.length <= 2}
                        isAnimationActive={false}
                      />
                    ) : null}
                    {seriesFocus !== "cost_efficiency" ? (
                      <Line
                        type="monotone"
                        dataKey="npatNum"
                        name="Net Profit After Tax"
                        stroke={MONARCH_CHART_COLORS.emerald}
                        strokeWidth={2.5}
                        dot={data.length <= 2}
                        isAnimationActive={false}
                      />
                    ) : null}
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
                <TableHead numeric>Net Merch. Sales</TableHead>
                <TableHead numeric>Gross Profit</TableHead>
                <TableHead numeric>Total OpEx</TableHead>
                <TableHead numeric>
                  {isSubMonthly ? "Allocated NPAT" : "NPAT (Illus.)"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row) => (
                <TableRow key={row.key}>
                  <TableCell stickyColumn className="font-medium text-ink">
                    {row.label}
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.netSalesExact} />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.grossProfitExact} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={row.opexExact} />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.npatExact} emphasizeNegative />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {isSubMonthly ? (
        <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
          <p className="max-w-[74ch]">{taxAllocationDisclosure}</p>
        </CardFooter>
      ) : null}
    </Card>
  );
}

interface ComparisonBarDatum {
  key: string;
  label: string;
  currentNum: number;
  previousNum: number;
  currentExact: string;
  previousExact: string;
  deltaAmount: string | null;
  deltaPct: string | null;
  inverseDirection: boolean;
}

function PeriodComparisonTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: ComparisonBarDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[235px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-2 border-b border-border/80 pb-1 font-semibold text-ink">
        {item.label}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Current Period</span>
          <span className="font-numeric font-semibold text-ink">
            {formatAccountingNGN(item.currentExact)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-secondary">Baseline Period</span>
          <span className="font-numeric text-ink-secondary">
            {formatAccountingNGN(item.previousExact)}
          </span>
        </div>
        {item.deltaAmount !== null ? (
          <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-1">
            <span className="text-ink-muted">Variance</span>
            <span className="font-numeric font-medium text-ink">
              {formatAccountingNGN(item.deltaAmount)}
              {item.deltaPct !== null ? ` (${item.deltaPct}%)` : ""}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface ReportsPeriodComparisonCardProps {
  series: PeriodComparisonSeriesPoint[];
  period: ResolvedReportingPeriod;
}

export function ReportsPeriodComparisonCard({
  series,
  period,
}: ReportsPeriodComparisonCardProps) {
  const mounted = useChartMounted();
  const hasBaseline =
    period.comparison.mode !== "none" &&
    period.comparison.available &&
    series.some((pt) => pt.previous !== null);

  const chartData: ComparisonBarDatum[] = React.useMemo(
    () =>
      series
        .filter((pt) => pt.previous !== null)
        .map((pt) => ({
          key: pt.lineKey,
          label: pt.label,
          currentNum: d(pt.current).toNumber(),
          previousNum: d(pt.previous ?? "0.00").toNumber(),
          currentExact: pt.current,
          previousExact: pt.previous ?? "0.00",
          deltaAmount: pt.deltaAmount,
          deltaPct: pt.deltaPct,
          inverseDirection: pt.inverseDirection,
        })),
    [series]
  );

  const hasNegatives = chartData.some((pt) => pt.currentNum < 0 || pt.previousNum < 0);

  return (
    <Card aria-labelledby="reports-comparison-heading" className="xl:col-span-5">
      <CardHeader className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle as="h3" id="reports-comparison-heading">
            Period-over-Period Comparison
          </CardTitle>
          <Badge variant="outline" className="uppercase">
            {period.comparison.mode === "none" ? "Baseline Off" : period.comparison.mode}
          </Badge>
        </div>
        <CardDescription className="max-w-[48ch]">
          {hasBaseline && period.comparison.startDate && period.comparison.endDate
            ? `Compares ${period.startDate}–${period.endDate} against ${period.comparison.startDate}–${period.comparison.endDate}.`
            : period.comparison.unavailableReason ??
              "Select Previous Period (PoP) or Previous Year (YoY) above to compare tier performance."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {!hasBaseline ? (
          <div className="flex min-h-[250px] flex-col items-center justify-center rounded-md border border-dashed border-border bg-surface-subtle/35 px-6 py-8 text-center">
            <GitCompareArrows className="mb-2 size-6 text-ink-muted" aria-hidden="true" />
            <p className="text-sm font-medium text-ink">Comparison baseline not active</p>
            <p className="mt-1 max-w-[36ch] text-xs text-ink-muted">
              {period.comparison.unavailableReason ??
                "Choose Previous Period or Previous Year in the reporting period controls to plot side-by-side P&L variances."}
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-[#10b981]" aria-hidden="true" />
                Current Period
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-[#64748b]" aria-hidden="true" />
                Comparison Baseline
              </span>
            </div>

            <div
              className="h-[265px] w-full"
              role="img"
              aria-label="Current period versus comparison baseline P&L tiers chart"
            >
              {!mounted ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={265}>
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke={MONARCH_CHART_COLORS.grid}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                      tickLine={false}
                      interval={0}
                      angle={-18}
                      textAnchor="end"
                      height={46}
                    />
                    <YAxis
                      tickFormatter={(val: number) => formatCompactNGN(String(val))}
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                      width={64}
                    />
                    <Tooltip
                      content={<PeriodComparisonTooltip />}
                      cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
                    />
                    {hasNegatives ? (
                      <ReferenceLine
                        y={0}
                        stroke={MONARCH_CHART_COLORS.axis}
                        strokeDasharray="2 2"
                      />
                    ) : null}
                    <Bar
                      dataKey="currentNum"
                      name="Current Period"
                      fill={MONARCH_CHART_COLORS.emerald}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="previousNum"
                      name="Comparison Baseline"
                      fill={MONARCH_CHART_COLORS.slate}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
