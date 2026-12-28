"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatAccountingNGN, formatCompactNGN } from "@/components/finance/money";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MONARCH_CATEGORICAL_PALETTE,
  useChartMounted,
} from "@/components/charts/chart-theme";
import { d } from "@/lib/finance/precision";

export interface DonutDatum {
  key: string;
  label: string;
  value: string;
  sharePct: string;
  secondaryLabel?: string;
}

export interface CompositionDonutChartProps {
  data: DonutDatum[];
  centerLabel: string;
  centerValue: string;
  valueFormat?: "currency" | "integer";
  ariaLabel: string;
}

interface ParsedDonutItem extends DonutDatum {
  numValue: number;
  color: string;
}

function DonutTooltip({
  active,
  payload,
  valueFormat,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: ParsedDonutItem }>;
  valueFormat: "currency" | "integer";
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[200px] rounded-md border border-border-strong bg-surface-elevated p-3 text-xs text-ink shadow-sm">
      <div className="mb-1.5 flex items-center gap-2 font-semibold text-ink">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: item.color }}
          aria-hidden="true"
        />
        <span>{item.label}</span>
      </div>
      <div className="flex items-center justify-between gap-4 text-ink-secondary">
        <span>Value</span>
        <span className="font-numeric font-semibold text-ink">
          {valueFormat === "currency"
            ? formatAccountingNGN(item.value)
            : Number(item.value).toLocaleString("en-NG")}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-ink-muted">
        <span>Share</span>
        <span className="font-numeric font-medium text-ink-secondary">
          {item.sharePct}%
        </span>
      </div>
    </div>
  );
}

export function CompositionDonutChart({
  data,
  centerLabel,
  centerValue,
  valueFormat = "currency",
  ariaLabel,
}: CompositionDonutChartProps) {
  const mounted = useChartMounted();

  const parsed: ParsedDonutItem[] = React.useMemo(
    () =>
      data
        .map((item, idx) => ({
          ...item,
          numValue: Math.max(0, d(item.value).toNumber()),
          color: MONARCH_CATEGORICAL_PALETTE[idx % MONARCH_CATEGORICAL_PALETTE.length]!,
        }))
        .filter((item) => item.numValue > 0),
    [data]
  );

  if (parsed.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed border-border bg-surface-subtle text-xs text-ink-muted">
        No positive values available to compose in this window.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        className="relative mx-auto h-[196px] w-full max-w-[260px]"
        role="img"
        aria-label={ariaLabel}
      >
        {!mounted ? (
          <Skeleton className="mx-auto size-44 rounded-full" />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={parsed}
                dataKey="numValue"
                nameKey="label"
                innerRadius={58}
                outerRadius={86}
                paddingAngle={2}
                stroke="#141b24"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {parsed.map((entry) => (
                  <Cell key={entry.key} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip content={<DonutTooltip valueFormat={valueFormat} />} />
            </PieChart>
          </ResponsiveContainer>
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="max-w-[100px] truncate text-xs font-medium text-ink-muted">
            {centerLabel}
          </span>
          <span className="font-numeric mt-0.5 text-sm font-semibold text-ink">
            {valueFormat === "currency"
              ? formatCompactNGN(centerValue)
              : Number(centerValue).toLocaleString("en-NG")}
          </span>
        </div>
      </div>

      <ul className="w-full space-y-2.5">
        {parsed.map((item) => (
          <li
            key={item.key}
            className="flex items-start justify-between gap-3 border-b border-border/60 pb-2 text-xs last:border-b-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <span
                className="mt-1 size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
                aria-hidden="true"
              />
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 leading-snug">
                <span className="font-medium text-ink">{item.label}</span>
                {item.secondaryLabel ? (
                  <span className="font-numeric text-ink-muted">
                    · {item.secondaryLabel}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-baseline gap-2.5 font-numeric">
              <span className="text-ink-secondary">
                {valueFormat === "currency"
                  ? formatCompactNGN(item.value)
                  : Number(item.value).toLocaleString("en-NG")}
              </span>
              <span className="w-12 text-right font-medium text-ink">
                {item.sharePct}%
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
