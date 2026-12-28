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
import type { PnlBreakdownDisplayRow } from "@/lib/dashboard/get-dashboard-overview-data";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import type { PnlStatementBlock, ProfitAndLossReport } from "@/lib/finance/pnl";

export interface ProfitabilityBreakdownProps {
  rows: PnlBreakdownDisplayRow[];
  summary: PnlStatementBlock;
  comparisonSummary: PnlStatementBlock | null;
  period: ResolvedReportingPeriod;
  disclosures: ProfitAndLossReport["disclosures"];
}

export function ProfitabilityBreakdown({
  rows,
  summary,
  comparisonSummary,
  period,
  disclosures,
}: ProfitabilityBreakdownProps) {
  const showComparison = comparisonSummary !== null;

  return (
    <Card aria-labelledby="pnl-breakdown-heading">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="pnl-breakdown-heading">
              Profitability Breakdown — Operating P&amp;L Bridge
            </CardTitle>
            <Badge variant="bronze">Ex-VAT · Illustrative Tax</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Reconciles Gross Merchandise Sales through Delivery Fee Income, Operating Expenses, EBIT, Profit Before Tax, and Illustrative Net Profit After Tax.
            {showComparison ? ` Baseline compares against ${period.comparison.label}.` : ""}
          </CardDescription>
        </div>

        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/reports">
              Full Statement &amp; Exports
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="p-0">
        <Table bordered={false}>
          <TableHeader>
            <TableRow>
              <TableHead stickyColumn className="max-w-[185px] sm:max-w-none">
                P&amp;L Line Item (NGN)
              </TableHead>
              <TableHead numeric>Current Period</TableHead>
              <TableHead numeric>
                <span>Margin / % Share</span>
                <span className="block font-normal normal-case tracking-normal text-ink-muted">
                  Merch. / Op. Rev. Base
                </span>
              </TableHead>
              {showComparison ? (
                <>
                  <TableHead numeric>
                    <span>Baseline</span>
                    {period.comparison.startDate && period.comparison.endDate ? (
                      <span className="block font-normal normal-case tracking-normal text-ink-muted">
                        {period.comparison.startDate} – {period.comparison.endDate}
                      </span>
                    ) : null}
                  </TableHead>
                  <TableHead numeric>Variance</TableHead>
                </>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) =>
              row.isSectionHeader ? (
                <TableRow key={row.lineKey} variant="section">
                  <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                    <div className="flex flex-col gap-0.5">
                      <span>{row.label}</span>
                      <span className="text-xs font-normal text-ink-muted">
                        Excludes capitalized inventory &amp; recoverable VAT
                      </span>
                    </div>
                  </TableCell>
                  <TableCell />
                  <TableCell numeric className="text-xs font-normal text-ink-muted">
                    % of Total Op. Rev.
                  </TableCell>
                  {showComparison ? <TableCell colSpan={2} /> : null}
                </TableRow>
              ) : (
                <TableRow key={row.lineKey} variant={row.rowVariant}>
                  <TableCell
                    stickyColumn
                    className="max-w-[185px] font-medium text-ink sm:max-w-none"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span>{row.label}</span>
                      {row.footnote ? (
                        <span className="text-xs font-normal text-ink-muted">
                          {row.footnote}
                        </span>
                      ) : null}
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
                  <TableCell numeric className="text-ink-secondary">
                    {row.sharePct !== null ? (
                      <div className="inline-flex flex-col items-end">
                        <span className="font-numeric">{row.sharePct}%</span>
                        {row.rowVariant === "subtotal" ||
                        row.rowVariant === "total" ||
                        row.lineKey === "delivery_fee_income" ? (
                          <span className="text-xs text-ink-muted">
                            {row.shareBasisLabel}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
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
                            <span className="text-xs text-ink-muted">
                              <Money
                                value={row.deltaAmount}
                                showPositiveSign
                                emphasizeNegative={false}
                              />
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                    </>
                  ) : null}
                </TableRow>
              )
            )}
          </TableBody>
        </Table>
      </CardContent>

      <CardFooter className="flex-col items-start gap-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
          <span>
            <strong className="font-semibold text-ink">Active Tax Regime(s):</strong>{" "}
            {summary.taxBreakdownByRegime.map((slice) => slice.profileName).join(" · ")}
          </span>
          <span>
            <strong className="font-semibold text-ink">
              Illustrative Net VAT Position (Memo):
            </strong>{" "}
            <Money value={summary.vatReconciliationMemo.illustrativeNetVatPosition} accountingParens />{" "}
            <span className="text-ink-muted">
              (Output{" "}
              <Money value={summary.vatReconciliationMemo.outputVatCollected} /> − Reversed{" "}
              <Money value={summary.vatReconciliationMemo.outputVatReversed} /> − Input{" "}
              <Money value={summary.vatReconciliationMemo.totalRecoverableInputVat} />)
            </span>
          </span>
          <span>
            <strong className="font-semibold text-ink">
              Non-Recoverable VAT in Costs/Expenses (Memo):
            </strong>{" "}
            <Money value={summary.vatReconciliationMemo.nonRecoverableVatIncludedInCosts} />
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="max-w-[54ch] text-xs leading-relaxed text-ink-muted">
            <strong className="font-semibold text-ink-secondary">
              Illustrative Management Tax Disclosure ({period.startDate} to {period.endDate}):
            </strong>{" "}
            {disclosures.taxMethodology}
          </p>
          <p className="max-w-[54ch] text-xs leading-relaxed text-ink-muted">
            <strong className="font-semibold text-ink-secondary">
              VAT Reconciliation Memo Disclosure:
            </strong>{" "}
            {disclosures.vatMethodology}
          </p>
        </div>
      </CardFooter>
    </Card>
  );
}
