import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CompositionDonutChart } from "@/components/charts/composition-donut-chart";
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
import type { CategorySalesCompositionItem } from "@/lib/sales/get-sales-analytics-data";

export interface CategorySalesSectionProps {
  categories: CategorySalesCompositionItem[];
  totalNetMerchandiseSales: string;
}

export function CategorySalesSection({
  categories,
  totalNetMerchandiseSales,
}: CategorySalesSectionProps) {
  if (categories.length === 0) {
    return null;
  }

  return (
    <Card aria-labelledby="sales-category-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="sales-category-heading">
              Product Category Revenue Mix
            </CardTitle>
            <Badge variant="outline">{categories.length} Categories</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Contribution to period Net Merchandise Sales and realized gross margin across MONARCH
            MENSWEAR product categories.
          </CardDescription>
        </div>

        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/inventory">
              Product &amp; SKU Drill-Down
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-5">
        <CompositionDonutChart
          data={categories.map((cat) => ({
            key: cat.categorySlug,
            label: cat.categoryName,
            value: cat.netMerchandiseSales,
            sharePct: cat.shareOfNetPct,
            secondaryLabel: `${cat.merchandiseGrossMarginPct}% GM`,
          }))}
          centerLabel="Net Merch."
          centerValue={totalNetMerchandiseSales}
          ariaLabel="Category net merchandise sales composition chart"
        />

        <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {categories.slice(0, 4).map((cat) => (
            <div
              key={cat.categorySlug}
              className="flex flex-col justify-between gap-1 rounded-md border border-border/80 bg-surface-subtle/60 px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-ink">{cat.categoryName}</span>
                <span className="font-numeric text-positive">
                  {cat.merchandiseGrossMarginPct}% GM
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-ink-secondary">
                <Money value={cat.netMerchandiseSales} className="font-medium text-ink" />
                <span className="font-numeric text-ink-muted">
                  {cat.unitsSold.toLocaleString("en-NG")} units
                </span>
              </div>
            </div>
          ))}
        </div>
      </CardContent>

      <CardFooter>
        <p className="max-w-[58ch]">
          Category figures reconcile to Net Merchandise Sales using transaction-date refunds and
          Moving Weighted Average COGS.
        </p>
      </CardFooter>
    </Card>
  );
}
