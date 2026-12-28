"use client";

import { CompositionDonutChart } from "@/components/charts/composition-donut-chart";
import { MONARCH_CHART_COLORS } from "@/components/charts/chart-theme";
import { PnlWaterfallChart } from "@/components/charts/pnl-waterfall-chart";
import { Money, VarianceBadge } from "@/components/finance/money";
import {
  ReportsFinancialTrendCard,
  ReportsPeriodComparisonCard,
} from "@/components/reports/reports-trend-chart";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ProfitAndLossReport } from "@/lib/finance/pnl";
import { d, toMoneyString, ZERO } from "@/lib/finance/precision";
import type {
  OpexCompositionItem,
  PeriodComparisonSeriesPoint,
  ReportsHeadlineDeltas,
  RevenueCompositionBreakdown,
} from "@/lib/reports/get-reports-data";
import { cn } from "@/lib/utils";

function formatMarginPpDelta(deltaPp: string | null): string | null {
  if (deltaPp === null) return null;
  const val = d(deltaPp);
  const sign = val.gt(ZERO) ? "+" : "";
  return `${sign}${val.toFixed(2)} pp`;
}

export interface ReportsHeadlineStripProps {
  report: ProfitAndLossReport;
  headlineDeltas: ReportsHeadlineDeltas;
}

