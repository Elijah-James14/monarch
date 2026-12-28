"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAccountingNGN, formatCompactNGN } from "@/components/finance/money";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MONARCH_CHART_COLORS,
  useChartMounted,
} from "@/components/charts/chart-theme";
import { d } from "@/lib/finance/precision";

export interface HorizontalBarItem {
  key: string;
  label: string;
  value: string;
  secondaryMeta?: string;
  tone?: "emerald" | "blue" | "coral" | "slate" | "amber";
}

export interface RankedHorizontalBarChartProps {
  data: HorizontalBarItem[];
  valueFormat?: "currency" | "multiplier" | "percent" | "integer";
  valueLabel: string;
  ariaLabel: string;
  height?: number;
}

const TONE_COLORS: Record<NonNullable<HorizontalBarItem["tone"]>, string> = {
  emerald: MONARCH_CHART_COLORS.emerald,
  blue: MONARCH_CHART_COLORS.blue,
  coral: MONARCH_CHART_COLORS.coral,
  slate: MONARCH_CHART_COLORS.slate,
  amber: MONARCH_CHART_COLORS.amber,
};

interface ParsedBarItem extends HorizontalBarItem {
  numValue: number;
  fill: string;
}

function formatAxisTick(val: number, fmt: RankedHorizontalBarChartProps["valueFormat"]) {
  if (fmt === "multiplier") return `${val.toFixed(1)}x`;
  if (fmt === "percent") return `${val.toFixed(0)}%`;
  if (fmt === "integer") return val.toLocaleString("en-NG");
  return formatCompactNGN(String(val));
}

function formatTooltipVal(val: string, fmt: RankedHorizontalBarChartProps["valueFormat"]) {
  if (fmt === "multiplier") return `${d(val).toFixed(2)}x`;
  if (fmt === "percent") return `${d(val).toFixed(2)}%`;
  if (fmt === "integer") return Number(val).toLocaleString("en-NG");
  return formatAccountingNGN(val);
}

function HorizontalBarTooltip({
  active,
  payload,
  valueFormat,
  valueLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: ParsedBarItem }>;
  valueFormat: RankedHorizontalBarChartProps["valueFormat"];
  valueLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[210px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-1.5 font-semibold text-ink">{item.label}</div>
      <div className="flex items-center justify-between gap-4 text-ink-secondary">
        <span>{valueLabel}</span>
        <span className="font-numeric font-semibold text-ink">
          {formatTooltipVal(item.value, valueFormat)}
        </span>
      </div>
      {item.secondaryMeta ? (
        <p className="mt-1.5 border-t border-border/70 pt-1 text-ink-muted">
          {item.secondaryMeta}
        </p>
      ) : null}
    </div>
  );
}

export function RankedHorizontalBarChart({
  data,
  valueFormat = "currency",
  valueLabel,
  ariaLabel,
  height,
}: RankedHorizontalBarChartProps) {
  const mounted = useChartMounted();

  const parsed: ParsedBarItem[] = React.useMemo(
    () =>
      data.map((item, idx) => {
        const num = d(item.value).toNumber();
        const defaultTone =
          num < 0 ? "coral" : idx === 0 ? "emerald" : "blue";
        const tone = item.tone ?? defaultTone;
        return {
          ...item,
          numValue: num,
          fill: TONE_COLORS[tone],
        };
      }),
    [data]
  );

  const computedHeight = height ?? Math.max(220, parsed.length * 38 + 32);

  if (parsed.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed border-border bg-surface-subtle text-xs text-ink-muted">
        No comparison data available for this selection.
      </div>
    );
  }

  return (
    <div style={{ height: computedHeight }} className="w-full" role="img" aria-label={ariaLabel}>
      {!mounted ? (
        <Skeleton className="h-full w-full" />
      ) : (
        <ResponsiveContainer width="100%" height={computedHeight}>
          <BarChart
            data={parsed}
            layout="vertical"
            margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
          >
            <CartesianGrid
              stroke={MONARCH_CHART_COLORS.grid}
              strokeDasharray="3 3"
              horizontal={false}
            />
            <XAxis
              type="number"
              tickFormatter={(v: number) => formatAxisTick(v, valueFormat)}
              tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
              axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={118}
              tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
              content={
                <HorizontalBarTooltip valueFormat={valueFormat} valueLabel={valueLabel} />
              }
            />
            <Bar dataKey="numValue" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
              {parsed.map((item) => (
                <Cell key={item.key} fill={item.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
