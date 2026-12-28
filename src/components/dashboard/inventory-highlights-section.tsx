import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Layers, PackageCheck, PackageX } from "lucide-react";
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
import type { DashboardOverviewReadyData } from "@/lib/dashboard/get-dashboard-overview-data";

export interface InventoryHighlightsSectionProps {
  inventory: DashboardOverviewReadyData["inventoryHighlights"];
  periodEndDate: string;
}

export function InventoryHighlightsSection({
  inventory,
  periodEndDate,
}: InventoryHighlightsSectionProps) {
  const {
    totals,
    categories,
    topPerformingVariants,
    outOfStockTop,
    lowStockTop,
    slowMovingTop,
    velocityAssumptionsDisclosure,
  } = inventory;

  return (
    <section aria-labelledby="inventory-highlights-heading" className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle as="h2" id="inventory-highlights-heading">
              Product &amp; Inventory Highlights
            </CardTitle>
            <CardDescription className="max-w-[56ch]">
              Seven-category merchandising margins alongside Moving Weighted Average Cost valuation and deterministic stock alerts.
            </CardDescription>
          </div>
          <CardAction>
            <Button asChild variant="outline" size="sm">
              <Link href="/inventory">
                Inspect Inventory Ledger
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardAction>
        </CardHeader>

        {/* Summary Strip — 1px hairline grid avoids divide-y stray borders */}
        <div className="grid grid-cols-2 gap-px border-b border-border/80 bg-border/80 sm:grid-cols-3 lg:grid-cols-5">
          <div className="bg-surface-subtle px-5 py-3.5">
            <div className="text-xs font-medium text-ink-muted">
              Stock Valuation (As of {periodEndDate})
            </div>
            <div className="mt-1 text-base font-semibold text-ink">
              <Money value={totals.totalInventoryValuation} />
            </div>
            <div className="font-numeric text-xs text-ink-muted">
              {totals.totalOnHandQty.toLocaleString("en-NG")} units on hand
            </div>
          </div>

          <div className="bg-surface-subtle px-5 py-3.5">
            <div className="text-xs font-medium text-ink-muted">Out of Stock SKUs</div>
            <div className="mt-1 font-numeric text-base font-semibold text-negative">
              {totals.alertCounts.OUT_OF_STOCK}
            </div>
            <div className="text-xs text-ink-muted">0 units remaining</div>
          </div>

          <div className="bg-surface-subtle px-5 py-3.5">
            <div className="text-xs font-medium text-ink-muted">Low Stock / Reorder</div>
            <div className="mt-1 font-numeric text-base font-semibold text-warning">
              {totals.alertCounts.LOW_STOCK}
            </div>
            <div className="text-xs text-ink-muted">At or below reorder point</div>
          </div>

          <div className="bg-surface-subtle px-5 py-3.5">
            <div className="text-xs font-medium text-ink-muted">Slow-Moving Capital</div>
            <div className="mt-1 text-base font-semibold text-ink">
              <Money value={totals.deadstockCapitalValue} />
            </div>
            <div className="font-numeric text-xs text-ink-muted">
              {totals.alertCounts.SLOW_MOVING} slow-moving SKUs
            </div>
          </div>

          <div className="col-span-2 bg-surface-subtle px-5 py-3.5 sm:col-span-1">
            <div className="text-xs font-medium text-ink-muted">Damaged COGS Memo</div>
            <div className="mt-1 text-base font-semibold text-ink">
              <Money value={totals.totalDamagedCostMemo} />
            </div>
            <div className="text-xs text-ink-muted">Non-additive return cost memo</div>
          </div>
        </div>

        {/* Category Performance Rollup Table */}
        <CardContent className="p-0">
          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn className="max-w-[185px] sm:max-w-none">
                  Menswear Category
                </TableHead>
                <TableHead numeric>Units Sold</TableHead>
                <TableHead numeric>Net Merch. Sales</TableHead>
                <TableHead numeric>Merch. Gross Profit</TableHead>
                <TableHead numeric>Gross Margin</TableHead>
                <TableHead numeric>On-Hand</TableHead>
                <TableHead numeric>Stock Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.length > 0 ? (
                categories.map((cat) => (
                  <TableRow key={cat.categorySlug}>
                    <TableCell
                      stickyColumn
                      className="max-w-[185px] font-medium text-ink sm:max-w-none"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{cat.categoryName}</span>
                        {cat.outOfStockCount > 0 ? (
                          <Badge variant="negative">{cat.outOfStockCount} OOS</Badge>
                        ) : null}
                        {cat.lowStockCount > 0 ? (
                          <Badge variant="warning">{cat.lowStockCount} Low</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell numeric>{cat.unitsSold.toLocaleString("en-NG")}</TableCell>
                    <TableCell numeric>
                      <Money value={cat.netMerchandiseSales} accountingParens />
                    </TableCell>
                    <TableCell numeric>
                      <Money value={cat.merchandiseGrossProfit} accountingParens />
                    </TableCell>
                    <TableCell numeric>{cat.merchandiseGrossMarginPct}%</TableCell>
                    <TableCell numeric>{cat.onHandQty.toLocaleString("en-NG")}</TableCell>
                    <TableCell numeric>
                      <Money value={cat.inventoryValuation} />
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-sm text-ink-muted">
                    No category sales or inventory balances found in the selected period.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>

        <CardFooter>
          <p className="max-w-[54ch] leading-relaxed">{velocityAssumptionsDisclosure}</p>
        </CardFooter>
      </Card>

      {/* Top SKUs & Stock Alert Highlights */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Top Performing SKUs */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <PackageCheck className="size-4 text-positive" aria-hidden="true" />
              <CardTitle as="h3">Top-Performing Variants (Top 5 by Net Sales)</CardTitle>
            </div>
            <CardDescription className="max-w-[56ch]">
              Highest revenue variants in the selected window after discounts and refund-date returns.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {topPerformingVariants.length > 0 ? (
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU Variant</TableHead>
                    <TableHead numeric>Units</TableHead>
                    <TableHead numeric>Net Sales</TableHead>
                    <TableHead numeric>Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topPerformingVariants.map((variant) => (
                    <TableRow key={variant.variantId}>
                      <TableCell>
                        <div className="font-medium text-ink">
                          {variant.productName}
                        </div>
                        <div className="font-mono text-xs text-ink-muted">
                          {variant.sku} · {variant.size} / {variant.color}
                        </div>
                      </TableCell>
                      <TableCell numeric>
                        {variant.unitsSold.toLocaleString("en-NG")}
                      </TableCell>
                      <TableCell numeric>
                        <Money value={variant.netMerchandiseSales} accountingParens />
                      </TableCell>
                      <TableCell numeric>{variant.merchandiseGrossMarginPct}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="px-5 py-6 text-sm text-ink-muted">
                No variant sales recorded in this reporting window.
              </div>
            )}
          </CardContent>
        </Card>

        {/* Prioritized Inventory Risk Watchlist — flush hairline dividers (no nested borders) */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Layers className="size-4 text-bronze" aria-hidden="true" />
              <CardTitle as="h3">Inventory Alert Watchlist (As of {periodEndDate})</CardTitle>
            </div>
            <CardDescription className="max-w-[56ch]">
              Prioritized out-of-stock variants (by 30d/90d velocity), low-stock reorders, and slow-moving capital traps.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Out of Stock */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <span className="inline-flex items-center gap-1.5 text-negative">
                  <PackageX className="size-3.5" aria-hidden="true" />
                  Out of Stock ({totals.alertCounts.OUT_OF_STOCK})
                </span>
                <span>30d / 90d Velocity</span>
              </div>
              {outOfStockTop.length > 0 ? (
                <ul className="divide-y divide-border/75 border-y border-border/80">
                  {outOfStockTop.map((v) => (
                    <li
                      key={v.variantId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-ink">
                          {v.productName} ({v.size}/{v.color})
                        </span>
                        <span className="ml-2 font-mono text-ink-muted">{v.sku}</span>
                      </div>
                      <span className="font-numeric font-medium text-negative">
                        {v.trailing30dUnitsSold} units (30d) · {v.trailing90dUnitsSold} units (90d)
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-ink-muted">No out-of-stock variants at period end.</p>
              )}
            </div>

            {/* Low Stock */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <span className="inline-flex items-center gap-1.5 text-warning">
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                  Low Stock Reorder ({totals.alertCounts.LOW_STOCK})
                </span>
                <span>On-Hand vs Reorder</span>
              </div>
              {lowStockTop.length > 0 ? (
                <ul className="divide-y divide-border/75 border-y border-border/80">
                  {lowStockTop.map((v) => (
                    <li
                      key={v.variantId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-ink">
                          {v.productName} ({v.size}/{v.color})
                        </span>
                        <span className="ml-2 font-mono text-ink-muted">{v.sku}</span>
                      </div>
                      <span className="font-numeric font-medium text-warning">
                        {v.onHandQty} / {v.reorderPoint} units
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-ink-muted">All in-stock SKUs sit above reorder points.</p>
              )}
            </div>

            {/* Slow-Moving / Deadstock */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <span>
                  Slow-Moving Capital Traps (
                  {totals.alertCounts.SLOW_MOVING > 3
                    ? `Top 3 of ${totals.alertCounts.SLOW_MOVING}`
                    : totals.alertCounts.SLOW_MOVING}
                  )
                </span>
                <span>Capital Tied Up</span>
              </div>
              {slowMovingTop.length > 0 ? (
                <ul className="divide-y divide-border/75 border-y border-border/80">
                  {slowMovingTop.slice(0, 3).map((v) => (
                    <li
                      key={v.variantId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-ink">
                          {v.productName} ({v.size}/{v.color})
                        </span>
                        <span className="ml-2 font-mono text-ink-muted">{v.sku}</span>
                      </div>
                      <span className="font-numeric font-medium text-ink">
                        <Money value={v.inventoryValuation} />
                        {v.daysOfInventoryCover
                          ? ` · ${v.daysOfInventoryCover}d cover`
                          : " · 0 units (60d)"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-ink-muted">No slow-moving capital traps detected.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
