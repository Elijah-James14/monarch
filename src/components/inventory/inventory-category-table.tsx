import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import {
  Card,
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
import type { CategoryRollupItem, ProductInventoryReport } from "@/lib/finance/inventory";
import { d } from "@/lib/finance/precision";

export interface InventoryCategoryTableProps {
  categories: CategoryRollupItem[];
  totals: ProductInventoryReport["totals"];
  returnRateDisclosure: string;
}

export function InventoryCategoryTable({
  categories,
  totals,
  returnRateDisclosure,
}: InventoryCategoryTableProps) {
  const sorted = [...categories].sort(
    (a, b) => d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) || a.sortOrder - b.sortOrder
  );

  return (
    <Card aria-labelledby="inventory-category-table-heading">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle as="h2" id="inventory-category-table-heading">
            Seven-Category Merchandising &amp; Stock Ledger
          </CardTitle>
          <Badge variant="outline">Ex-VAT · Cohort vs. Period Returns</Badge>
        </div>
        <CardDescription className="max-w-[58ch]">
          Reconciles category period sales, COGS, gross margin, closing valuation, and both
          order-cohort return rates and period physical returns.
        </CardDescription>
      </CardHeader>

      <CardContent className="p-0">
        <Table bordered={false}>
          <TableHeader>
            <TableRow>
              <TableHead stickyColumn>Category</TableHead>
              <TableHead numeric>SKUs</TableHead>
              <TableHead numeric>Sold</TableHead>
              <TableHead numeric>Net Sales</TableHead>
              <TableHead numeric>Gross Profit</TableHead>
              <TableHead numeric>Margin %</TableHead>
              <TableHead numeric>Cohort Return %</TableHead>
              <TableHead numeric>Period Returns</TableHead>
              <TableHead numeric>On Hand</TableHead>
              <TableHead numeric>Valuation</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((cat) => (
              <TableRow key={cat.categorySlug}>
                <TableCell stickyColumn className="font-medium text-ink">
                  <div className="flex flex-col gap-0.5">
                    <span>{cat.categoryName}</span>
                    {cat.outOfStockCount > 0 || cat.lowStockCount > 0 || cat.slowMovingCount > 0 ? (
                      <span className="font-numeric text-xs text-ink-muted">
                        {cat.outOfStockCount} out · {cat.lowStockCount} low ·{" "}
                        {cat.slowMovingCount} slow
                      </span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell numeric className="text-ink-secondary">
                  {cat.variantCount}
                </TableCell>
                <TableCell numeric>{cat.unitsSold.toLocaleString("en-NG")}</TableCell>
                <TableCell numeric>
                  <Money value={cat.netMerchandiseSales} />
                </TableCell>
                <TableCell numeric>
                  <Money value={cat.merchandiseGrossProfit} emphasizeNegative />
                </TableCell>
                <TableCell numeric>{cat.merchandiseGrossMarginPct}%</TableCell>
                <TableCell numeric>{cat.cohortReturnRatePct}%</TableCell>
                <TableCell numeric className="text-ink-secondary">
                  {cat.physicalUnitsReturned} units
                </TableCell>
                <TableCell numeric>{cat.onHandQty.toLocaleString("en-NG")}</TableCell>
                <TableCell numeric>
                  <Money value={cat.inventoryValuation} className="font-medium" />
                </TableCell>
              </TableRow>
            ))}

            <TableRow variant="total">
              <TableCell stickyColumn>Catalog Total ({sorted.length} categories)</TableCell>
              <TableCell numeric>{totals.totalVariants}</TableCell>
              <TableCell numeric>{totals.totalUnitsSold.toLocaleString("en-NG")}</TableCell>
              <TableCell numeric>
                <Money value={totals.netMerchandiseSales} />
              </TableCell>
              <TableCell numeric>
                <Money value={totals.merchandiseGrossProfit} emphasizeNegative />
              </TableCell>
              <TableCell numeric>{totals.merchandiseGrossMarginPct}%</TableCell>
              <TableCell numeric>—</TableCell>
              <TableCell numeric>—</TableCell>
              <TableCell numeric>{totals.totalOnHandQty.toLocaleString("en-NG")}</TableCell>
              <TableCell numeric>
                <Money value={totals.totalInventoryValuation} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>

      <CardFooter>
        <p className="max-w-[68ch] leading-relaxed">{returnRateDisclosure}</p>
      </CardFooter>
    </Card>
  );
}
