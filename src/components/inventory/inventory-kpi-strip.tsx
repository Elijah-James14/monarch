import {
  AlertTriangle,
  Boxes,
  Clock,
  Layers,
  PackageCheck,
  PackageX,
  TrendingDown,
} from "lucide-react";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { ProductInventoryReport } from "@/lib/finance/inventory";
import type { ProductOverviewCounts } from "@/lib/inventory/get-inventory-data";
import { cn } from "@/lib/utils";

export interface InventoryKpiStripProps {
  report: ProductInventoryReport;
  productCounts?: ProductOverviewCounts;
}

export function InventoryKpiStrip({ report, productCounts }: InventoryKpiStripProps) {
  const { totals, period } = report;
  const activeStockedSkus =
    productCounts?.activeStockedSkus ??
    Math.max(0, totals.totalVariants - totals.alertCounts.OUT_OF_STOCK);
  const totalProducts = productCounts?.totalProducts ?? null;

  return (
    <section aria-labelledby="inventory-kpi-heading" className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="space-y-1">
          <h2
            id="inventory-kpi-heading"
            className="text-base font-semibold tracking-tight text-ink"
          >
            Inventory Position &amp; Period Merchandising Overview
          </h2>
          <p className="max-w-[66ch] text-xs text-ink-muted">
            Point-in-time balance sheet metrics reflect closing stock and MWAC asset valuation as of{" "}
            <span className="font-numeric font-medium text-ink-secondary">
              {period.endDate}
            </span>
            ; period flow metrics aggregate activity across{" "}
            <span className="font-numeric font-medium text-ink-secondary">
              {period.startDate} to {period.endDate}
            </span>
            .
          </p>
        </div>
      </div>

      {/* Row 1: 6 Core Point-in-Time Stock Snapshot KPIs */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink-secondary">
          <Badge variant="emerald" className="font-numeric">
            Point-in-Time Snapshot · As of {period.endDate}
          </Badge>
          <span className="text-ink-muted">Capitalized MWAC Ledger Balances</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Card className="border-brand-border bg-brand-subtle/20">
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Total Inventory Valuation</h3>
                  <p className="text-xs text-ink-muted">
                    Capitalized MWAC asset balance (net of recoverable VAT)
                  </p>
                </div>
                <Boxes className="size-4 shrink-0 text-brand" aria-hidden="true" />
              </div>
              <div className="text-2xl font-semibold tracking-tight text-ink">
                <Money value={totals.totalInventoryValuation} />
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                Slow-moving capital tied up:{" "}
                <Money
                  value={totals.deadstockCapitalValue}
                  className="font-medium text-warning"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Total Units On Hand</h3>
                  <p className="text-xs text-ink-muted">
                    Physical sellable units held in closing inventory
                  </p>
                </div>
                <Layers className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
              </div>
              <div className="font-numeric text-2xl font-semibold tracking-tight text-ink">
                {totals.totalOnHandQty.toLocaleString("en-NG")} units
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                Zero-stock variants verified at ₦0.00 ledger asset balance
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Active SKUs</h3>
                  <p className="text-xs text-ink-muted">
                    In-stock variants vs. active catalog size &amp; color SKUs
                  </p>
                </div>
                <PackageCheck className="size-4 shrink-0 text-positive" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-numeric text-2xl font-semibold text-ink">
                  {activeStockedSkus}
                </span>
                <span className="font-numeric text-sm text-ink-secondary">
                  in stock / {totals.totalVariants} catalog SKUs
                </span>
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                {totalProducts !== null
                  ? `${productCounts?.activeStockedProducts ?? 0} of ${totalProducts} parent products stocked`
                  : "Across 7 menswear categories"}
              </div>
            </CardContent>
          </Card>

          <Card
            className={cn(
              totals.alertCounts.OUT_OF_STOCK > 0 && "border-negative-border bg-negative-bg/15"
            )}
          >
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Out-of-Stock Products</h3>
                  <p className="text-xs text-ink-muted">
                    Variants with 0 sellable units at closing date
                  </p>
                </div>
                <PackageX className="size-4 shrink-0 text-negative" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    "font-numeric text-2xl font-semibold",
                    totals.alertCounts.OUT_OF_STOCK > 0 ? "text-negative" : "text-ink"
                  )}
                >
                  {totals.alertCounts.OUT_OF_STOCK} SKUs
                </span>
                {productCounts ? (
                  <span className="font-numeric text-xs text-ink-secondary">
                    ({productCounts.outOfStockProducts} affected products)
                  </span>
                ) : null}
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                Prioritized by trailing 30d / 90d unit velocity
              </div>
            </CardContent>
          </Card>

          <Card
            className={cn(
              totals.alertCounts.LOW_STOCK > 0 && "border-warning-border bg-warning-bg/15"
            )}
          >
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Low-Stock Products</h3>
                  <p className="text-xs text-ink-muted">
                    Active SKUs at or below variant reorder point
                  </p>
                </div>
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-numeric text-2xl font-semibold text-warning">
                  {totals.alertCounts.LOW_STOCK} SKUs
                </span>
                {productCounts ? (
                  <span className="font-numeric text-xs text-ink-secondary">
                    ({productCounts.lowStockProducts} affected products)
                  </span>
                ) : null}
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                Active replenishment candidates at or below configured reorder point
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Slow-Moving Products</h3>
                  <p className="text-xs text-ink-muted">
                    Stocked SKUs (&gt;180d cover or zero 60d sales)
                  </p>
                </div>
                <Clock className="size-4 shrink-0 text-bronze" aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-numeric text-2xl font-semibold text-ink">
                  {totals.alertCounts.SLOW_MOVING} SKUs
                </span>
                {productCounts ? (
                  <span className="font-numeric text-xs text-ink-secondary">
                    ({productCounts.slowMovingProducts} products ·{" "}
                    {totals.alertCounts.HIGH_RETURN_RISK} return alerts)
                  </span>
                ) : null}
              </div>
              <div className="border-t border-border/80 pt-2 text-xs text-ink-muted">
                Damaged non-restocked COGS memo:{" "}
                <Money value={totals.totalDamagedCostMemo} className="text-ink-secondary" />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Row 2: Selected Period Merchandising Flow */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink-secondary">
          <Badge variant="outline" className="font-numeric">
            Period Activity · {period.startDate} to {period.endDate}
          </Badge>
          <span className="text-ink-muted">
            Order-date unit sales &amp; historical COGS vs. refund-date return adjustments
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="space-y-1 py-3.5">
              <div className="text-xs text-ink-muted">Period Units Sold</div>
              <div className="font-numeric text-lg font-semibold text-ink">
                {totals.totalUnitsSold.toLocaleString("en-NG")} units
              </div>
              <p className="text-xs text-ink-muted">Invoiced order items in window</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1 py-3.5">
              <div className="text-xs text-ink-muted">Period Net Merchandise Sales</div>
              <div className="font-numeric text-lg font-semibold text-ink">
                <Money value={totals.netMerchandiseSales} />
              </div>
              <p className="text-xs text-ink-muted">Ex-VAT · net of refund-date returns</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1 py-3.5">
              <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                <span>Period COGS (Snapshot)</span>
                <TrendingDown className="size-3.5 text-ink-muted" aria-hidden="true" />
              </div>
              <div className="font-numeric text-lg font-semibold text-ink">
                <Money value={totals.cogs} />
              </div>
              <p className="text-xs text-ink-muted">Net of restocked return cost reversals</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1 py-3.5">
              <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                <span>Merchandise Gross Profit</span>
                <Badge variant="positive" className="font-numeric">
                  {totals.merchandiseGrossMarginPct}% GM
                </Badge>
              </div>
              <div className="font-numeric text-lg font-semibold text-positive">
                <Money value={totals.merchandiseGrossProfit} emphasizeNegative />
              </div>
              <p className="text-xs text-ink-muted">Before delivery income and OpEx</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}
