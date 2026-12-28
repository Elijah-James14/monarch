import { ExplainTriggerButton } from "@/components/analyst/explain-metric-drawer";
import { Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  buildKpiExplainDescriptor,
  type ExplainRequestDescriptor,
} from "@/lib/analyst/explain-descriptors";
import type { BusinessOverviewReport } from "@/lib/finance/overview";
import { d } from "@/lib/finance/precision";
import { cn } from "@/lib/utils";

export interface ExecutiveKpiStripProps {
  kpis: BusinessOverviewReport["kpis"];
  period: BusinessOverviewReport["period"];
}

function MarginPill({
  label,
  pct,
  deltaPp,
}: {
  label: string;
  pct: string;
  deltaPp: string | null;
}) {
  const deltaDec = deltaPp !== null ? d(deltaPp) : null;
  const ppSign = deltaDec && deltaDec.gt(0) ? "+" : "";

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <Badge variant="outline" className="font-numeric">
        {label}: {pct}%
      </Badge>
      {deltaDec !== null ? (
        <span
          className={cn(
            "font-numeric font-medium",
            deltaDec.gt(0)
              ? "text-positive"
              : deltaDec.lt(0)
                ? "text-negative"
                : "text-ink-muted"
          )}
        >
          ({ppSign}
          {deltaPp} pp<span className="sr-only"> percentage points</span>)
        </span>
      ) : null}
    </div>
  );
}

