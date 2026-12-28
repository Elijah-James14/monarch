import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Clock, PackageX } from "lucide-react";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type { ProductInventoryReport } from "@/lib/finance/inventory";
import { d } from "@/lib/finance/precision";
import {
  buildInventoryHref,
  type ParsedInventoryFilterState,
} from "@/lib/inventory/inventory-params";

export interface StockAlertsSectionProps {
  report: ProductInventoryReport;
  filters: ParsedInventoryFilterState;
  parsedParams: ParsedOverviewParams;
}

export function StockAlertsSection({
  report,
  filters,
  parsedParams,
}: StockAlertsSectionProps) {
  const topOutOfStock = report.outOfStockPrioritized.slice(0, 4);
  const topLowStock = report.variants
    .filter((v) => v.alerts.includes("LOW_STOCK"))
    .sort((a, b) => a.onHandQty - b.onHandQty || b.trailing30dUnitsSold - a.trailing30dUnitsSold)
    .slice(0, 4);
  const topSlowMoving = report.variants
    .filter((v) => v.alerts.includes("SLOW_MOVING"))
    .sort((a, b) => d(b.inventoryValuation).cmp(d(a.inventoryValuation)))
    .slice(0, 4);

  if (
    topOutOfStock.length === 0 &&
    topLowStock.length === 0 &&
    topSlowMoving.length === 0
  ) {
    return null;
  }

  const makeAlertHref = (alert: ParsedInventoryFilterState["alertStatus"]) =>
    `${buildInventoryHref({
      preset: parsedParams.preset,
      startDate: parsedParams.preset === "custom" ? report.period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? report.period.endDate : undefined,
      filters: {
        ...filters,
        alertStatus: alert,
      },
    })}#variant-explorer`;

  return (
    <section
      aria-labelledby="stock-intelligence-triage-heading"
      className="grid grid-cols-1 gap-4 xl:grid-cols-3"
    >
      <h2 id="stock-intelligence-triage-heading" className="sr-only">
        Stock Alerts and Replenishment Priorities
      </h2>

      {/* Out of Stock Priority Queue */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle as="h3" className="flex items-center gap-2 text-sm">
              <PackageX className="size-4 text-negative" aria-hidden="true" />
              Velocity-Prioritized Stockouts
            </CardTitle>
            <Badge variant="negative" className="font-numeric">
              {report.totals.alertCounts.OUT_OF_STOCK}
            </Badge>
          </div>
          <CardDescription className="max-w-[42ch]">
            Zero-stock SKUs ranked by trailing 30d/90d demand for urgent replenishment.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-0">
          {topOutOfStock.length === 0 ? (
            <p className="text-xs text-ink-muted">No out-of-stock SKUs at period close.</p>
          ) : (
            <ul className="divide-y divide-border/75 rounded-md border border-border/80 bg-surface-subtle/40 px-3">
              {topOutOfStock.map((v) => (
                <li key={v.variantId} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{v.productName}</p>
                    <p className="truncate font-mono text-ink-muted">
                      {v.sku} · {v.size}/{v.color}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-numeric">
                    <span className="font-semibold text-negative">
                      {v.trailingDailyVelocity30d}/d
                    </span>
                    <span className="block text-ink-muted">90d: {v.trailing90dUnitsSold}u</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button asChild variant="ghost" size="sm" className="w-full justify-between px-2">
            <Link href={makeAlertHref("OUT_OF_STOCK")}>
              <span>Filter all out-of-stock SKUs</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* Low Stock Reorder Queue */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle as="h3" className="flex items-center gap-2 text-sm">
              <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
              Reorder Threshold Watchlist
            </CardTitle>
            <Badge variant="warning" className="font-numeric">
              {report.totals.alertCounts.LOW_STOCK}
            </Badge>
          </div>
          <CardDescription className="max-w-[42ch]">
            Stocked variants at or below reorder points requiring purchase receipts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-0">
          {topLowStock.length === 0 ? (
            <p className="text-xs text-ink-muted">No SKUs at or below reorder point.</p>
          ) : (
            <ul className="divide-y divide-border/75 rounded-md border border-border/80 bg-surface-subtle/40 px-3">
              {topLowStock.map((v) => (
                <li key={v.variantId} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{v.productName}</p>
                    <p className="truncate font-mono text-ink-muted">
                      {v.sku} · ROP {v.reorderPoint}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-numeric">
                    <span className="font-semibold text-warning">{v.onHandQty} left</span>
                    <span className="block text-ink-muted">
                      {v.daysOfInventoryCover ? `${v.daysOfInventoryCover}d cover` : "Low vel."}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button asChild variant="ghost" size="sm" className="w-full justify-between px-2">
            <Link href={makeAlertHref("LOW_STOCK")}>
              <span>Filter all low-stock SKUs</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* Slow-Moving Capital Queue */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle as="h3" className="flex items-center gap-2 text-sm">
              <Clock className="size-4 text-bronze" aria-hidden="true" />
              Slow-Moving Capital
            </CardTitle>
            <Badge variant="bronze" className="font-numeric">
              {report.totals.alertCounts.SLOW_MOVING}
            </Badge>
          </div>
          <CardDescription className="max-w-[42ch]">
            Highest MWAC capital trapped above 180d cover or zero 60d velocity.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-0">
          {topSlowMoving.length === 0 ? (
            <p className="text-xs text-ink-muted">No slow-moving deadstock alerts active.</p>
          ) : (
            <ul className="divide-y divide-border/75 rounded-md border border-border/80 bg-surface-subtle/40 px-3">
              {topSlowMoving.map((v) => (
                <li key={v.variantId} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{v.productName}</p>
                    <p className="truncate font-mono text-ink-muted">
                      {v.sku} · {v.onHandQty} units
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-numeric">
                    <Money value={v.inventoryValuation} className="font-semibold text-ink" />
                    <span className="block text-ink-muted">
                      {v.daysOfInventoryCover ? `${v.daysOfInventoryCover}d` : "0 sales/60d"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button asChild variant="ghost" size="sm" className="w-full justify-between px-2">
            <Link href={makeAlertHref("SLOW_MOVING")}>
              <span>Filter slow-moving inventory</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
