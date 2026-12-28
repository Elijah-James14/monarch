"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAccountingNGN, formatCompactNGN } from "@/components/finance/money";
import {
  MONARCH_CHART_COLORS,
  useChartMounted,
} from "@/components/charts/chart-theme";
import { Skeleton } from "@/components/ui/skeleton";
import type { PnlStatementBlock } from "@/lib/finance/pnl";
import { d, ZERO } from "@/lib/finance/precision";

export interface PnlWaterfallChartProps {
  summary: PnlStatementBlock;
}

interface WaterfallDatum {
  key: string;
  label: string;
  kind: "total" | "add" | "deduct";
  range: [number, number];
  exactDelta: string;
  runningAfter: string;
  barColor: string;
}

function WaterfallTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: WaterfallDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[230px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-1.5 border-b border-border/80 pb-1 font-semibold text-ink">
        {item.label}
      </div>
      <div className="flex items-center justify-between gap-4 text-ink-secondary">
        <span>{item.kind === "total" ? "Bridge Tier" : "Step Impact"}</span>
        <span className="font-numeric font-semibold text-ink">
          {formatAccountingNGN(item.exactDelta)}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-ink-muted">
        <span>Cumulative Level</span>
        <span className="font-numeric font-medium text-ink-secondary">
          {formatAccountingNGN(item.runningAfter)}
        </span>
      </div>
    </div>
  );
}

export function PnlWaterfallChart({ summary }: PnlWaterfallChartProps) {
  const mounted = useChartMounted();

  const steps: WaterfallDatum[] = React.useMemo(() => {
    const gross = d(summary.grossMerchandiseSales);
    const discounts = d(summary.discounts).negated();
    const refunds = d(summary.merchandiseReturnsAndRefunds).negated();
    const netMerch = d(summary.netMerchandiseSales);
    const cogs = d(summary.cogs).negated();
    const grossProfit = d(summary.merchandiseGrossProfit);
    const deliveryIncome = d(summary.deliveryFeeIncome);
    const opex = d(summary.operatingExpenses.totalOperatingExpenses).negated();
    const ebit = d(summary.operatingProfitEbit);
    const nonOpAndTax = d(summary.otherNonOperatingIncome)
      .minus(d(summary.financeCosts))
      .minus(d(summary.illustrativeTaxProvisions));
    const npat = d(summary.netProfitAfterTax);

    const makeBridgeStep = (
      key: string,
      label: string,
      startDec: ReturnType<typeof d>,
      deltaDec: ReturnType<typeof d>
    ): WaterfallDatum => {
      const endDec = startDec.plus(deltaDec);
      const low = startDec.lte(endDec) ? startDec : endDec;
      const high = startDec.gte(endDec) ? startDec : endDec;
      return {
        key,
        label,
        kind: deltaDec.gte(ZERO) ? "add" : "deduct",
        range: [low.toNumber(), high.toNumber()],
        exactDelta: deltaDec.toFixed(2),
        runningAfter: endDec.toFixed(2),
        barColor: deltaDec.gte(ZERO)
          ? MONARCH_CHART_COLORS.emeraldSoft
          : MONARCH_CHART_COLORS.coral,
      };
    };

    const makeTotalBar = (
      key: string,
      label: string,
      totalDec: ReturnType<typeof d>,
      barColor: string
    ): WaterfallDatum => {
      const low = totalDec.gte(ZERO) ? 0 : totalDec.toNumber();
      const high = totalDec.gte(ZERO) ? totalDec.toNumber() : 0;
      return {
        key,
        label,
        kind: "total",
        range: [low, high],
        exactDelta: totalDec.toFixed(2),
        runningAfter: totalDec.toFixed(2),
        barColor,
      };
    };

    const netAfterRefundsBase = gross.plus(discounts);
    const gpPlusDelivery = grossProfit.plus(deliveryIncome);

    return [
      makeTotalBar("gross", "Gross Sales", gross, MONARCH_CHART_COLORS.blue),
      makeBridgeStep("discounts", "Discounts", gross, discounts),
      makeBridgeStep("refunds", "Refunds", netAfterRefundsBase, refunds),
      makeTotalBar("net", "Net Sales", netMerch, MONARCH_CHART_COLORS.slate),
      makeBridgeStep("cogs", "COGS", netMerch, cogs),
      makeBridgeStep("deliv", "+Delivery", grossProfit, deliveryIncome),
      makeBridgeStep("opex", "OpEx", gpPlusDelivery, opex),
      makeTotalBar(
        "ebit",
        "EBIT",
        ebit,
        ebit.gte(ZERO) ? MONARCH_CHART_COLORS.emerald : MONARCH_CHART_COLORS.coral
      ),
      makeBridgeStep("tax_fin", "Fin/Tax", ebit, nonOpAndTax),
      makeTotalBar(
        "npat",
        "NPAT",
        npat,
        npat.gte(ZERO) ? MONARCH_CHART_COLORS.emeraldSoft : MONARCH_CHART_COLORS.coral
      ),
    ];
  }, [summary]);

  const hasNegatives = steps.some((s) => s.range[0] < 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs bg-[#60a5fa]" aria-hidden="true" />
          Gross / Net Totals
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs bg-[#f87171]" aria-hidden="true" />
          Deductions (Discounts, Refunds, COGS, OpEx, Tax)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs bg-[#10b981]" aria-hidden="true" />
          Delivery Income &amp; Profit Tiers
        </span>
      </div>

      <div
        className="h-[310px] w-full"
        role="img"
        aria-label="Gross-to-Net and Operating Profit waterfall chart"
      >
        {!mounted ? (
          <Skeleton className="h-full w-full" />
        ) : (
          <ResponsiveContainer width="100%" height={310}>
            <BarChart
              data={steps}
              margin={{ top: 10, right: 8, left: 4, bottom: 4 }}
            >
              <CartesianGrid
                stroke={MONARCH_CHART_COLORS.grid}
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
                tickLine={false}
                interval={0}
                angle={-25}
                textAnchor="end"
                height={52}
              />
              <YAxis
                tickFormatter={(val: number) => formatCompactNGN(String(val))}
                tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
                axisLine={false}
                tickLine={false}
                width={66}
              />
              <Tooltip
                content={<WaterfallTooltip />}
                cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
              />
              {hasNegatives ? (
                <ReferenceLine y={0} stroke={MONARCH_CHART_COLORS.axis} strokeDasharray="2 2" />
              ) : null}
              <Bar
                dataKey="range"
                radius={[3, 3, 3, 3]}
                maxBarSize={32}
                isAnimationActive={false}
              >
                {steps.map((step) => (
                  <Cell key={step.key} fill={step.barColor} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
