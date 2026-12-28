"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, History, Loader2, RotateCcw } from "lucide-react";
import { Money } from "@/components/finance/money";
import { VariantMovementsDrawer } from "@/components/inventory/variant-movements-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SelectControl } from "@/components/ui/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type {
  CategoryRollupItem,
  InventorySortField,
  StockAlertType,
  VariantIntelligenceItem,
} from "@/lib/finance/inventory";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import {
  buildInventoryHref,
  hasActiveInventoryFilters,
  INVENTORY_ALERT_OPTIONS,
  INVENTORY_SORT_OPTIONS,
  type ParsedInventoryFilterState,
} from "@/lib/inventory/inventory-params";

export interface VariantExplorerSectionProps {
  variants: VariantIntelligenceItem[];
  totalCatalogVariants: number;
  categories: CategoryRollupItem[];
  collections: string[];
  seasons: string[];
  sizes: string[];
  colors: string[];
  filters: ParsedInventoryFilterState;
  notices: string[];
  period: ResolvedReportingPeriod;
  parsedParams: ParsedOverviewParams;
  velocityDisclosure: string;
}

const ALERT_BADGES: Record<
  StockAlertType,
  { label: string; variant: "negative" | "warning" | "bronze" | "info" }
> = {
  OUT_OF_STOCK: { label: "Out of Stock", variant: "negative" },
  LOW_STOCK: { label: "Low Stock", variant: "warning" },
  SLOW_MOVING: { label: "Slow Moving", variant: "bronze" },
  HIGH_RETURN_RISK: { label: "High Return", variant: "info" },
};

const PAGE_SIZE = 20;

