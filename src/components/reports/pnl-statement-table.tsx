"use client";

import * as React from "react";
import { Columns3, ListTree } from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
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
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PnlBreakdownDisplayRow } from "@/lib/dashboard/get-dashboard-overview-data";
import type { ProfitAndLossReport } from "@/lib/finance/pnl";
import { cn } from "@/lib/utils";

export interface PnlStatementTableProps {
  report: ProfitAndLossReport;
  rows: PnlBreakdownDisplayRow[];
  taxAllocationDisclosure: string;
}

export function PnlStatementTable({
  report,
  rows,
  taxAllocationDisclosure,
}: PnlStatementTableProps) {
  const [activeTab, setActiveTab] = React.useState<"summary" | "columns">("summary");
  const { period, summary, columns } = report;
  const hasComparison = period.comparison.mode !== "none" && report.comparisonSummary !== null;

  return (
    <div className="space-y-6">
      <Card aria-labelledby="pnl-statement-heading" data-slot="ledger-card">
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle as="h2" id="pnl-statement-heading">
                Operating Profit &amp; Loss Statement (NGN Ex-VAT)
              </CardTitle>
              <Badge variant="outline">Illustrative Management P&amp;L</Badge>
            </div>
            <CardDescription className="max-w-[60ch]">
              Reporting window{" "}
              <span className="font-numeric font-medium text-ink">
                {period.startDate} to {period.endDate}
              </span>
              {hasComparison && period.comparison.startDate && period.comparison.endDate && (
                <>
                  {" "}
                  compared against{" "}
                  <span className="font-numeric font-medium text-ink">
                    {period.comparison.startDate} to {period.comparison.endDate}
                  </span>
                </>
              )}
              . Refund deductions use transaction dates; COGS uses historical MWAC at sale.
            </CardDescription>
          </div>

          <div
            className="flex shrink-0 flex-wrap gap-1.5 print:hidden"
            role="tablist"
            aria-label="P&L statement view"
          >
            <Button
              type="button"
              role="tab"
              aria-selected={activeTab === "summary"}
              variant={activeTab === "summary" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("summary")}
            >
              <ListTree className="size-3.5" aria-hidden="true" />
              Summary &amp; Variance
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={activeTab === "columns"}
              variant={activeTab === "columns" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("columns")}
            >
              <Columns3 className="size-3.5" aria-hidden="true" />
              Period Schedule ({columns.length})
            </Button>
          </div>
        </CardHeader>

        {/* Summary & Variance Table (Always included when printing!) */}
        <CardContent
          className={cn("p-0", activeTab === "summary" ? "block" : "hidden print:block")}
        >
          <Table bordered={false}>
            <TableHeader>
              <TableRow className="bg-surface-muted/45 hover:bg-surface-muted/45">
                <TableHead
                  stickyColumn
                  className="w-[175px] max-w-[175px] sm:w-auto sm:min-w-[235px] sm:max-w-none"
                >
                  Statement Line Item
                </TableHead>
                <TableHead numeric>Current Period (₦)</TableHead>
                {hasComparison && (
                  <>
                    <TableHead numeric>Baseline (₦)</TableHead>
                    <TableHead numeric>Variance (₦ &amp; %)</TableHead>
                  </>
                )}
                <TableHead numeric>Ratio / Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                if (row.isSectionHeader) {
                  return (
                    <TableRow
                      key={row.lineKey}
                      variant="section"
                      className="bg-surface-subtle/60 hover:bg-surface-subtle/60"
                    >
                      <TableCell
                        colSpan={hasComparison ? 5 : 3}
                        className="py-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary"
                      >
                        {row.label}
                      </TableCell>
                    </TableRow>
                  );
                }

                const isTotal = row.rowVariant === "total";
                const isSubtotal = row.rowVariant === "subtotal";
                const isIndent = row.rowVariant === "indent";

                return (
                  <TableRow
                    key={row.lineKey}
                    variant={row.rowVariant}
                    className={cn(isTotal && "ledger-total-rule")}
                  >
                    <TableCell
                      stickyColumn
                      className={cn(
                        "w-[175px] max-w-[175px] sm:w-auto sm:max-w-none",
                        isIndent && "pl-5 text-ink-secondary sm:pl-7"
                      )}
                    >
                      <div className="space-y-0.5">
                        <span className={cn((isTotal || isSubtotal) && "font-semibold text-ink")}>
                          {row.label}
                        </span>
                        {row.footnote && (
                          <p className="text-xs font-normal text-ink-muted">{row.footnote}</p>
                        )}
                      </div>
                    </TableCell>

                    <TableCell numeric>
                      <Money
                        value={row.current}
                        accountingParens={row.accountingParens}
                        emphasizeNegative={isTotal || !row.accountingParens}
                        className={cn(isTotal && "font-bold")}
                      />
                    </TableCell>

                    {hasComparison && (
                      <>
                        <TableCell numeric className="text-ink-secondary">
                          {row.previous !== null ? (
                            <Money
                              value={row.previous}
                              accountingParens={row.accountingParens}
                            />
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell numeric>
                          <div className="inline-flex flex-col items-end gap-0.5">
                            {row.deltaPct !== null && (
                              <VarianceBadge
                                valuePct={row.deltaPct}
                                direction={row.varianceDirection}
                              />
                            )}
                            {row.deltaAmount !== null ? (
                              <span className="font-numeric text-xs text-ink-muted">
                                <Money value={row.deltaAmount} showPositiveSign />
                              </span>
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </div>
                        </TableCell>
                      </>
                    )}

                    <TableCell numeric className="text-xs text-ink-secondary">
                      {row.sharePct !== null ? (
                        <div className="flex flex-col items-end">
                          <span className="font-medium text-ink">{row.sharePct}%</span>
                          {row.shareBasisLabel && (
                            <span className="text-ink-muted">{row.shareBasisLabel}</span>
                          )}
                        </div>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}

              {/* Tax Component Reconciliation Row */}
              <TableRow className="bg-surface-subtle/40 hover:bg-surface-subtle/40">
                <TableCell
                  colSpan={hasComparison ? 5 : 3}
                  className="py-2 text-xs font-medium text-ink-muted"
                >
                  Illustrative Tax Provision Breakdown (Non-Statutory Summary Reconciliation:{" "}
                  <span className="font-numeric text-ink-secondary">
                    CIT <Money value={summary.illustrativeCorporateIncomeTax} /> + TET{" "}
                    <Money value={summary.illustrativeTertiaryEducationTax} /> + Dev. Levy{" "}
                    <Money value={summary.illustrativeDevelopmentLevy} /> ={" "}
                    <Money value={summary.illustrativeTaxProvisions} />
                  </span>
                  )
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>

        {/* Period Column Schedule */}
        <CardContent
          className={cn("p-0", activeTab === "columns" ? "block" : "hidden print:block print:mt-6")}
        >
          <div className="border-b border-border/80 bg-surface-subtle/45 px-6 py-2.5 text-xs text-ink-secondary">
            Multi-period P&amp;L column schedule ({period.granularity} buckets).{" "}
            {(period.granularity === "daily" || period.granularity === "weekly") && (
              <span className="font-medium text-ink">
                Daily and weekly tax values show Allocated Illustrative Tax from period regime
                slices.
              </span>
            )}
          </div>
          <Table bordered={false}>
            <TableHeader>
              <TableRow className="bg-surface-muted/45 hover:bg-surface-muted/45">
                <TableHead
                  stickyColumn
                  className="w-[130px] max-w-[130px] sm:w-auto sm:min-w-[140px] sm:max-w-none"
                >
                  Period Bucket
                </TableHead>
                <TableHead numeric>Orders</TableHead>
                <TableHead numeric>Net Merch. Sales</TableHead>
                <TableHead numeric>COGS</TableHead>
                <TableHead numeric>Gross Profit</TableHead>
                <TableHead numeric>Delivery Income</TableHead>
                <TableHead numeric>OpEx</TableHead>
                <TableHead numeric>EBIT</TableHead>
                <TableHead numeric>PBT</TableHead>
                <TableHead numeric>
                  {period.granularity === "daily" || period.granularity === "weekly"
                    ? "Allocated Tax"
                    : "Illustrative Tax"}
                </TableHead>
                <TableHead numeric>NPAT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {columns.map((col) => (
                <TableRow key={col.key}>
                  <TableCell
                    stickyColumn
                    className="w-[130px] max-w-[130px] font-medium text-ink sm:w-auto sm:max-w-none"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{col.label}</span>
                      {col.isPartial && <Badge variant="warning">Partial</Badge>}
                    </div>
                  </TableCell>
                  <TableCell numeric>{col.orderCount.toLocaleString("en-NG")}</TableCell>
                  <TableCell numeric>
                    <Money value={col.netMerchandiseSales} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={col.cogs} />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={col.merchandiseGrossProfit} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={col.deliveryFeeIncome} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="text-ink-secondary">
                    <Money value={col.operatingExpenses.totalOperatingExpenses} />
                  </TableCell>
                  <TableCell numeric className="font-medium">
                    <Money value={col.operatingProfitEbit} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric>
                    <Money value={col.profitBeforeTax} emphasizeNegative />
                  </TableCell>
                  <TableCell
                    numeric
                    className="text-ink-secondary"
                    title={`${col.taxLabel}: ${col.taxAllocationNote}`}
                  >
                    <Money value={col.illustrativeTaxProvisions} emphasizeNegative />
                  </TableCell>
                  <TableCell numeric className="font-semibold">
                    <Money value={col.netProfitAfterTax} emphasizeNegative />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow variant="total">
                <TableCell
                  stickyColumn
                  className="w-[130px] max-w-[130px] sm:w-auto sm:max-w-none"
                >
                  Reconciled Period Total
                </TableCell>
                <TableCell numeric>{summary.orderCount.toLocaleString("en-NG")}</TableCell>
                <TableCell numeric>
                  <Money value={summary.netMerchandiseSales} emphasizeNegative />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.cogs} />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.merchandiseGrossProfit} emphasizeNegative />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.deliveryFeeIncome} emphasizeNegative />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.operatingExpenses.totalOperatingExpenses} />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.operatingProfitEbit} emphasizeNegative />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.profitBeforeTax} emphasizeNegative />
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.illustrativeTaxProvisions} emphasizeNegative />
                </TableCell>
                <TableCell numeric className="font-bold">
                  <Money value={summary.netProfitAfterTax} emphasizeNegative />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>

        <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
          <p className="max-w-[78ch]">{taxAllocationDisclosure}</p>
        </CardFooter>
      </Card>
    </div>
  );
}
