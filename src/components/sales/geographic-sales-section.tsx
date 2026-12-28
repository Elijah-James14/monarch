import { RankedHorizontalBarChart } from "@/components/charts/ranked-horizontal-bar-chart";
import { formatAccountingNGN, Money } from "@/components/finance/money";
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
import { d, pctOf, ZERO } from "@/lib/finance/precision";
import type { StateSalesRow } from "@/lib/finance/sales";
import type { RegionalSalesHighlights } from "@/lib/sales/get-sales-analytics-data";
import { toDeductionDisplay } from "@/lib/sales/sales-params";

export interface GeographicSalesSectionProps {
  rows: StateSalesRow[];
  highlights: RegionalSalesHighlights;
}

export function GeographicSalesSection({
  rows,
  highlights,
}: GeographicSalesSectionProps) {
  const rankedRows = [...rows].sort(
    (a, b) =>
      d(b.netMerchandiseSales).cmp(d(a.netMerchandiseSales)) ||
      b.orderCount - a.orderCount ||
      a.shippingState.localeCompare(b.shippingState)
  );
  const totalNetDec = d(highlights.totalNetMerchandiseSales);

  return (
    <Card aria-labelledby="geographic-sales-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="geographic-sales-heading">
              Geographic Sales Analysis (Nigeria)
            </CardTitle>
            <Badge variant="outline">{rankedRows.length} Active States</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Revenue, discounts, period refunds, delivery fee income, and courier settlement scope
            by customer shipping state.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-0">
        {/* Regional Concentration Strip */}
        {highlights.leadingState ? (
          <div className="grid grid-cols-1 gap-4 border-y border-border/80 bg-surface-subtle/60 px-6 py-3.5 md:grid-cols-3">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Leading Market
              </span>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm font-semibold text-ink">
                  {highlights.leadingState.shippingState}
                </span>
                {highlights.leadingStateNetSharePct ? (
                  <Badge variant="positive" className="font-numeric">
                    {highlights.leadingStateNetSharePct}% of Net Sales
                  </Badge>
                ) : null}
              </div>
              <p className="font-numeric text-xs text-ink-secondary">
                <Money value={highlights.leadingState.netMerchandiseSales} /> ·{" "}
                {highlights.leadingState.orderCount.toLocaleString("en-NG")} orders
              </p>
            </div>

            {highlights.topTwoNetSharePct && rankedRows.length >= 2 ? (
              <div className="space-y-0.5 border-t border-border/60 pt-2.5 md:border-l md:border-t-0 md:pl-4 md:pt-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Top-2 Concentration
                </span>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {rankedRows[0]!.shippingState} &amp; {rankedRows[1]!.shippingState}
                  </span>
                  <Badge variant="outline" className="font-numeric">
                    {highlights.topTwoNetSharePct}% Combined
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  Share of period Net Merchandise Sales across Nigeria.
                </p>
              </div>
            ) : null}

            {highlights.weakestState &&
            highlights.weakestState.shippingState !== highlights.leadingState.shippingState ? (
              <div className="space-y-0.5 border-t border-border/60 pt-2.5 md:border-l md:border-t-0 md:pl-4 md:pt-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Smallest Active Market
                </span>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {highlights.weakestState.shippingState}
                  </span>
                  <Badge variant="secondary" className="font-numeric">
                    {totalNetDec.gt(ZERO)
                      ? `${pctOf(d(highlights.weakestState.netMerchandiseSales), totalNetDec)}% share`
                      : "0.00%"}
                  </Badge>
                </div>
                <p className="font-numeric text-xs text-ink-secondary">
                  <Money value={highlights.weakestState.netMerchandiseSales} /> ·{" "}
                  {highlights.weakestState.orderCount.toLocaleString("en-NG")} orders
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {rankedRows.length > 0 ? (
          <div className="border-b border-border/80 px-6 py-4">
            <RankedHorizontalBarChart
              data={rankedRows.map((row, idx) => ({
                key: row.shippingState,
                label: row.shippingState,
                value: row.netMerchandiseSales,
                tone:
                  d(row.netMerchandiseSales).lt(ZERO)
                    ? "coral"
                    : idx === 0
                      ? "emerald"
                      : "blue",
                secondaryMeta: `${row.orderCount.toLocaleString("en-NG")} orders · Delivery Income: ${formatAccountingNGN(row.deliveryFeeIncome)}`,
              }))}
              valueLabel="Net Merchandise Sales"
              ariaLabel="Net merchandise sales by Nigerian state"
              height={Math.max(220, rankedRows.length * 36 + 24)}
            />
          </div>
        ) : null}

        <Table bordered={false}>
          <TableHeader>
            <TableRow>
              <TableHead stickyColumn className="whitespace-nowrap">
                Shipping State
              </TableHead>
              <TableHead numeric>Orders</TableHead>
              <TableHead numeric>Gross Merch.</TableHead>
              <TableHead numeric>Discounts</TableHead>
              <TableHead numeric>Refunds (Period)</TableHead>
              <TableHead numeric>Net Merch.</TableHead>
              <TableHead numeric>% Share</TableHead>
              <TableHead numeric>Delivery Income</TableHead>
              <TableHead>Courier Scope</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rankedRows.map((row) => {
              const sharePct = totalNetDec.gt(ZERO)
                ? pctOf(d(row.netMerchandiseSales), totalNetDec)
                : "0.00";
              return (
                <TableRow key={row.shippingState}>
                  <TableCell stickyColumn className="whitespace-nowrap font-medium text-ink">
                    {row.shippingState}
                  </TableCell>
                  <TableCell numeric>
                    <div className="flex flex-col items-end">
                      <span className="font-numeric font-medium text-ink">
                        {row.orderCount.toLocaleString("en-NG")}
                      </span>
                      <span className="font-numeric text-xs text-ink-muted">
                        {row.freeShippingOrders} free · {row.paidShippingOrders} paid
                      </span>
                    </div>
                  </TableCell>
                  <TableCell numeric>
                    <Money value={row.grossMerchandiseSales} />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={toDeductionDisplay(row.discounts)} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={toDeductionDisplay(row.refundsInPeriod)} accountingParens />
                  </TableCell>
                  <TableCell numeric>
                    <Money
                      value={row.netMerchandiseSales}
                      emphasizeNegative
                      className="font-semibold"
                    />
                  </TableCell>
                  <TableCell numeric className="font-numeric text-ink-secondary">
                    {sharePct}%
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={row.deliveryFeeIncome} />
                  </TableCell>
                  <TableCell className="min-w-[190px] text-xs text-ink-secondary">
                    {row.directCourierExpense !== null ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="font-numeric font-medium text-ink">
                          Direct: <Money value={row.directCourierExpense} />
                        </span>
                        <span className="text-ink-muted">{row.courierScopeNote}</span>
                      </div>
                    ) : (
                      <span className="text-ink-muted">{row.courierScopeNote}</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}

            <TableRow variant="total">
              <TableCell stickyColumn className="whitespace-nowrap">
                Nigeria Total ({rankedRows.length} states)
              </TableCell>
              <TableCell numeric className="font-numeric">
                {highlights.totalOrders.toLocaleString("en-NG")}
              </TableCell>
              <TableCell numeric>
                <Money value={highlights.totalGrossMerchandiseSales} />
              </TableCell>
              <TableCell numeric>
                <Money value={toDeductionDisplay(highlights.totalDiscounts)} accountingParens />
              </TableCell>
              <TableCell numeric>
                <Money
                  value={toDeductionDisplay(highlights.totalRefundsInPeriod)}
                  accountingParens
                />
              </TableCell>
              <TableCell numeric>
                <Money value={highlights.totalNetMerchandiseSales} emphasizeNegative />
              </TableCell>
              <TableCell numeric className="font-numeric">
                {totalNetDec.gt(ZERO) ? "100.00%" : "0.00%"}
              </TableCell>
              <TableCell numeric>
                <Money value={highlights.totalDeliveryFeeIncome} />
              </TableCell>
              <TableCell className="text-xs font-normal text-ink-muted">
                Lagos direct + Interstate batch
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>

      <CardFooter className="text-xs text-ink-muted">
        <p className="max-w-[60ch]">
          Lagos rider batches are tracked directly against Lagos orders, while non-Lagos courier
          charges are booked in combined Interstate dispatch batches rather than synthetic
          per-state estimates.
        </p>
      </CardFooter>
    </Card>
  );
}