export function VariantExplorerSection({
  variants,
  totalCatalogVariants,
  categories,
  collections,
  seasons,
  sizes,
  colors,
  filters,
  notices,
  period,
  parsedParams,
  velocityDisclosure,
}: VariantExplorerSectionProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [selectedVariant, setSelectedVariant] =
    React.useState<VariantIntelligenceItem | null>(null);
  const filterSignature = `${variants.length}|${filters.categorySlug ?? ""}|${filters.collectionName ?? ""}|${filters.seasonTag ?? ""}|${filters.size ?? ""}|${filters.color ?? ""}|${filters.alertStatus}|${filters.sortBy}|${filters.sortDir}`;
  const [pageState, setPageState] = React.useState({
    signature: filterSignature,
    page: 1,
  });
  const localPage = pageState.signature === filterSignature ? pageState.page : 1;

  const navigateFilters = (nextPartial: Partial<ParsedInventoryFilterState>) => {
    const nextFilters: ParsedInventoryFilterState = {
      ...filters,
      ...nextPartial,
    };
    const href = buildInventoryHref({
      preset: parsedParams.preset,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
      filters: nextFilters,
    });
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const resetFilters = () => {
    navigateFilters({
      categorySlug: undefined,
      collectionName: undefined,
      seasonTag: undefined,
      size: undefined,
      color: undefined,
      alertStatus: "all",
      sortBy: "net_sales",
      sortDir: "desc",
    });
  };

  const filtersActive = hasActiveInventoryFilters(filters);
  const totalPages = Math.max(1, Math.ceil(variants.length / PAGE_SIZE));
  const safePage = Math.min(localPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pagedVariants = variants.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <>
      <Card aria-labelledby="variant-explorer-heading" id="variant-explorer">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle as="h2" id="variant-explorer-heading">
                SKU &amp; Variant Replenishment Explorer
              </CardTitle>
              <Badge variant="outline" className="font-numeric">
                {variants.length} / {totalCatalogVariants} SKUs
              </Badge>
            </div>
            <CardDescription className="max-w-[58ch]">
              Filter individual menswear sizes and colorways by stock alert, 30d/90d velocity,
              days of cover, and inspect each SKU&apos;s immutable MWAC movement ledger.
            </CardDescription>
          </div>

          {isPending ? (
            <div
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"
            >
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Updating SKUs...
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4 p-0">
          <div className="space-y-3 border-y border-border/80 bg-surface-subtle/60 px-6 py-4 print:hidden">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
              <div className="flex flex-col gap-1">
                <label htmlFor="inv-category" className="text-xs font-medium text-ink-secondary">
                  Category
                </label>
                <SelectControl
                  id="inv-category"
                  value={filters.categorySlug ?? "all"}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      categorySlug: e.target.value === "all" ? undefined : e.target.value,
                    })
                  }
                >
                  <option value="all">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat.categorySlug} value={cat.categorySlug}>
                      {cat.categoryName}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-alert" className="text-xs font-medium text-ink-secondary">
                  Alert State
                </label>
                <SelectControl
                  id="inv-alert"
                  value={filters.alertStatus}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      alertStatus: e.target.value as StockAlertType | "all",
                    })
                  }
                >
                  {INVENTORY_ALERT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-collection" className="text-xs font-medium text-ink-secondary">
                  Collection
                </label>
                <SelectControl
                  id="inv-collection"
                  value={filters.collectionName ?? "all"}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      collectionName: e.target.value === "all" ? undefined : e.target.value,
                    })
                  }
                >
                  <option value="all">All collections</option>
                  {collections.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-season" className="text-xs font-medium text-ink-secondary">
                  Season
                </label>
                <SelectControl
                  id="inv-season"
                  value={filters.seasonTag ?? "all"}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      seasonTag: e.target.value === "all" ? undefined : e.target.value,
                    })
                  }
                >
                  <option value="all">All seasons</option>
                  {seasons.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-size" className="text-xs font-medium text-ink-secondary">
                  Size
                </label>
                <SelectControl
                  id="inv-size"
                  value={filters.size ?? "all"}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      size: e.target.value === "all" ? undefined : e.target.value,
                    })
                  }
                >
                  <option value="all">All sizes</option>
                  {sizes.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-color" className="text-xs font-medium text-ink-secondary">
                  Color
                </label>
                <SelectControl
                  id="inv-color"
                  value={filters.color ?? "all"}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({
                      color: e.target.value === "all" ? undefined : e.target.value,
                    })
                  }
                >
                  <option value="all">All colors</option>
                  {colors.map((cl) => (
                    <option key={cl} value={cl}>
                      {cl}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-sort" className="text-xs font-medium text-ink-secondary">
                  Sort By
                </label>
                <SelectControl
                  id="inv-sort"
                  value={filters.sortBy}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateFilters({ sortBy: e.target.value as InventorySortField })
                  }
                >
                  {INVENTORY_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectControl>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="inv-dir" className="text-xs font-medium text-ink-secondary">
                  Order
                </label>
                <div className="flex items-center gap-1.5">
                  <SelectControl
                    id="inv-dir"
                    value={filters.sortDir}
                    disabled={isPending}
                    onChange={(e) =>
                      navigateFilters({ sortDir: e.target.value as "asc" | "desc" })
                    }
                    className="flex-1"
                  >
                    <option value="desc">High → Low</option>
                    <option value="asc">Low → High</option>
                  </SelectControl>
                  {filtersActive ? (
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      title="Reset SKU filters"
                      aria-label="Reset SKU filters"
                      onClick={resetFilters}
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {notices.length > 0 ? (
              <div
                role="status"
                className="rounded-md border border-info-border bg-info-bg/70 px-3 py-2 text-xs text-info"
              >
                {notices.join(" ")}
              </div>
            ) : null}
          </div>

          {pagedVariants.length === 0 ? (
            <div className="mx-6 my-4 flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border bg-surface-subtle/50 px-4 py-10 text-center">
              <p className="text-sm font-medium text-ink">
                No product variants match the active filter combination.
              </p>
              {filtersActive ? (
                <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
                  Clear SKU Filters
                </Button>
              ) : null}
            </div>
          ) : (
            <Table bordered={false}>
              <TableHeader>
                <TableRow>
                  <TableHead stickyColumn>SKU &amp; Variant</TableHead>
                  <TableHead numeric>Sold</TableHead>
                  <TableHead numeric>Revenue</TableHead>
                  <TableHead numeric>COGS</TableHead>
                  <TableHead numeric>Gross Profit</TableHead>
                  <TableHead numeric>On Hand</TableHead>
                  <TableHead numeric>Hist. Unit Cost</TableHead>
                  <TableHead numeric>Asset Value</TableHead>
                  <TableHead numeric>Velocity / Cover</TableHead>
                  <TableHead numeric>Return %</TableHead>
                  <TableHead>Stock Alerts</TableHead>
                  <TableHead numeric>Movements</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedVariants.map((v) => (
                  <TableRow key={v.variantId}>
                    <TableCell stickyColumn className="max-w-[205px] sm:max-w-none">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-xs font-semibold text-ink">
                          {v.sku}
                        </span>
                        <span className="text-xs font-medium text-ink-secondary">
                          {v.productName}
                        </span>
                        <span className="text-xs text-ink-muted">
                          {v.size} · {v.color} · {v.categoryName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell numeric>{v.unitsSold.toLocaleString("en-NG")}</TableCell>
                    <TableCell numeric>
                      <Money value={v.netMerchandiseSales} emphasizeNegative />
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      <Money value={v.cogs} />
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end">
                        <Money value={v.merchandiseGrossProfit} emphasizeNegative />
                        <span className="font-numeric text-xs text-ink-muted">
                          {v.merchandiseGrossMarginPct}% GM
                        </span>
                      </div>
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end">
                        <span className="font-numeric font-semibold text-ink">
                          {v.onHandQty.toLocaleString("en-NG")}
                        </span>
                        <span className="font-numeric text-xs text-ink-muted">
                          ROP: {v.reorderPoint}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      <Money value={v.movingWeightedAvgCost} />
                    </TableCell>
                    <TableCell numeric>
                      <Money value={v.inventoryValuation} className="font-medium" />
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end font-numeric">
                        <span className="text-ink">
                          {v.trailingDailyVelocity30d}/d ·{" "}
                          {v.daysOfInventoryCover ? `${v.daysOfInventoryCover}d` : "—"}
                        </span>
                        <span className="text-xs text-ink-muted">
                          90d: {v.trailingDailyVelocity90d}/d
                        </span>
                      </div>
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end font-numeric">
                        <span>{v.cohortReturnRatePct}%</span>
                        <span className="text-xs text-ink-muted">
                          Phys: {v.physicalUnitsReturned}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex max-w-[180px] flex-wrap gap-1">
                        {v.alerts.length === 0 ? (
                          <Badge variant="positive">Healthy</Badge>
                        ) : (
                          v.alerts.map((al) => (
                            <Badge key={al} variant={ALERT_BADGES[al].variant}>
                              {ALERT_BADGES[al].label}
                            </Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell numeric className="print:hidden">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedVariant(v)}
                      >
                        <History className="size-3.5" aria-hidden="true" />
                        Ledger
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
          <p className="max-w-[58ch]">{velocityDisclosure}</p>

          {variants.length > 0 ? (
            <div className="flex items-center gap-2 print:hidden">
              <span className="font-numeric text-ink-secondary">
                {startIdx + 1}–{startIdx + pagedVariants.length} of {variants.length} · Page{" "}
                {safePage}/{totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage <= 1}
                onClick={() =>
                  setPageState({
                    signature: filterSignature,
                    page: Math.max(1, safePage - 1),
                  })
                }
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setPageState({
                    signature: filterSignature,
                    page: Math.min(totalPages, safePage + 1),
                  })
                }
              >
                Next
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </CardFooter>
      </Card>

      <VariantMovementsDrawer
        key={selectedVariant?.variantId ?? "closed"}
        variant={selectedVariant}
        onClose={() => setSelectedVariant(null)}
      />
    </>
  );
}
