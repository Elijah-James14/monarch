import { Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { d } from "@/lib/finance/precision";
import type { SalesAnalyticsReport } from "@/lib/finance/sales";
import { toDeductionDisplay } from "@/lib/sales/sales-params";
import { cn } from "@/lib/utils";

export interface SalesKpiStripProps {
  report: SalesAnalyticsReport;
}

function SalesMoneyKpiCard({
  title,
  basisTag,
  subtitle,
  current,
  previous,
  deltaAmount,
  deltaPct,
  direction = "positive-good",
  accountingParens = false,
  comparisonAvailable,
  comparisonLabel,
  unavailableReason,
  supplementaryLine,
  emphasized,
}: {
  title: string;
  basisTag?: string;
  subtitle: string;
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
  direction?: "positive-good" | "negative-good";
  accountingParens?: boolean;
  comparisonAvailable: boolean;
  comparisonLabel: string;
  unavailableReason: string | null;
  supplementaryLine?: React.ReactNode;
  emphasized?: boolean;
}) {
  return (
    <Card className={cn(emphasized && "border-brand-border bg-brand-subtle/25")}>
      <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h3 className="text-sm font-semibold tracking-tight text-ink">{title}</h3>
            {basisTag ? <Badge variant="secondary">{basisTag}</Badge> : null}
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{subtitle}</p>
        </div>

        <div className="space-y-2">
          <div className="text-xl font-semibold tracking-tight text-ink sm:text-2xl xl:text-[1.25rem] 2xl:text-2xl">
            <Money
              value={current}
              accountingParens={accountingParens}
              emphasizeNegative={!accountingParens}
            />
          </div>
          {supplementaryLine}
        </div>

        <div className="space-y-1.5 border-t border-border/80 pt-2.5 text-xs">
          {comparisonAvailable && previous !== null ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {deltaPct !== null ? (
                  <VarianceBadge valuePct={deltaPct} direction={direction} />
                ) : (
                  <Badge variant="secondary">Baseline ₦0.00</Badge>
                )}
                {deltaAmount !== null ? (
                  <span className="font-numeric font-medium text-ink-secondary">
                    <Money value={deltaAmount} showPositiveSign />
                  </span>
                ) : null}
              </div>
              <p className="text-ink-muted">
                Prior:{" "}
                <Money
                  value={previous}
                  accountingParens={accountingParens}
                  className="text-ink-secondary"
                />{" "}
                · {comparisonLabel}
              </p>
            </>
          ) : (
            <p className="text-ink-muted">
              {unavailableReason ?? comparisonLabel}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function SalesKpiStrip({ report }: SalesKpiStripProps) {
  const { summary, comparisonSummary, kpisWithComparison, period } = report;
  const { comparison } = period;

  const orderDelta = kpisWithComparison.orderCount.delta;
  const orderDeltaPrefix = orderDelta !== null && orderDelta > 0 ? "+" : "";
  const vatNetMerchandise = d(summary.outputVatCollected)
    .minus(d(summary.outputVatReversed))
    .toFixed(2);

  return (
    <section aria-labelledby="sales-kpi-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="sales-kpi-heading"
          className="text-base font-semibold tracking-tight text-ink"
        >
          Sales Performance Summary
        </h2>
        <p className="text-xs text-ink-muted">
          All merchandise metrics are reported ex-VAT in NGN; Output VAT pass-through (Net:{" "}
          <Money value={vatNetMerchandise} className="font-medium text-ink-secondary" />) is
          excluded from recognized revenue.
        </p>
      </div>

      {/* Primary Revenue Progression (4 Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SalesMoneyKpiCard
          title="Gross Merchandise Sales"
          basisTag="Order-Date · Ex-VAT"
          subtitle="Merchandise retail value before discounts and refunds."
          current={kpisWithComparison.grossMerchandiseSales.current}
          previous={kpisWithComparison.grossMerchandiseSales.previous}
          deltaAmount={kpisWithComparison.grossMerchandiseSales.deltaAmount}
          deltaPct={kpisWithComparison.grossMerchandiseSales.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          supplementaryLine={
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="outline" className="font-numeric">
                {summary.orderItemCount.toLocaleString("en-NG")} units sold
              </Badge>
            </div>
          }
        />

        <SalesMoneyKpiCard
          title="Discounts"
          basisTag="Order-Date Deduction"
          subtitle="Checkout promotional markdowns deducted before VAT extraction."
          current={toDeductionDisplay(kpisWithComparison.discounts.current)}
          previous={
            kpisWithComparison.discounts.previous !== null
              ? toDeductionDisplay(kpisWithComparison.discounts.previous)
              : null
          }
          deltaAmount={kpisWithComparison.discounts.deltaAmount}
          deltaPct={kpisWithComparison.discounts.deltaPct}
          direction="negative-good"
          accountingParens
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          supplementaryLine={
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="outline" className="font-numeric">
                Discount Rate: {summary.discountRatePct}%
              </Badge>
              {comparisonSummary ? (
                <span className="font-numeric text-ink-muted">
                  Prior: {comparisonSummary.discountRatePct}%
                </span>
              ) : null}
            </div>
          }
        />

        <SalesMoneyKpiCard
          title="Returns & Refunds"
          basisTag="Refund-Date Ledger"
          subtitle="Merchandise refunds recorded on refund transaction dates within this window."
          current={toDeductionDisplay(
            kpisWithComparison.merchandiseReturnsAndRefunds.current
          )}
          previous={
            kpisWithComparison.merchandiseReturnsAndRefunds.previous !== null
              ? toDeductionDisplay(kpisWithComparison.merchandiseReturnsAndRefunds.previous)
              : null
          }
          deltaAmount={kpisWithComparison.merchandiseReturnsAndRefunds.deltaAmount}
          deltaPct={kpisWithComparison.merchandiseReturnsAndRefunds.deltaPct}
          direction="negative-good"
          accountingParens
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          supplementaryLine={
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="outline" className="font-numeric">
                Period Rate: {summary.refundDateReturnRatePct}% ({summary.refundCount})
              </Badge>
              <span className="font-numeric text-ink-muted">
                Cohort: {summary.orderCohortRefundRatePct}%
              </span>
            </div>
          }
        />

        <SalesMoneyKpiCard
          title="Net Merchandise Sales"
          basisTag="P&L Reconciled"
          subtitle="Gross merchandise sales minus discounts and refund-date returns."
          current={kpisWithComparison.netMerchandiseSales.current}
          previous={kpisWithComparison.netMerchandiseSales.previous}
          deltaAmount={kpisWithComparison.netMerchandiseSales.deltaAmount}
          deltaPct={kpisWithComparison.netMerchandiseSales.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          supplementaryLine={
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="bronze">Excludes Delivery</Badge>
              <span className="font-numeric text-ink-muted">
                Delivery: <Money value={summary.deliveryFeeIncome} />
              </span>
            </div>
          }
          emphasized
        />
      </div>

      {/* Order Volume & Order Value Strip (2 Cards) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardContent className="flex flex-col justify-between gap-3 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-sm font-semibold text-ink">Order Count</h3>
                  <Badge variant="secondary">Order-Date</Badge>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Completed customer checkouts placed within the reporting window.
                </p>
              </div>
              <div className="text-right">
                <span className="font-numeric text-2xl font-semibold text-ink">
                  {kpisWithComparison.orderCount.current.toLocaleString("en-NG")}
                </span>
                <p className="font-numeric text-xs text-ink-muted">
                  {summary.newCustomerOrders.toLocaleString("en-NG")} new ·{" "}
                  {summary.returningCustomerOrders.toLocaleString("en-NG")} returning
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && kpisWithComparison.orderCount.previous !== null ? (
                <>
                  <div className="flex items-center gap-2">
                    {kpisWithComparison.orderCount.deltaPct !== null ? (
                      <VarianceBadge
                        valuePct={kpisWithComparison.orderCount.deltaPct}
                        direction="positive-good"
                      />
                    ) : (
                      <Badge variant="secondary">Baseline 0</Badge>
                    )}
                    <span className="font-numeric text-ink-secondary">
                      {orderDeltaPrefix}
                      {orderDelta?.toLocaleString("en-NG")} orders
                    </span>
                  </div>
                  <span className="font-numeric text-ink-muted">
                    Prior: {kpisWithComparison.orderCount.previous.toLocaleString("en-NG")} ·{" "}
                    {comparison.label}
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">
                  {comparison.unavailableReason ?? comparison.label}
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col justify-between gap-3 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-sm font-semibold text-ink">
                    Average Order Value (Net vs. Gross AOV)
                  </h3>
                  <Badge variant="outline">Ex-VAT · Merchandise</Badge>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Net AOV reflects checkout merchandise after discounts (before refund-date
                  returns); Gross AOV reflects pre-discount basket value.
                </p>
              </div>
              <div className="text-right">
                <div className="text-2xl font-semibold text-ink">
                  <Money value={kpisWithComparison.netAov.current} />
                </div>
                <p className="font-numeric text-xs text-ink-muted">
                  Gross AOV: <Money value={kpisWithComparison.grossAov.current} />
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && kpisWithComparison.netAov.previous !== null ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    {kpisWithComparison.netAov.deltaPct !== null ? (
                      <VarianceBadge
                        valuePct={kpisWithComparison.netAov.deltaPct}
                        direction="positive-good"
                      />
                    ) : (
                      <Badge variant="secondary">Baseline ₦0.00</Badge>
                    )}
                    {kpisWithComparison.netAov.deltaAmount !== null ? (
                      <span className="font-numeric text-ink-secondary">
                        Net <Money value={kpisWithComparison.netAov.deltaAmount} showPositiveSign />
                      </span>
                    ) : null}
                  </div>
                  <span className="font-numeric text-ink-muted">
                    Prior Net <Money value={kpisWithComparison.netAov.previous} /> · Gross{" "}
                    {kpisWithComparison.grossAov.previous ? (
                      <Money value={kpisWithComparison.grossAov.previous} />
                    ) : (
                      "—"
                    )}
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">
                  {comparison.unavailableReason ?? comparison.label}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
