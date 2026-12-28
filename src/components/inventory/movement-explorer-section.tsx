"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  Search,
} from "lucide-react";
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
import { InputControl, SelectControl } from "@/components/ui/controls";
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
  InventoryMovementFeedPage,
  InventoryMovementSortKey,
  InventoryMovementTypeFilter,
} from "@/lib/db/queries/reporting";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import {
  buildInventoryHref,
  hasActiveMovementFilters,
  MOVEMENT_PAGE_SIZE_OPTIONS,
  MOVEMENT_SORT_OPTIONS,
  MOVEMENT_TYPE_OPTIONS,
  type ParsedInventoryFilterState,
} from "@/lib/inventory/inventory-params";

export interface MovementExplorerSectionProps {
  movementsPage: InventoryMovementFeedPage;
  movementsError: string | null;
  allVariantOptions: Array<{ variantId: string; sku: string; productName: string }>;
  filters: ParsedInventoryFilterState;
  period: ResolvedReportingPeriod;
  parsedParams: ParsedOverviewParams;
}

const MOVEMENT_BADGE_META: Record<
  string,
  { label: string; variant: "positive" | "info" | "warning" | "negative" | "secondary" }
> = {
  initial_stock: { label: "Opening Stock", variant: "secondary" },
  purchase_receipt: { label: "Purchase Receipt", variant: "positive" },
  sale_deduction: { label: "Sale Deduction", variant: "info" },
  return_restock: { label: "Restocked Return", variant: "positive" },
  warehouse_writeoff: { label: "Warehouse Write-Off", variant: "negative" },
  stock_adjustment: { label: "Stock Adjustment", variant: "warning" },
};

function formatUtcTimeShort(iso: string): string {
  if (!iso || iso.length < 16) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  // WAT is fixed UTC+1 cleanly rendered via Intl
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
}

