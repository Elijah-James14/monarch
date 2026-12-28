"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Info } from "lucide-react";
import { MONARCH_CHART_COLORS, useChartMounted } from "@/components/charts/chart-theme";
import { CompositionDonutChart } from "@/components/charts/composition-donut-chart";
import { RankedHorizontalBarChart } from "@/components/charts/ranked-horizontal-bar-chart";
import { formatAccountingNGN, formatCompactNGN, Money } from "@/components/finance/money";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { CategoryRollupItem } from "@/lib/finance/inventory";
import { d } from "@/lib/finance/precision";
import type {
  AttributeBreakdownItem,
  CategoryDistributionItem,
  ProductPerformanceRollup,
  ValuationCheckpoint,
} from "@/lib/inventory/get-inventory-data";
import { cn } from "@/lib/utils";

export interface InventoryVisualizationsProps {
  categories: CategoryRollupItem[];
  categoryDistribution: CategoryDistributionItem[];
  productRollups?: ProductPerformanceRollup[];
  totalInventoryValuation: string;
  valuationHistory: ValuationCheckpoint[];
  sizeBreakdown: AttributeBreakdownItem[];
  colorBreakdown: AttributeBreakdownItem[];
}

interface ParsedCheckpoint extends ValuationCheckpoint {
  valuationNum: number;
}

function ValuationTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: ParsedCheckpoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[215px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-1.5 border-b border-border/80 pb-1 font-semibold text-ink">
        Snapshot {item.date}
      </div>
      <div className="flex items-center justify-between gap-4 text-ink-secondary">
        <span>MWAC Valuation</span>
        <span className="font-numeric font-semibold text-ink">
          {formatAccountingNGN(item.totalValuation)}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-ink-muted">
        <span>Units On Hand</span>
        <span className="font-numeric font-medium text-ink-secondary">
          {item.totalUnits.toLocaleString("en-NG")}
        </span>
      </div>
    </div>
  );
}