function MoneyKpiCard({
  title,
  basisTag,
  subtitle,
  current,
  previous,
  deltaAmount,
  deltaPct,
  comparisonAvailable,
  comparisonLabel,
  priorPrefix = "Prior:",
  priorLabelOverride,
  unavailableReason,
  marginPill,
  emphasized,
  explainDescriptor,
}: {
  title: string;
  basisTag?: string;
  subtitle: string;
  current: string;
  previous: string | null;
  deltaAmount: string | null;
  deltaPct: string | null;
  comparisonAvailable: boolean;
  comparisonLabel: string;
  priorPrefix?: string;
  priorLabelOverride?: string;
  unavailableReason: string | null;
  marginPill?: React.ReactNode;
  emphasized?: boolean;
  explainDescriptor: ExplainRequestDescriptor;
}) {
  return (
    <Card className={cn(emphasized && "border-brand-border bg-brand-subtle/25")}>
      <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h3 className="text-sm font-semibold tracking-tight text-ink">
              {title}
            </h3>
            {basisTag ? <Badge variant="secondary">{basisTag}</Badge> : null}
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{subtitle}</p>
        </div>

        <div className="space-y-2">
          <div className="text-xl font-semibold tracking-tight text-ink sm:text-2xl xl:text-[1.25rem] 2xl:text-2xl">
            <Money value={current} accountingParens />
          </div>
          {marginPill}
        </div>

        <div className="space-y-1.5 border-t border-border/80 pt-2.5 text-xs">
          {comparisonAvailable && previous !== null ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {deltaPct !== null ? (
                  <VarianceBadge valuePct={deltaPct} direction="positive-good" />
                ) : (
                  <Badge variant="secondary">Baseline ₦0.00</Badge>
                )}
                {deltaAmount !== null ? (
                  <span className="font-numeric font-medium text-ink-secondary">
                    <Money value={deltaAmount} showPositiveSign />
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink-muted">
                  {priorPrefix}{" "}
                  <Money
                    value={previous}
                    accountingParens
                    className="text-ink-secondary"
                  />{" "}
                  · {priorLabelOverride ?? comparisonLabel}
                </p>
                <ExplainTriggerButton descriptor={explainDescriptor} />
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-ink-muted">
                {unavailableReason ?? comparisonLabel}
              </p>
              <ExplainTriggerButton descriptor={explainDescriptor} />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function ExecutiveKpiStrip({ kpis, period }: ExecutiveKpiStripProps) {
  const { comparison } = period;
  const orderDelta = kpis.totalOrders.delta;
  const orderDeltaPrefix = orderDelta !== null && orderDelta > 0 ? "+" : "";

  return (
    <section aria-labelledby="kpi-strip-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="kpi-strip-heading"
          className="text-base font-semibold tracking-tight text-ink"
        >
          Executive Performance Summary
        </h2>
        <p className="text-xs text-ink-muted">
          Merchandise revenue and profit tiers reported ex-VAT; tax figures are illustrative estimates.
        </p>
      </div>

      {/* Primary Revenue & Profitability Tiers (4 Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MoneyKpiCard
          title="Net Merchandise Sales"
          basisTag="Revenue"
          subtitle="Gross merchandise sales minus discounts and refund-date returns."
          current={kpis.netMerchandiseSales.current}
          previous={kpis.netMerchandiseSales.previous}
          deltaAmount={kpis.netMerchandiseSales.deltaAmount}
          deltaPct={kpis.netMerchandiseSales.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          emphasized
          explainDescriptor={buildKpiExplainDescriptor("net_merchandise_sales", kpis, period)}
        />

        <MoneyKpiCard
          title="Merchandise Gross Profit"
          basisTag="Merchandise"
          subtitle="Net merchandise sales less historical Moving Weighted Avg. COGS."
          current={kpis.merchandiseGrossProfit.current}
          previous={kpis.merchandiseGrossProfit.previous}
          deltaAmount={kpis.merchandiseGrossProfit.deltaAmount}
          deltaPct={kpis.merchandiseGrossProfit.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          marginPill={
            <MarginPill
              label="Gross Margin"
              pct={kpis.merchandiseGrossMarginPct.currentPct}
              deltaPp={kpis.merchandiseGrossMarginPct.deltaPercentagePoints}
            />
          }
          explainDescriptor={buildKpiExplainDescriptor("merchandise_gross_profit", kpis, period)}
        />

        <MoneyKpiCard
          title="Operating Profit (EBIT)"
          basisTag="Operating"
          subtitle="Merchandise gross profit plus Delivery Fee Income less OpEx."
          current={kpis.operatingProfitEbit.current}
          previous={kpis.operatingProfitEbit.previous}
          deltaAmount={kpis.operatingProfitEbit.deltaAmount}
          deltaPct={kpis.operatingProfitEbit.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          marginPill={
            <MarginPill
              label="Op. Margin"
              pct={kpis.operatingMarginPct.currentPct}
              deltaPp={kpis.operatingMarginPct.deltaPercentagePoints}
            />
          }
          explainDescriptor={buildKpiExplainDescriptor("operating_profit_ebit", kpis, period)}
        />

        <MoneyKpiCard
          title="Net Profit After Tax"
          basisTag="Illustrative"
          subtitle="EBIT adjusted for non-operating income, finance costs & tax estimates."
          current={kpis.netProfitAfterTax.current}
          previous={kpis.netProfitAfterTax.previous}
          deltaAmount={kpis.netProfitAfterTax.deltaAmount}
          deltaPct={kpis.netProfitAfterTax.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          marginPill={
            <MarginPill
              label="Net Margin"
              pct={kpis.netMarginPct.currentPct}
              deltaPp={kpis.netMarginPct.deltaPercentagePoints}
            />
          }
          explainDescriptor={buildKpiExplainDescriptor("net_profit_after_tax", kpis, period)}
        />
      </div>

      {/* Order Volume, Net AOV & Point-in-Time Inventory Valuation (3 Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-ink">
                  Total Paid Orders
                </h3>
                <Badge variant="outline">Volume</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                Completed customer orders attributed inside the active WAT window.
              </p>
            </div>

            <div className="font-numeric text-2xl font-semibold tracking-tight text-ink">
              {kpis.totalOrders.current.toLocaleString("en-NG")}
            </div>

            <div className="space-y-1.5 border-t border-border/80 pt-2.5 text-xs">
              {comparison.available && kpis.totalOrders.previous !== null ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {kpis.totalOrders.deltaPct !== null ? (
                      <VarianceBadge
                        valuePct={kpis.totalOrders.deltaPct}
                        direction="positive-good"
                      />
                    ) : (
                      <Badge variant="secondary">Prior 0 orders</Badge>
                    )}
                    {orderDelta !== null ? (
                      <span className="font-numeric font-medium text-ink-secondary">
                        {orderDeltaPrefix}
                        {orderDelta.toLocaleString("en-NG")} order
                        {Math.abs(orderDelta) === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-ink-muted">
                      Prior:{" "}
                      <span className="font-numeric text-ink-secondary">
                        {kpis.totalOrders.previous.toLocaleString("en-NG")}
                      </span>{" "}
                      · {comparison.label}
                    </p>
                    <ExplainTriggerButton
                      descriptor={buildKpiExplainDescriptor("total_orders", kpis, period)}
                    />
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-ink-muted">
                    {comparison.unavailableReason ?? comparison.label}
                  </p>
                  <ExplainTriggerButton
                    descriptor={buildKpiExplainDescriptor("total_orders", kpis, period)}
                  />
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <MoneyKpiCard
          title="Average Order Value (Net AOV)"
          basisTag="Per Order"
          subtitle="Net merchandise sales divided by paid orders in period."
          current={kpis.netAov.current}
          previous={kpis.netAov.previous}
          deltaAmount={kpis.netAov.deltaAmount}
          deltaPct={kpis.netAov.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          unavailableReason={comparison.unavailableReason}
          explainDescriptor={buildKpiExplainDescriptor("net_aov", kpis, period)}
        />

        <MoneyKpiCard
          title="Inventory Asset Valuation"
          basisTag={`As of ${period.endDate}`}
          subtitle="Capitalized Moving Weighted Avg. Cost stock held at period close."
          current={kpis.inventoryAssetValuation.current}
          previous={kpis.inventoryAssetValuation.previous}
          deltaAmount={kpis.inventoryAssetValuation.deltaAmount}
          deltaPct={kpis.inventoryAssetValuation.deltaPct}
          comparisonAvailable={comparison.available}
          comparisonLabel={comparison.label}
          priorPrefix="Prior close:"
          priorLabelOverride={
            comparison.endDate ? `As of ${comparison.endDate}` : comparison.label
          }
          unavailableReason={comparison.unavailableReason}
          explainDescriptor={buildKpiExplainDescriptor("inventory_asset_valuation", kpis, period)}
        />
      </div>
    </section>
  );
}
