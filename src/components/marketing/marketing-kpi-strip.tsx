import { Info } from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { MarketingAnalyticsReport } from "@/lib/finance/marketing";
import { d } from "@/lib/finance/precision";
import { cn } from "@/lib/utils";

export interface MarketingKpiStripProps {
  report: MarketingAnalyticsReport;
}

export function MarketingKpiStrip({ report }: MarketingKpiStripProps) {
  const { summary, comparisonSummary, kpisWithComparison, period } = report;
  const { comparison } = period;

  const paidRoasDelta = kpisWithComparison.cohortPaidRoas.delta;
  const paidRoasDeltaDec = paidRoasDelta !== null ? d(paidRoasDelta) : null;
  const blendedRoasDelta = kpisWithComparison.cohortBlendedRoas.delta;
  const blendedRoasDeltaDec = blendedRoasDelta !== null ? d(blendedRoasDelta) : null;

  return (
    <section aria-labelledby="marketing-kpi-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="marketing-kpi-heading"
          className="text-base font-semibold tracking-tight text-ink"
        >
          Attribution Efficiency &amp; Campaign Economics
        </h2>
        <p className="text-xs text-ink-muted">
          Order-Cohort metrics match period orders against associated refunds recorded through{" "}
          <span className="font-numeric font-medium text-ink-secondary">
            {report.cohortCutoffDate}
          </span>
          .
        </p>
      </div>

      {/* Explicit Single-Touch & Cohort Methodology Banner */}
      <div className="flex items-start gap-2.5 rounded-md border border-info-border bg-info-bg/45 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
        <div className="max-w-[78ch] space-y-1">
          <p>{report.attributionConventionNotice}</p>
          <p className="text-ink-muted">{report.cohortMethodologyDisclosure}</p>
        </div>
      </div>

      {/* 3x2 Marketing Overview KPI Grid covering all 6 core metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {/* 1. Total Marketing Spend */}
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">Total Marketing Spend</h3>
                <Badge variant="outline">Period Ledger</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Direct paid acquisition expenditure across Meta, TikTok, Search, Creators &amp; Email/SMS.
              </p>
            </div>
            <div>
              <div className="text-2xl font-semibold tracking-tight text-ink">
                <Money value={kpisWithComparison.totalPaidSpend.current} />
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-muted">
                Paid CPA: {summary.paidCpa ? <Money value={summary.paidCpa} /> : "N/A"} · Blended CPA:{" "}
                {summary.blendedCpa ? <Money value={summary.blendedCpa} /> : "N/A"}
              </p>
            </div>
            <div className="space-y-1 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && kpisWithComparison.totalPaidSpend.previous !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {kpisWithComparison.totalPaidSpend.deltaPct !== null ? (
                    <VarianceBadge
                      valuePct={kpisWithComparison.totalPaidSpend.deltaPct}
                      direction="negative-good"
                    />
                  ) : (
                    <Badge variant="secondary">Prior ₦0.00</Badge>
                  )}
                  <span className="font-numeric text-ink-muted">
                    Prior: <Money value={kpisWithComparison.totalPaidSpend.previous} />
                  </span>
                </div>
              ) : (
                <span className="text-ink-muted">
                  {comparison.unavailableReason ?? comparison.label}
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 2. Attributed Net Revenue */}
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">Attributed Net Revenue</h3>
                <Badge variant="outline">Cohort &amp; P&amp;L</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Order-Cohort net sales across paid + organic vs. Period-Ledger P&amp;L reconciled revenue.
              </p>
            </div>
            <div>
              <div className="text-2xl font-semibold tracking-tight text-ink">
                <Money value={summary.cohortTotalAttributedNetSales} />
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-secondary">
                Period-Ledger (P&amp;L):{" "}
                <Money value={summary.totalAttributedNetSales} className="font-semibold text-ink" />
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available &&
              kpisWithComparison.cohortAttributedPaidNetSales.deltaPct !== null ? (
                <VarianceBadge
                  valuePct={kpisWithComparison.cohortAttributedPaidNetSales.deltaPct}
                  direction="positive-good"
                />
              ) : null}
              <span className="font-numeric text-ink-muted">
                Paid Cohort: <Money value={summary.cohortAttributedPaidNetSales} />
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 3. Paid ROAS (Order-Cohort primary) */}
        <Card className="border-brand-border bg-brand-subtle/20">
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">Paid ROAS (Order-Cohort)</h3>
                <Badge variant="emerald">Primary</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Paid Cohort Net Sales / Paid Spend (N/A only when ad spend is ₦0.00).
              </p>
            </div>
            <div>
              <div className="font-numeric text-2xl font-semibold text-ink">
                {summary.cohortPaidRoas !== null ? `${summary.cohortPaidRoas}x` : "N/A"}
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-secondary">
                Period-Ledger Paid ROAS:{" "}
                <strong className="text-ink">
                  {summary.paidRoas !== null ? `${summary.paidRoas}x` : "N/A"}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && paidRoasDeltaDec !== null ? (
                <>
                  <span
                    className={cn(
                      "font-numeric font-medium",
                      paidRoasDeltaDec.gt(0)
                        ? "text-positive"
                        : paidRoasDeltaDec.lt(0)
                          ? "text-negative"
                          : "text-ink-muted"
                    )}
                  >
                    {paidRoasDeltaDec.gt(0) ? "+" : ""}
                    {paidRoasDelta}x vs prior
                  </span>
                  <span className="font-numeric text-ink-muted">
                    Prior: {kpisWithComparison.cohortPaidRoas.previous ?? "—"}x
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">Includes negative-margin spend</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 4. Blended ROAS (Order-Cohort) */}
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">Blended ROAS (All Revenue)</h3>
                <Badge variant="info">Total Sales / Spend</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Total Order-Cohort Net Sales (Paid + Organic &amp; Direct) divided by Paid Spend.
              </p>
            </div>
            <div>
              <div className="font-numeric text-2xl font-semibold text-ink">
                {summary.cohortBlendedRoas !== null ? `${summary.cohortBlendedRoas}x` : "N/A"}
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-secondary">
                Period-Ledger Blended ROAS:{" "}
                <strong className="text-ink">
                  {summary.blendedRoas !== null ? `${summary.blendedRoas}x` : "N/A"}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && blendedRoasDeltaDec !== null ? (
                <>
                  <span
                    className={cn(
                      "font-numeric font-medium",
                      blendedRoasDeltaDec.gt(0)
                        ? "text-positive"
                        : blendedRoasDeltaDec.lt(0)
                          ? "text-negative"
                          : "text-ink-muted"
                    )}
                  >
                    {blendedRoasDeltaDec.gt(0) ? "+" : ""}
                    {blendedRoasDelta}x vs prior
                  </span>
                  <span className="font-numeric text-ink-muted">
                    Prior: {kpisWithComparison.cohortBlendedRoas.previous ?? "—"}x
                  </span>
                </>
              ) : (
                <span className="font-numeric text-ink-muted">
                  Organic Share:{" "}
                  <Money value={summary.cohortAttributedOrganicNetSales} />
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 5. Campaign Contribution After Fees */}
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">
                  Campaign Contribution After Fees
                </h3>
                <Badge variant="bronze">Order-Cohort</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                After COGS, Ad Spend &amp; Payment Fees (excludes courier &amp; fixed OpEx — not net profit).
              </p>
            </div>
            <div>
              <div className="text-2xl font-semibold tracking-tight text-ink">
                <Money
                  value={summary.cohortPaidContributionAfterFees}
                  accountingParens
                  emphasizeNegative
                />
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-muted">
                Period-Ledger:{" "}
                <Money
                  value={summary.paidNetContributionAfterFees}
                  accountingParens
                  className="text-ink-secondary"
                />{" "}
                · Pre-fee:{" "}
                <Money
                  value={summary.cohortPaidContributionAfterCogsAndAdSpend}
                  accountingParens
                />
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs text-ink-muted">
              {comparison.available && comparisonSummary ? (
                <>
                  {kpisWithComparison.cohortPaidContributionAfterFees.deltaPct !== null ? (
                    <VarianceBadge
                      valuePct={kpisWithComparison.cohortPaidContributionAfterFees.deltaPct}
                      direction="positive-good"
                    />
                  ) : null}
                  <span>
                    Prior Cohort:{" "}
                    <Money
                      value={comparisonSummary.cohortPaidContributionAfterFees}
                      accountingParens
                      className="text-ink-secondary"
                    />
                  </span>
                </>
              ) : (
                <span>
                  Paid GP: <Money value={summary.cohortPaidAttributedMerchandiseGrossProfit} />
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 6. Orders Attributed to Campaigns */}
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-ink">
                  Campaign-Attributed Orders
                </h3>
                <Badge variant="outline">Paid Channels</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Single-touch attributed paid orders vs. Organic &amp; Direct orders in the selected window.
              </p>
            </div>
            <div>
              <div className="font-numeric text-2xl font-semibold tracking-tight text-ink">
                {summary.paidOrders.toLocaleString("en-NG")} paid orders
              </div>
              <p className="font-numeric mt-1 text-xs text-ink-secondary">
                Organic &amp; Direct:{" "}
                <strong className="text-ink">
                  {summary.organicOrders.toLocaleString("en-NG")}
                </strong>{" "}
                · Total Business:{" "}
                <strong className="text-ink">
                  {summary.totalOrders.toLocaleString("en-NG")}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-xs text-ink-muted">
              {comparison.available && kpisWithComparison.paidOrders.previous !== null ? (
                <>
                  {kpisWithComparison.paidOrders.deltaPct !== null ? (
                    <VarianceBadge
                      valuePct={kpisWithComparison.paidOrders.deltaPct}
                      direction="positive-good"
                    />
                  ) : null}
                  <span className="font-numeric">
                    Prior Paid Orders: {kpisWithComparison.paidOrders.previous.toLocaleString("en-NG")}
                  </span>
                </>
              ) : (
                <span className="font-numeric">
                  Paid Share:{" "}
                  {summary.totalOrders > 0
                    ? `${((summary.paidOrders / summary.totalOrders) * 100).toFixed(1)}%`
                    : "0.0%"}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