export function InventoryVisualizations({
  categories,
  categoryDistribution,
  productRollups = [],
  totalInventoryValuation,
  valuationHistory,
  sizeBreakdown,
  colorBreakdown,
}: InventoryVisualizationsProps) {
  const mounted = useChartMounted();
  const [barMetric, setBarMetric] = React.useState<
    "net_sales" | "margin" | "product_valuation"
  >("net_sales");
  const [showAllAttributes, setShowAllAttributes] = React.useState(false);

  const valuationData: ParsedCheckpoint[] = React.useMemo(
    () =>
      valuationHistory.map((pt) => ({
        ...pt,
        valuationNum: d(pt.totalValuation).toNumber(),
      })),
    [valuationHistory]
  );

  const sortedCategoriesBySales = React.useMemo(
    () =>
      [...categories].sort((a, b) =>
        d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales))
      ),
    [categories]
  );

  const topProductsByValuation = React.useMemo(
    () =>
      [...productRollups]
        .sort((a, b) => d(b.inventoryValuation).cmp(d(a.inventoryValuation)))
        .slice(0, 8),
    [productRollups]
  );

  const barChartData =
    barMetric === "product_valuation" && topProductsByValuation.length > 0
      ? topProductsByValuation.map((prod, idx) => ({
          key: prod.productId,
          label: prod.productName,
          value: prod.inventoryValuation,
          tone: (idx === 0 ? "emerald" : "blue") as "emerald" | "blue",
          secondaryMeta: `${prod.onHandQty.toLocaleString("en-NG")} units · ${prod.categoryName}`,
        }))
      : sortedCategoriesBySales.map((cat, idx) => ({
          key: cat.categorySlug,
          label: cat.categoryName,
          value:
            barMetric === "net_sales"
              ? cat.netMerchandiseSales
              : cat.merchandiseGrossMarginPct,
          tone: (idx === 0 ? "emerald" : "blue") as "emerald" | "blue",
          secondaryMeta: `${cat.unitsSold.toLocaleString("en-NG")} sold · Return rate ${cat.cohortReturnRatePct}%`,
        }));

  const displayedSizes = showAllAttributes ? sizeBreakdown : sizeBreakdown.slice(0, 6);
  const displayedColors = showAllAttributes ? colorBreakdown : colorBreakdown.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Row 1: Stock Valuation Donut + Category/Product Performance Bar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card aria-labelledby="stock-distribution-heading" className="xl:col-span-6">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle as="h2" id="stock-distribution-heading">
                Capital Distribution by Category
              </CardTitle>
              <Badge variant="outline">Closing Valuation</Badge>
            </div>
            <CardDescription className="max-w-[54ch]">
              Share of Moving Weighted Average Cost capital tied across the seven menswear
              categories at period close.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CompositionDonutChart
              data={categoryDistribution.map((cat) => ({
                key: cat.categorySlug,
                label: cat.categoryName,
                value: cat.inventoryValuation,
                sharePct: cat.shareOfValuationPct,
                secondaryLabel: `${cat.onHandQty.toLocaleString("en-NG")} units`,
              }))}
              centerLabel="Asset Value"
              centerValue={totalInventoryValuation}
              ariaLabel="Inventory valuation distribution by category"
            />
          </CardContent>
        </Card>

        <Card aria-labelledby="category-perf-heading" className="xl:col-span-6">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle as="h2" id="category-perf-heading">
                {barMetric === "product_valuation"
                  ? "Top Products by Asset Valuation"
                  : "Category Performance Comparison"}
              </CardTitle>
              <CardDescription className="max-w-[46ch]">
                {barMetric === "product_valuation"
                  ? "Highest closing MWAC capital concentration across individual products."
                  : "Compare period Net Merchandise Sales and Gross Margin % across categories."}
              </CardDescription>
            </div>
            <CardAction>
              <div
                role="group"
                aria-label="Category and product chart metric"
                className="inline-flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={barMetric === "net_sales"}
                  onClick={() => setBarMetric("net_sales")}
                  className={cn(
                    "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                    barMetric === "net_sales"
                      ? "border-brand bg-brand font-semibold text-brand-ink"
                      : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  )}
                >
                  Cat. Sales
                </button>
                <button
                  type="button"
                  aria-pressed={barMetric === "margin"}
                  onClick={() => setBarMetric("margin")}
                  className={cn(
                    "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                    barMetric === "margin"
                      ? "border-brand bg-brand font-semibold text-brand-ink"
                      : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  )}
                >
                  Margin %
                </button>
                {productRollups.length > 0 ? (
                  <button
                    type="button"
                    aria-pressed={barMetric === "product_valuation"}
                    onClick={() => setBarMetric("product_valuation")}
                    className={cn(
                      "min-h-11 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      barMetric === "product_valuation"
                        ? "border-brand bg-brand font-semibold text-brand-ink"
                        : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    )}
                  >
                    Top Products
                  </button>
                ) : null}
              </div>
            </CardAction>
          </CardHeader>
          <CardContent>
            <RankedHorizontalBarChart
              data={barChartData}
              valueFormat={barMetric === "margin" ? "percent" : "currency"}
              valueLabel={
                barMetric === "margin"
                  ? "Merchandise Gross Margin"
                  : barMetric === "product_valuation"
                    ? "Closing MWAC Valuation"
                    : "Net Merchandise Sales"
              }
              ariaLabel="Category and product valuation comparison chart"
              height={265}
            />
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Historical Point-in-Time Valuation Trajectory + Size & Color Breakdowns */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card aria-labelledby="valuation-trend-heading" className="xl:col-span-5">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle as="h2" id="valuation-trend-heading">
                Point-in-Time Valuation Trend
              </CardTitle>
              <Badge variant="bronze" className="font-numeric">
                {valuationHistory.length} MWAC snapshots
              </Badge>
            </div>
            <CardDescription className="max-w-[46ch]">
              Historical inventory asset balances sampled across the selected reporting horizon.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div
              className="h-[245px] w-full"
              role="img"
              aria-label="Historical inventory valuation trend"
            >
              {!mounted ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={245}>
                  <AreaChart
                    data={valuationData}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke={MONARCH_CHART_COLORS.grid}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v: number) => formatCompactNGN(String(v))}
                      tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                      width={66}
                    />
                    <Tooltip
                      content={<ValuationTooltip />}
                      cursor={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                    />
                    <Area
                      type="monotone"
                      dataKey="valuationNum"
                      stroke={MONARCH_CHART_COLORS.emerald}
                      strokeWidth={2.25}
                      fill={MONARCH_CHART_COLORS.emerald}
                      fillOpacity={0.14}
                      dot={{ r: 3.5, fill: MONARCH_CHART_COLORS.emerald }}
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
          <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
              <p className="max-w-[48ch] leading-relaxed">
                <strong>MWAC Accounting Methodology:</strong> Supplier receipts capitalize net of
                recoverable input VAT and update variant Moving Weighted Average Cost. COGS
                snapshots historical MWAC on sale, reverses strictly on restocked returns, and
                remains expensed on damaged non-restocked returns without a second write-off.
              </p>
            </div>
          </CardFooter>
        </Card>

        <Card aria-labelledby="size-color-heading" className="xl:col-span-7">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle as="h2" id="size-color-heading">
                Size &amp; Colorway Performance
              </CardTitle>
              <CardDescription className="max-w-[56ch]">
                Closing stock balance, unit velocity, period revenue, and realized gross profit
                across active sizes and colorways.
              </CardDescription>
            </div>
            {(sizeBreakdown.length > 6 || colorBreakdown.length > 6) && (
              <CardAction>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAllAttributes((prev) => !prev)}
                >
                  {showAllAttributes
                    ? "Show Top 6"
                    : `Show All (${Math.max(sizeBreakdown.length, colorBreakdown.length)})`}
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-6 p-0 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border/80">
            <div>
              <h3 className="border-b border-border/80 bg-surface-subtle/60 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Sizes ({sizeBreakdown.length})
              </h3>
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Size</TableHead>
                    <TableHead numeric>On Hand</TableHead>
                    <TableHead numeric>Sold</TableHead>
                    <TableHead numeric>Gross Profit</TableHead>
                    <TableHead numeric>Share</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedSizes.map((item) => (
                    <TableRow key={item.label}>
                      <TableCell className="font-medium text-ink">{item.label}</TableCell>
                      <TableCell numeric className="text-ink-secondary">
                        {item.onHandQty.toLocaleString("en-NG")}
                      </TableCell>
                      <TableCell numeric className="text-ink-secondary">
                        {item.unitsSold.toLocaleString("en-NG")}
                      </TableCell>
                      <TableCell numeric>
                        <Money value={item.merchandiseGrossProfit} compact emphasizeNegative />
                      </TableCell>
                      <TableCell numeric>{item.shareOfValuationPct}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div>
              <h3 className="border-b border-border/80 bg-surface-subtle/60 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Colorways ({colorBreakdown.length})
              </h3>
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Color</TableHead>
                    <TableHead numeric>On Hand</TableHead>
                    <TableHead numeric>Valuation</TableHead>
                    <TableHead numeric>Net Sales</TableHead>
                    <TableHead numeric>Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedColors.map((item) => (
                    <TableRow key={item.label}>
                      <TableCell className="font-medium text-ink">{item.label}</TableCell>
                      <TableCell numeric className="text-ink-secondary">
                        {item.onHandQty.toLocaleString("en-NG")}
                      </TableCell>
                      <TableCell numeric>
                        <Money value={item.inventoryValuation} compact />
                      </TableCell>
                      <TableCell numeric>
                        <Money value={item.netMerchandiseSales} compact />
                      </TableCell>
                      <TableCell numeric className="text-positive">
                        {item.merchandiseGrossMarginPct}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
