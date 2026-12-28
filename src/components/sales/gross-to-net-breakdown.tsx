import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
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
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d } from "@/lib/finance/precision";
import type { SalesAnalyticsReport } from "@/lib/finance/sales";
import type { GrossToNetBridgeRow } from "@/lib/sales/get-sales-analytics-data";
import { toDeductionDisplay } from "@/lib/sales/sales-params";

export interface GrossToNetBreakdownProps {
  rows: GrossToNetBridgeRow[];
  report: SalesAnalyticsReport;
  period: ResolvedReportingPeriod;
  asOfDate: string | null;
}

export function GrossToNetBreakdown({
  rows,
  report,
  period,
  asOfDate,
}: GrossToNetBreakdownProps) {
  const { summary } = report;
  const showComparison = period.comparison.available && report.comparisonSummary !== null;
  const netVatMerchandise = d(summary.outputVatCollected)
    .minus(d(summary.outputVatReversed))
    .toFixed(2);

  return (
    <Card aria-labelledby="gross-to-net-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="gross-to-net-heading">
              Gross-to-Net Sales Breakdown
            </CardTitle>
            <Badge variant="bronze">Ex-VAT Merchandise</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Reconciles invoiced merchandise revenue to P&amp;L Net Merchandise Sales and
            distinguishes refund-date ledger deductions from order-cohort refunds.
          </CardDescription>
        </div>

        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/reports">
              P&amp;L Statement
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="p-0">
        <Table bordered={false}>
          <TableHeader>
            <TableRow>
              <TableHead stickyColumn className="whitespace-nowrap">
                Revenue Bridge Line (NGN)
              </TableHead>
              <TableHead numeric>Current Period</TableHead>
              <TableHead numeric>% of Gross</TableHead>
              {showComparison ? (
                <>
                  <TableHead numeric>Baseline</TableHead>
                  <TableHead numeric>Variance</TableHead>
                </>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.lineKey} variant={row.rowVariant}>
                <TableCell
                  stickyColumn
                  className="max-w-[205px] font-medium text-ink sm:max-w-none"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{row.label}</span>
                      <Badge variant="outline">{row.basisBadge}</Badge>
                    </div>
                    <span className="text-xs font-normal text-ink-muted">{row.note}</span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={row.current}
                    accountingParens={row.accountingParens}
                    emphasizeNegative={!row.accountingParens}
                    className={
                      row.rowVariant === "subtotal" || row.rowVariant === "total"
                        ? "font-semibold"
                        : undefined
                    }
                  />
                </TableCell>
                <TableCell numeric className="font-numeric text-ink-secondary">
                  {row.shareOfGrossPct}%
                </TableCell>
                {showComparison ? (
                  <>
                    <TableCell numeric className="text-ink-secondary">
                      {row.previous !== null ? (
                        <Money
                          value={row.previous}
                          accountingParens={row.accountingParens}
                          emphasizeNegative={!row.accountingParens}
                        />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell numeric>
                      <div className="inline-flex flex-col items-end gap-1">
                        {row.deltaPct !== null ? (
                          <VarianceBadge
                            valuePct={row.deltaPct}
                            direction={row.varianceDirection}
                          />
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        )}
                        {row.deltaAmount !== null ? (
                          <span className="font-numeric text-xs text-ink-muted">
                            <Money value={row.deltaAmount} showPositiveSign />
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                  </>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {/* Supporting Distinction: Refund-Date Ledger vs Order-Cohort Refunds & VAT Memo */}
        <div className="grid grid-cols-1 gap-4 border-t border-border bg-surface-subtle/60 p-4 md:grid-cols-3 md:px-6">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Period Ledger Refunds
              </span>
              <Badge variant="outline">refund_date_wat</Badge>
            </div>
            <div className="font-numeric text-base font-semibold text-negative">
              <Money
                value={toDeductionDisplay(summary.merchandiseReturnsAndRefunds)}
                accountingParens
              />
            </div>
            <p className="text-xs text-ink-muted">
              {summary.refundCount.toLocaleString("en-NG")} refunds posted inside{" "}
              <span className="font-numeric">{period.startDate}</span>–
              <span className="font-numeric">{period.endDate}</span> (
              <span className="font-numeric">{summary.refundDateReturnRatePct}%</span> of period
              Gross). Matches Net Merchandise Sales.
            </p>
          </div>

          <div className="space-y-1 border-t border-border/70 pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Order-Cohort Refunds
              </span>
              <Badge variant="secondary">order_date_wat</Badge>
            </div>
            <div className="font-numeric text-base font-semibold text-ink">
              <Money
                value={toDeductionDisplay(summary.orderCohortRefundsExVat)}
                accountingParens
              />
            </div>
            <p className="text-xs text-ink-muted">
              Refunds linked to the{" "}
              <span className="font-numeric">
                {summary.orderCohortRefundedOrders.toLocaleString("en-NG")}
              </span>{" "}
              refunded orders placed during this window (
              <span className="font-numeric">{summary.orderCohortRefundRatePct}%</span> cohort
              rate, recorded up to{" "}
              <span className="font-numeric">{asOfDate ?? period.endDate}</span>).
            </p>
          </div>

          <div className="space-y-1 border-t border-border/70 pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Merchandise VAT Memo
              </span>
              <Badge variant="outline">7.5% Excluded</Badge>
            </div>
            <div className="font-numeric text-base font-semibold text-ink-secondary">
              <Money value={netVatMerchandise} />
            </div>
            <p className="text-xs text-ink-muted">
              Collected <Money value={summary.outputVatCollected} /> less Reversed{" "}
              <Money
                value={toDeductionDisplay(summary.outputVatReversed)}
                accountingParens
              />
              . Treated as pass-through tax liability rather than revenue.
            </p>
          </div>
        </div>
      </CardContent>

      <CardFooter className="text-xs text-ink-muted">
        <p className="max-w-[60ch]">
          Refund timing difference occurs when orders placed in one month are refunded in a later
          month; accounting revenue follows refund_date_wat while order quality follows the order
          cohort.
        </p>
      </CardFooter>
    </Card>
  );
}