export function MovementExplorerSection({
  movementsPage,
  movementsError,
  allVariantOptions,
  filters,
  period,
  parsedParams,
}: MovementExplorerSectionProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const navigateMovements = (
    nextPartial: Partial<ParsedInventoryFilterState>,
    options?: { resetPage?: boolean }
  ) => {
    const nextFilters: ParsedInventoryFilterState = {
      ...filters,
      ...nextPartial,
      movementPage: options?.resetPage
        ? 1
        : (nextPartial.movementPage ?? filters.movementPage),
    };
    const href = `${buildInventoryHref({
      preset: parsedParams.preset,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
      filters: nextFilters,
    })}#movement-explorer`;
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const raw = (searchInputRef.current?.value ?? "").trim();
    navigateMovements(
      { movementSearch: raw.length > 0 ? raw.slice(0, 64) : undefined },
      { resetPage: true }
    );
  };

  const handleResetMovementFilters = () => {
    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }
    navigateMovements(
      {
        movementType: "all",
        movementScope: "period",
        movementSearch: undefined,
        movementVariantId: undefined,
        movementSort: "date_desc",
        movementPageSize: 20,
      },
      { resetPage: true }
    );
  };

  const filtersActive = hasActiveMovementFilters(filters);
  const totalPages = Math.max(
    1,
    Math.ceil(movementsPage.totalCount / filters.movementPageSize)
  );
  const safePage = Math.min(filters.movementPage, totalPages);
  const startRow = movementsPage.totalCount === 0 ? 0 : movementsPage.offset + 1;
  const endRow = movementsPage.offset + movementsPage.rows.length;
  const canPrev = safePage > 1;
  const canNext = safePage < totalPages && movementsPage.totalCount > 0;

  return (
    <Card aria-labelledby="movement-explorer-heading" id="movement-explorer">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="movement-explorer-heading">
              Inventory Movement Explorer
            </CardTitle>
            <Badge variant="outline" className="font-numeric">
              {movementsPage.totalCount.toLocaleString("en-NG")} ledger movements
            </Badge>
            <Badge variant="secondary">Server Paginated</Badge>
          </div>
          <CardDescription className="max-w-[60ch]">
            Immutable Moving Weighted Average Cost ledger tracking capitalized receipts, sale
            deductions, restocked returns, and warehouse write-offs with document references.
          </CardDescription>
        </div>

        <CardAction className="flex flex-wrap items-center gap-2">
          {isPending ? (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"
            >
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Loading movements
            </span>
          ) : null}
          {filtersActive ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleResetMovementFilters}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset movement filters
            </Button>
          ) : null}
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-4 p-0">
        {/* Search & Filter Controls */}
        <div className="space-y-3 border-y border-border/80 bg-surface-subtle/60 px-6 py-4 print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-1 flex-wrap items-end gap-2"
            >
              <div className="flex min-w-[220px] flex-1 flex-col gap-1">
                <label htmlFor="mov-search" className="text-xs font-medium text-ink-secondary">
                  Search Product, SKU, Document Ref, or Notes
                </label>
                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-2.5 size-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                  <InputControl
                    ref={searchInputRef}
                    id="mov-search"
                    defaultValue={filters.movementSearch ?? ""}
                    placeholder="e.g. Oxford, MNR-SHT, ORD-, RCP-, RF-..."
                    className="pl-8"
                  />
                </div>
              </div>
              <Button type="submit" size="sm" variant="default" disabled={isPending}>
                Search
              </Button>
            </form>

            <div className="flex items-center gap-2">
              <label htmlFor="mov-size" className="text-xs font-medium text-ink-secondary">
                Rows
              </label>
              <SelectControl
                id="mov-size"
                value={String(filters.movementPageSize)}
                disabled={isPending}
                onChange={(e) =>
                  navigateMovements(
                    {
                      movementPageSize: Number(e.target.value) === 50 ? 50 : 20,
                    },
                    { resetPage: true }
                  )
                }
                className="w-auto font-numeric"
              >
                {MOVEMENT_PAGE_SIZE_OPTIONS.map((sz) => (
                  <option key={sz} value={String(sz)}>
                    {sz} / page
                  </option>
                ))}
              </SelectControl>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="mov-type" className="text-xs font-medium text-ink-secondary">
                Movement Type
              </label>
              <SelectControl
                id="mov-type"
                value={filters.movementType}
                disabled={isPending}
                onChange={(e) =>
                  navigateMovements(
                    { movementType: e.target.value as InventoryMovementTypeFilter },
                    { resetPage: true }
                  )
                }
              >
                {MOVEMENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectControl>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="mov-scope" className="text-xs font-medium text-ink-secondary">
                Date Scope
              </label>
              <SelectControl
                id="mov-scope"
                value={filters.movementScope}
                disabled={isPending}
                onChange={(e) =>
                  navigateMovements(
                    { movementScope: e.target.value === "all" ? "all" : "period" },
                    { resetPage: true }
                  )
                }
              >
                <option value="period">
                  Selected Period ({period.startDate} → {period.endDate})
                </option>
                <option value="all">Full 24-Month Ledger History</option>
              </SelectControl>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="mov-variant" className="text-xs font-medium text-ink-secondary">
                SKU Variant
              </label>
              <SelectControl
                id="mov-variant"
                value={filters.movementVariantId ?? "all"}
                disabled={isPending}
                onChange={(e) =>
                  navigateMovements(
                    {
                      movementVariantId:
                        e.target.value === "all" ? undefined : e.target.value,
                    },
                    { resetPage: true }
                  )
                }
              >
                <option value="all">All SKUs ({allVariantOptions.length})</option>
                {allVariantOptions.map((opt) => (
                  <option key={opt.variantId} value={opt.variantId}>
                    {opt.sku} — {opt.productName}
                  </option>
                ))}
              </SelectControl>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="mov-sort" className="text-xs font-medium text-ink-secondary">
                Sort Order
              </label>
              <SelectControl
                id="mov-sort"
                value={filters.movementSort}
                disabled={isPending}
                onChange={(e) =>
                  navigateMovements(
                    { movementSort: e.target.value as InventoryMovementSortKey },
                    { resetPage: true }
                  )
                }
              >
                {MOVEMENT_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectControl>
            </div>
          </div>
        </div>

        {/* Feed Content */}
        {movementsError ? (
          <div
            role="alert"
            className="mx-6 my-4 flex items-start gap-2.5 rounded-md border border-negative-border bg-negative-bg/35 p-4 text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden="true" />
            <p>{movementsError}</p>
          </div>
        ) : movementsPage.rows.length === 0 ? (
          <div className="mx-6 my-4 flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border bg-surface-subtle/50 px-4 py-10 text-center">
            <p className="text-sm font-medium text-ink">
              No stock movements match the active search or filters.
            </p>
            <p className="max-w-[48ch] text-xs text-ink-muted">
              Switch Date Scope to Full 24-Month Ledger History or clear filters to inspect opening
              stock receipts and earlier batches.
            </p>
            {filtersActive ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleResetMovementFilters}
              >
                Reset movement filters
              </Button>
            ) : null}
          </div>
        ) : (
          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn>Date (WAT)</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Movement Type</TableHead>
                <TableHead numeric>Quantity</TableHead>
                <TableHead numeric>Unit Cost</TableHead>
                <TableHead numeric>Value Change</TableHead>
                <TableHead>Reference</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movementsPage.rows.map((row) => {
                const badgeMeta = MOVEMENT_BADGE_META[row.movementType] ?? {
                  label: row.movementType,
                  variant: "secondary" as const,
                };
                const timeStr = formatUtcTimeShort(row.occurredAt);
                const qtyPrefix = row.qtyDelta > 0 ? "+" : "";

                return (
                  <TableRow key={row.movementId}>
                    <TableCell stickyColumn className="whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="font-numeric font-medium text-ink">
                          {row.occurredDateWat}
                        </span>
                        {timeStr ? (
                          <span className="font-numeric text-xs text-ink-muted">
                            {timeStr} WAT
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[190px] sm:max-w-none">
                      <div className="flex flex-col">
                        <span className="font-medium text-ink">{row.productName}</span>
                        <span className="text-xs text-ink-muted">{row.categoryName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="font-mono text-xs font-medium text-ink">
                          {row.sku}
                        </span>
                        <span className="text-xs text-ink-muted">
                          {row.size} · {row.color}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={badgeMeta.variant}>{badgeMeta.label}</Badge>
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end font-numeric">
                        <span
                          className={
                            row.qtyDelta < 0
                              ? "font-semibold text-negative"
                              : "font-semibold text-positive"
                          }
                        >
                          {qtyPrefix}
                          {row.qtyDelta}
                        </span>
                        <span className="text-xs text-ink-muted">Bal: {row.qtyAfter}</span>
                      </div>
                    </TableCell>
                    <TableCell numeric className="text-ink-secondary">
                      <Money value={row.unitCostApplied} />
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end">
                        <Money
                          value={row.totalCostDelta}
                          showPositiveSign
                          emphasizeNegative
                          className="font-medium"
                        />
                        <span className="font-numeric text-xs text-ink-muted">
                          Asset: <Money value={row.inventoryValueAfter} compact />
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[200px]">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-xs font-medium text-ink">
                          {row.referenceLabel}
                        </span>
                        {row.notes ? (
                          <span className="truncate text-xs text-ink-muted" title={row.notes}>
                            {row.notes}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
        <p className="font-numeric">
          {movementsPage.totalCount === 0
            ? "Showing 0 movement entries"
            : `Showing ${startRow.toLocaleString("en-NG")}–${endRow.toLocaleString("en-NG")} of ${movementsPage.totalCount.toLocaleString("en-NG")} movements · Page ${safePage} of ${totalPages}`}
        </p>

        <div className="flex items-center gap-2 print:hidden">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canPrev || isPending}
            onClick={() => navigateMovements({ movementPage: Math.max(1, safePage - 1) })}
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            Previous
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canNext || isPending}
            onClick={() =>
              navigateMovements({ movementPage: Math.min(totalPages, safePage + 1) })
            }
          >
            Next
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
