import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  d,
  formatNGN,
  MonetaryDecimal,
  round2,
  type DecimalInput,
} from "@/lib/finance/precision";
import { cn } from "@/lib/utils";

function normalizeSignedZero(value: ReturnType<typeof d>) {
  return value.isZero() ? d(0) : value;
}

/**
 * Formats NGN values cleanly into compact notation (K/M/B) for tight summary
 * KPI labels while keeping full decimal arithmetic inside MonetaryDecimal.
 */
export function formatCompactNGN(value: DecimalInput): string {
  const amount = normalizeSignedZero(round2(value));
  const abs = amount.abs();
  const sign = amount.isNegative() ? "-" : "";

  if (abs.lt("1000")) {
    return formatNGN(amount);
  }

  if (abs.lt("1000000")) {
    const thousands = abs
      .div("1000")
      .toDecimalPlaces(1, MonetaryDecimal.ROUND_HALF_UP);
    if (thousands.lt("1000")) {
      return `${sign}₦${thousands.toFixed(1)}K`;
    }
  }

  if (abs.lt("1000000000")) {
    const millions = abs
      .div("1000000")
      .toDecimalPlaces(2, MonetaryDecimal.ROUND_HALF_UP);
    if (millions.lt("1000")) {
      return `${sign}₦${millions.toFixed(2)}M`;
    }
  }

  const billions = abs
    .div("1000000000")
    .toDecimalPlaces(2, MonetaryDecimal.ROUND_HALF_UP);
  return `${sign}₦${billions.toFixed(2)}B`;
}

/** Formats signed NGN string in parentheses for accounting cost/refund presentation. */
export function formatAccountingNGN(value: DecimalInput): string {
  const rounded = normalizeSignedZero(round2(value));
  if (rounded.isNegative()) {
    return `(${formatNGN(rounded.abs())})`;
  }
  return formatNGN(rounded);
}

export interface MoneyProps {
  value: DecimalInput;
  compact?: boolean;
  accountingParens?: boolean;
  showPositiveSign?: boolean;
  emphasizeNegative?: boolean;
  className?: string;
}

/**
 * Presentation-boundary Naira amount component enforcing tabular numerals and
 * decimal-safe rounding via src/lib/finance/precision.ts.
 */
export function Money({
  value,
  compact = false,
  accountingParens = false,
  showPositiveSign = false,
  emphasizeNegative = true,
  className,
}: MoneyProps) {
  const rounded = normalizeSignedZero(round2(value));
  const exactText = accountingParens
    ? formatAccountingNGN(rounded)
    : formatNGN(rounded);

  let displayText = compact ? formatCompactNGN(rounded) : exactText;
  if (showPositiveSign && rounded.gt(0)) {
    displayText = `+${displayText}`;
  }

  return (
    <span
      title={compact ? exactText : undefined}
      aria-label={compact ? `${displayText} (${exactText})` : undefined}
      className={cn(
        "font-numeric whitespace-nowrap",
        emphasizeNegative && rounded.isNegative() && "text-negative",
        className
      )}
    >
      {displayText}
    </span>
  );
}

export interface VarianceBadgeProps {
  valuePct: DecimalInput;
  /** "positive-good" for sales/profit; "negative-good" for expenses/returns. */
  direction?: "positive-good" | "negative-good";
  label?: string;
  className?: string;
}

/**
 * Explicit variance pill combining directional icon, explicit +/- prefix,
 * and WCAG AA semantic coloring (never color alone).
 */
export function VarianceBadge({
  valuePct,
  direction = "positive-good",
  label,
  className,
}: VarianceBadgeProps) {
  const parsed = normalizeSignedZero(
    d(valuePct).toDecimalPlaces(1, MonetaryDecimal.ROUND_HALF_UP)
  );
  const isZero = parsed.isZero();
  const isPositive = parsed.gt(0);
  const isFavorable =
    isZero
      ? null
      : direction === "positive-good"
        ? isPositive
        : !isPositive;

  const variant =
    isFavorable === null ? "secondary" : isFavorable ? "positive" : "negative";

  const Icon = isZero ? Minus : isPositive ? ArrowUpRight : ArrowDownRight;
  const formattedPct = `${isPositive ? "+" : ""}${parsed.toFixed(1)}%`;

  return (
    <Badge
      variant={variant}
      className={cn("font-numeric gap-1", className)}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{formattedPct}</span>
      {label ? <span className="font-sans text-inherit">{label}</span> : null}
    </Badge>
  );
}
