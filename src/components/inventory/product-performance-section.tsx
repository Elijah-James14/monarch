"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Money } from "@/components/finance/money";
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
import { InputControl, SelectControl } from "@/components/ui/controls";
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
import type { ProductPerformanceRollup } from "@/lib/inventory/get-inventory-data";

export interface ProductPerformanceSectionProps {
  products: ProductPerformanceRollup[];
  categories: CategoryRollupItem[];
  endDate: string;
}

type ProductSortKey = "valuation" | "net_sales" | "gross_profit" | "units_sold" | "on_hand_qty";

const PAGE_SIZE = 12;

export function ProductPerformanceSection({
  products,
  categories,
  endDate,
}: ProductPerformanceSectionProps) {
  const [search, setSearch] = React.useState("");
  const [categorySlug, setCategorySlug] = React.useState("all");
  const [sortBy, setSortBy] = React.useState<ProductSortKey>("valuation");
  const [page, setPage] = React.useState(1);

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (categorySlug !== "all" && p.categorySlug !== categorySlug) return false;
        if (
          q.length > 0 &&
          !p.productName.toLowerCase().includes(q) &&
          !p.skuPrefix.toLowerCase().includes(q) &&
          !p.collectionName.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "net_sales") {
          return d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales));
        }
        if (sortBy === "gross_profit") {
          return d(b.merchandiseGrossProfit).cmp(d(a.merchandiseGrossProfit));
        }
        if (sortBy === "units_sold") return b.unitsSold - a.unitsSold;
        if (sortBy === "on_hand_qty") return b.onHandQty - a.onHandQty;
        return d(b.inventoryValuation).cmp(d(a.inventoryValuation));
      });
  }, [products, categorySlug, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paged = filteredProducts.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <Card aria-labelledby="product-rollup-heading" id="product-intelligence">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="product-rollup-heading">
              Product Performance &amp; Valuation Rollup
            </CardTitle>
            <Badge variant="outline" className="font-numeric">
              {filteredProducts.length} / {products.length} products
            </Badge>
          </div>
          <CardDescription className="max-w-[58ch]">
            Parent-product rollups combining period units sold, net revenue, historical COGS,
            realized gross profit, closing stock, and MWAC valuation as of{" "}
            <span className="font-numeric font-medium text-ink">{endDate}</span>.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-0">
        <div className="grid grid-cols-1 gap-3 border-y border-border/80 bg-surface-subtle/60 px-6 py-4 sm:grid-cols-3 print:hidden">
          <div className="flex flex-col gap-1">
            <label htmlFor="prod-search" className="text-xs font-medium text-ink-secondary">
              Search Product / Prefix
            </label>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2.5 size-3.5 text-ink-muted"
                aria-hidden="true"
              />
              <InputControl
                id="prod-search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, prefix, collection..."
                className="pl-8"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="prod-cat" className="text-xs font-medium text-ink-secondary">
              Category
            </label>
            <SelectControl
              id="prod-cat"
              value={categorySlug}
              onChange={(e) => {
                setCategorySlug(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All 7 categories</option>
              {categories.map((c) => (
                <option key={c.categorySlug} value={c.categorySlug}>
                  {c.categoryName}
                </option>
              ))}
            </SelectControl>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="prod-sort" className="text-xs font-medium text-ink-secondary">
              Rank Products By
            </label>
            <SelectControl
              id="prod-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as ProductSortKey);
                setPage(1);
              }}
            >
              <option value="valuation">Closing Inventory Valuation</option>
              <option value="net_sales">Period Net Revenue</option>
              <option value="gross_profit">Merchandise Gross Profit</option>
              <option value="units_sold">Units Sold</option>
              <option value="on_hand_qty">Units On Hand</option>
            </SelectControl>
          </div>
        </div>

        {paged.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-ink-secondary">
            No parent products match the current search or category filter.
          </div>
        ) : (
          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn>Product &amp; Collection</TableHead>
                <TableHead>Category</TableHead>
                <TableHead numeric>Sold</TableHead>
                <TableHead numeric>Revenue</TableHead>
                <TableHead numeric>COGS</TableHead>
                <TableHead numeric>Gross Profit</TableHead>
                <TableHead numeric>On Hand</TableHead>
                <TableHead numeric>Avg Unit Cost</TableHead>
                <TableHead numeric>Valuation</TableHead>
                <TableHead>Alert Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((p) => (
                <TableRow key={p.productId}>
                  <TableCell stickyColumn className="max-w-[205px] sm:max-w-none">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-ink">{p.productName}</span>
                      <span className="font-mono text-xs text-ink-muted">
                        {p.skuPrefix} · {p.variantCount} SKUs · {p.collectionName}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-ink-secondary">{p.categoryName}</TableCell>
                  <TableCell numeric>{p.unitsSold.toLocaleString("en-NG")}</TableCell>
                  <TableCell numeric>
                    <Money value={p.netMerchandiseSales} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={p.cogs} />
                  </TableCell>
                  <TableCell numeric>
                    <div className="flex flex-col items-end">
                      <Money value={p.merchandiseGrossProfit} emphasizeNegative />
                      <span className="font-numeric text-xs text-ink-muted">
                        {p.merchandiseGrossMarginPct}% GM
                      </span>
                    </div>
                  </TableCell>
                  <TableCell numeric>{p.onHandQty.toLocaleString("en-NG")}</TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={p.weightedAvgUnitCost} />
                  </TableCell>
                  <TableCell numeric>
                    <div className="flex flex-col items-end">
                      <Money value={p.inventoryValuation} className="font-medium" />
                      <span className="font-numeric text-xs text-ink-muted">
                        {p.shareOfValuationPct}% share
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1 text-xs">
                      {p.outOfStockVariants === 0 &&
                      p.lowStockVariants === 0 &&
                      p.slowMovingVariants === 0 ? (
                        <Badge variant="positive">Stocked</Badge>
                      ) : (
                        <>
                          {p.outOfStockVariants > 0 && (
                            <Badge variant="negative" className="font-numeric">
                              {p.outOfStockVariants} out
                            </Badge>
                          )}
                          {p.lowStockVariants > 0 && (
                            <Badge variant="warning" className="font-numeric">
                              {p.lowStockVariants} low
                            </Badge>
                          )}
                          {p.slowMovingVariants > 0 && (
                            <Badge variant="bronze" className="font-numeric">
                              {p.slowMovingVariants} slow
                            </Badge>
                          )}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
        <p className="max-w-[58ch]">
          Avg Unit Cost reflects closing product MWAC Valuation divided by closing Units On Hand
          (₦0.00 when all variants of a product are out of stock).
        </p>

        {filteredProducts.length > 0 && (
          <div className="flex items-center gap-2 print:hidden">
            <span className="font-numeric text-ink-secondary">
              {startIdx + 1}–{startIdx + paged.length} of {filteredProducts.length} · Page{" "}
              {safePage}/{totalPages}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              Prev
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </CardFooter>
    </Card>
  );
}