export function ReportsHeadlineStrip({
  report,
  headlineDeltas,
}: ReportsHeadlineStripProps) {
  const { summary, period } = report;
  const hasComp = period.comparison.mode !== "none" && report.comparisonSummary !== null;

  const opRevDelta = headlineDeltas.totalOperatingRevenue;
  const gpDelta = headlineDeltas.merchandiseGrossProfit;
  const ebitDelta = headlineDeltas.operatingProfitEbit;
  const npatDelta = headlineDeltas.netProfitAfterTax;

  const gpPp = formatMarginPpDelta(headlineDeltas.merchandiseGrossMarginPct.deltaPercentagePoints);
  const ebitPp = formatMarginPpDelta(headlineDeltas.operatingMarginPct.deltaPercentagePoints);
  const netPp = formatMarginPpDelta(headlineDeltas.netMarginPct.deltaPercentagePoints);

  return (
    <section aria-labelledby="reports-headline-heading" className="space-y-3">
      <div className="space-y-1">
        <h2
          id="reports-headline-heading"
          className="text-base font-semibold tracking-tight text-ink"
        >
          Financial Headline &amp; Margin Structure
        </h2>
        <p className="max-w-[66ch] text-xs text-ink-muted">
          Merchandise Gross Profit stays strictly merchandise-only. Delivery Fee Income is presented
          separately above Operating Profit (EBIT), while VAT remains outside recognized revenue.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-brand-border bg-brand-subtle/20" data-slot="ledger-card">
          <CardContent className="flex h-full flex-col justify-between gap-2.5 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Total Operating Revenue</span>
              <Badge variant="outline">Ex-VAT</Badge>
            </div>
            <Money
              value={summary.totalOperatingRevenue}
              className="text-2xl font-bold tracking-tight text-ink"
            />
            <div className="space-y-1 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Net Sales + Delivery Income</span>
                {opRevDelta.deltaPct !== null && hasComp ? (
                  <VarianceBadge valuePct={opRevDelta.deltaPct} direction="positive-good" />
                ) : null}
              </div>
              {opRevDelta.previous !== null && hasComp ? (
                <p className="font-numeric text-ink-muted">
                  Baseline: <Money value={opRevDelta.previous} />
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card data-slot="ledger-card">
          <CardContent className="flex h-full flex-col justify-between gap-2.5 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Merchandise Gross Profit</span>
              <Badge variant="secondary" className="font-numeric">
                {summary.merchandiseGrossMarginPct}%
              </Badge>
            </div>
            <Money
              value={summary.merchandiseGrossProfit}
              emphasizeNegative
              className={cn(
                "text-2xl font-bold tracking-tight",
                d(summary.merchandiseGrossProfit).lt(ZERO) ? "text-negative" : "text-ink"
              )}
            />
            <div className="space-y-1 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Net Sales less MWAC COGS</span>
                {gpDelta.deltaPct !== null && hasComp ? (
                  <VarianceBadge valuePct={gpDelta.deltaPct} direction="positive-good" />
                ) : null}
              </div>
              {gpDelta.previous !== null && hasComp ? (
                <div className="flex flex-wrap items-center justify-between gap-2 font-numeric">
                  <span>
                    Baseline: <Money value={gpDelta.previous} />
                  </span>
                  {gpPp ? <span className="text-ink-secondary">{gpPp} margin</span> : null}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card data-slot="ledger-card">
          <CardContent className="flex h-full flex-col justify-between gap-2.5 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Operating Profit (EBIT)</span>
              <Badge variant="secondary" className="font-numeric">
                {summary.operatingMarginPct}%
              </Badge>
            </div>
            <Money
              value={summary.operatingProfitEbit}
              emphasizeNegative
              className={cn(
                "text-2xl font-bold tracking-tight",
                d(summary.operatingProfitEbit).lt(ZERO) ? "text-negative" : "text-ink"
              )}
            />
            <div className="space-y-1 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>GP + Delivery − OpEx</span>
                {ebitDelta.deltaPct !== null && hasComp ? (
                  <VarianceBadge valuePct={ebitDelta.deltaPct} direction="positive-good" />
                ) : null}
              </div>
              {ebitDelta.previous !== null && hasComp ? (
                <div className="flex flex-wrap items-center justify-between gap-2 font-numeric">
                  <span>
                    Baseline: <Money value={ebitDelta.previous} emphasizeNegative />
                  </span>
                  {ebitPp ? <span className="text-ink-secondary">{ebitPp} margin</span> : null}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card data-slot="ledger-card">
          <CardContent className="flex h-full flex-col justify-between gap-2.5 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Net Profit After Tax</span>
              <Badge variant="bronze" className="font-numeric">
                {summary.netMarginPct}%
              </Badge>
            </div>
            <Money
              value={summary.netProfitAfterTax}
              emphasizeNegative
              className={cn(
                "text-2xl font-bold tracking-tight",
                d(summary.netProfitAfterTax).lt(ZERO) ? "text-negative" : "text-positive"
              )}
            />
            <div className="space-y-1 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>After illustrative tax provision</span>
                {npatDelta.deltaPct !== null && hasComp ? (
                  <VarianceBadge valuePct={npatDelta.deltaPct} direction="positive-good" />
                ) : null}
              </div>
              {npatDelta.previous !== null && hasComp ? (
                <div className="flex flex-wrap items-center justify-between gap-2 font-numeric">
                  <span>
                    Baseline: <Money value={npatDelta.previous} emphasizeNegative />
                  </span>
                  {netPp ? <span className="text-ink-secondary">{netPp} margin</span> : null}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

export interface ReportsVisualizationsSectionProps {
  report: ProfitAndLossReport;
  opexComposition: OpexCompositionItem[];
  revenueComposition: RevenueCompositionBreakdown;
  periodComparisonSeries: PeriodComparisonSeriesPoint[];
}

export function ReportsVisualizationsSection({
  report,
  opexComposition,
  revenueComposition,
  periodComparisonSeries,
}: ReportsVisualizationsSectionProps) {
  const { summary, period, columns, disclosures } = report;

  const opexSlices = opexComposition.map((item) => ({
    key: item.key,
    label: item.label,
    value: item.amount,
    sharePct: item.shareOfOpexPct,
  }));

  const revenueSlices = revenueComposition.slices.map((item) => ({
    key: item.key,
    label: item.label,
    value: item.amount,
    sharePct: item.shareOfOperatingRevenuePct,
    color:
      item.key === "rev_net_merchandise"
        ? MONARCH_CHART_COLORS.blue
        : MONARCH_CHART_COLORS.emerald,
  }));

  return (
    <section
      aria-labelledby="reports-visuals-heading"
      className="space-y-6 print:hidden"
    >
      <div className="space-y-1">
        <h2
          id="reports-visuals-heading"
          className="text-base font-semibold tracking-tight text-ink"
        >
          Financial Performance Visualisations
        </h2>
        <p className="max-w-[66ch] text-xs text-ink-muted">
          Explanatory charts reconciling directly to the authoritative Operating P&amp;L statement
          above across trends, period comparisons, revenue/expense structure, and earnings flow.
        </p>
      </div>

      {/* Row 1: Revenue, Gross Profit, OpEx & NPAT Trajectory + Period-over-Period Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <ReportsFinancialTrendCard
          columns={columns}
          granularity={period.granularity}
          taxAllocationDisclosure={disclosures.taxAllocationMethodology}
        />

        <ReportsPeriodComparisonCard
          series={periodComparisonSeries}
          period={period}
        />
      </div>

      {/* Row 2: Revenue & Gross-to-Net Composition + Operating Expense Composition */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card aria-labelledby="revenue-composition-heading" className="xl:col-span-6">
          <CardHeader>
            <CardTitle as="h3" id="revenue-composition-heading">
              Revenue &amp; Gross-to-Net Composition
            </CardTitle>
            <CardDescription className="max-w-[52ch]">
              Operating Revenue mix combining Net Merchandise Sales with separate Delivery Fee
              Income (excluding pass-through 7.5% VAT).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {revenueSlices.length === 0 ? (
              <div className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">
                No positive operating revenue streams recorded in this period.
              </div>
            ) : (
              <CompositionDonutChart
                data={revenueSlices}
                centerLabel="Op. Revenue"
                centerValue={revenueComposition.totalOperatingRevenue}
                ariaLabel="Operating revenue composition donut chart"
              />
            )}

            <dl className="divide-y divide-border/75 rounded-md border border-border/80 bg-surface-subtle/45 px-4 text-xs">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-ink-secondary">Gross Merchandise Sales (Ex-VAT)</dt>
                <dd className="shrink-0 font-numeric font-medium text-ink">
                  <Money value={revenueComposition.grossMerchandiseSales} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-ink-secondary">
                  Promotional Discounts ({revenueComposition.discountRateOfGrossPct}% of gross)
                </dt>
                <dd className="shrink-0 font-numeric text-ink-secondary">
                  <Money
                    value={
                      d(revenueComposition.discounts).isZero()
                        ? "0.00"
                        : toMoneyString(d(revenueComposition.discounts).negated())
                    }
                    accountingParens
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-ink-secondary">
                  Returns &amp; Refunds ({revenueComposition.refundRateOfGrossPct}% of gross)
                </dt>
                <dd className="shrink-0 font-numeric text-ink-secondary">
                  <Money
                    value={
                      d(revenueComposition.merchandiseReturnsAndRefunds).isZero()
                        ? "0.00"
                        : toMoneyString(
                            d(revenueComposition.merchandiseReturnsAndRefunds).negated()
                          )
                    }
                    accountingParens
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2 font-semibold text-ink">
                <dt>Net Merchandise Realization ({revenueComposition.netRealizationOfGrossPct}%)</dt>
                <dd className="shrink-0 font-numeric">
                  <Money value={revenueComposition.netMerchandiseSales} emphasizeNegative />
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card aria-labelledby="opex-composition-heading" className="xl:col-span-6">
          <CardHeader>
            <CardTitle as="h3" id="opex-composition-heading">
              Operating Expense Composition
            </CardTitle>
            <CardDescription className="max-w-[48ch]">
              Cost-category mix totalling{" "}
              <span className="font-numeric font-medium text-ink">
                <Money value={summary.operatingExpenses.totalOperatingExpenses} />
              </span>{" "}
              across recognized ex-VAT operating expenses.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {opexSlices.length === 0 ? (
              <div className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-ink-muted">
                No operating expenses recorded in this period.
              </div>
            ) : (
              <CompositionDonutChart
                data={opexSlices}
                centerLabel="Total OpEx"
                centerValue={summary.operatingExpenses.totalOperatingExpenses}
                ariaLabel="Operating expense composition donut chart"
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Full-width Gross-to-Net-Profit Earnings Bridge Waterfall */}
      <Card aria-labelledby="earnings-bridge-heading">
        <CardHeader>
          <CardTitle as="h3" id="earnings-bridge-heading">
            Revenue-to-Net-Profit Earnings Bridge
          </CardTitle>
          <CardDescription className="max-w-[68ch]">
            Floating accounting waterfall reconciling Gross Merchandise Sales through Discounts,
            Returns, COGS, Delivery Fee Income, Operating Expenses, and Illustrative Tax Provisions
            to Net Profit After Tax.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PnlWaterfallChart summary={summary} />
        </CardContent>
      </Card>
    </section>
  );
}

export interface ReportsCompositionSectionProps {
  report: ProfitAndLossReport;
  headlineDeltas: ReportsHeadlineDeltas;
  opexComposition: OpexCompositionItem[];
  revenueComposition: RevenueCompositionBreakdown;
  periodComparisonSeries: PeriodComparisonSeriesPoint[];
}

export function ReportsCompositionSection({
  report,
  headlineDeltas,
  opexComposition,
  revenueComposition,
  periodComparisonSeries,
}: ReportsCompositionSectionProps) {
  return (
    <div className="space-y-6">
      <ReportsHeadlineStrip report={report} headlineDeltas={headlineDeltas} />
      <ReportsVisualizationsSection
        report={report}
        opexComposition={opexComposition}
        revenueComposition={revenueComposition}
        periodComparisonSeries={periodComparisonSeries}
      />
    </div>
  );
}
