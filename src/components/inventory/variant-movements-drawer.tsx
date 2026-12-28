"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { VariantIntelligenceItem, VariantMovementLedgerPage } from "@/lib/finance/inventory";

export interface VariantMovementsDrawerProps {
  variant: VariantIntelligenceItem | null;
  onClose: () => void;
}

const MOVEMENT_LABELS: Record<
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

const PAGE_LIMIT = 40;

export function VariantMovementsDrawer({
  variant,
  onClose,
}: VariantMovementsDrawerProps) {
  const [offset, setOffset] = React.useState(0);
  const [loading, setLoading] = React.useState(variant !== null);
  const [error, setError] = React.useState<string | null>(null);
  const [ledger, setLedger] = React.useState<VariantMovementLedgerPage | null>(null);

  React.useEffect(() => {
    if (!variant) return;
    const controller = new AbortController();

    async function loadInitialMovements(variantId: string) {
      try {
        const res = await fetch(
          `/api/inventory/movements?variantId=${encodeURIComponent(variantId)}&limit=${PAGE_LIMIT}&offset=0`,
          { cache: "no-store", signal: controller.signal }
        );
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error ?? "Unable to load stock movements.");
        }
        if (!controller.signal.aborted) {
          setLedger(json as VariantMovementLedgerPage);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to retrieve ledger entries.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadInitialMovements(variant.variantId);
    return () => controller.abort();
  }, [variant]);

  const handlePage = async (nextOffset: number) => {
    if (!variant) return;
    setLoading(true);
    setError(null);
    setOffset(nextOffset);
    try {
      const res = await fetch(
        `/api/inventory/movements?variantId=${encodeURIComponent(variant.variantId)}&limit=${PAGE_LIMIT}&offset=${nextOffset}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error ?? "Unable to load stock movements.");
      }
      setLedger(json as VariantMovementLedgerPage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to retrieve ledger entries.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Sheet open={variant !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" size="lg" closeLabel="Close movement ledger">
        <SheetHeader>
          <SheetTitle>Stock Movement Ledger</SheetTitle>
          <SheetDescription>
            {variant ? (
              <span>
                <span className="font-mono text-ink">{variant.sku}</span> ·{" "}
                {variant.productName} ({variant.size}, {variant.color})
              </span>
            ) : (
              "Select a variant to audit stock movements."
            )}
          </SheetDescription>
        </SheetHeader>

        {variant ? (
          <div className="grid grid-cols-3 gap-3 border-b border-border bg-surface-subtle/60 px-5 py-3 text-xs">
            <div>
              <span className="text-ink-muted">Closing Stock</span>
              <div className="font-numeric font-semibold text-ink">
                {variant.onHandQty.toLocaleString("en-NG")} units
              </div>
            </div>
            <div>
              <span className="text-ink-muted">Moving Avg. Cost</span>
              <div className="font-numeric font-semibold text-ink">
                <Money value={variant.movingWeightedAvgCost} />
              </div>
            </div>
            <div>
              <span className="text-ink-muted">Valuation</span>
              <div className="font-numeric font-semibold text-ink">
                <Money value={variant.inventoryValuation} />
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="space-y-3" role="status" aria-label="Loading stock movements">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : error ? (
            <div
              role="alert"
              className="space-y-3 rounded-md border border-negative-border bg-negative-bg/35 p-4 text-xs text-ink"
            >
              <p className="font-medium text-negative">{error}</p>
              {variant ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handlePage(offset)}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  Retry
                </Button>
              ) : null}
            </div>
          ) : !ledger || ledger.rows.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-ink-muted">
              No movement entries found for this SKU variant.
            </div>
          ) : (
            <Table bordered={false}>
              <TableHeader>
                <TableRow>
                  <TableHead>Date (WAT)</TableHead>
                  <TableHead>Movement</TableHead>
                  <TableHead numeric>Qty Delta</TableHead>
                  <TableHead numeric>Unit Cost</TableHead>
                  <TableHead numeric>Cost Delta</TableHead>
                  <TableHead numeric>Balance</TableHead>
                  <TableHead>Reference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.rows.map((row) => {
                  const meta = MOVEMENT_LABELS[row.movement_type] ?? {
                    label: row.movement_type,
                    variant: "secondary" as const,
                  };
                  const qtyPrefix = row.qty_delta > 0 ? "+" : "";
                  return (
                    <TableRow key={row.movement_id}>
                      <TableCell className="font-numeric whitespace-nowrap text-ink-secondary">
                        {row.occurred_date_wat}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant={
                            meta.label === "Restocked Return" ? "positive" : meta.variant
                          }
                        >
                          {meta.label}
                        </Badge>
                      </TableCell>
                      <TableCell
                        numeric
                        className={
                          row.qty_delta < 0 ? "text-negative" : "font-medium text-positive"
                        }
                      >
                        {qtyPrefix}
                        {row.qty_delta}
                      </TableCell>
                      <TableCell numeric>
                        <Money value={row.unit_cost_applied} />
                      </TableCell>
                      <TableCell numeric>
                        <Money value={row.total_cost_delta} accountingParens />
                      </TableCell>
                      <TableCell numeric className="font-medium text-ink">
                        {row.qty_after}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-ink-muted whitespace-nowrap">
                        {row.reference_id
                          ? `${row.reference_type}:${row.reference_id.slice(0, 8)}`
                          : row.reference_type}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface-subtle px-5 py-3 text-xs text-ink-secondary">
          <span className="font-numeric">
            {ledger
              ? `${ledger.totalCount.toLocaleString("en-NG")} total movements`
              : "Movement audit log"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading || offset === 0}
              onClick={() => handlePage(Math.max(0, offset - PAGE_LIMIT))}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              Newer
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading || !ledger || offset + ledger.rows.length >= ledger.totalCount}
              onClick={() => handlePage(offset + PAGE_LIMIT)}
            >
              Older
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
