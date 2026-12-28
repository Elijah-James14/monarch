import Decimal from "decimal.js";

/**
 * Centralized decimal arithmetic configuration:
 * - Precision: 28 significant digits
 * - Rounding mode: ROUND_HALF_UP (commercial retail rounding standard)
 */
export const MonetaryDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = Decimal.Value;

export const ZERO = new MonetaryDecimal(0);
export const ONE = new MonetaryDecimal(1);

/**
 * Converts a string, Decimal, or safe integer into a MonetaryDecimal.
 * Rejects NaN and non-finite numbers to prevent silent corruption.
 */
export function d(value: DecimalInput): Decimal {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new RangeError(`Non-finite numeric value passed to MonetaryDecimal: ${value}`);
  }
  const parsed = new MonetaryDecimal(value);
  if (!parsed.isFinite()) {
    throw new RangeError(`Invalid non-finite decimal value: ${String(value)}`);
  }
  return parsed;
}

export function sumDecimals(values: readonly DecimalInput[]): Decimal {
  return values.reduce<Decimal>((acc, item) => acc.plus(d(item)), ZERO);
}

/** Rounds to 2 decimal places (1 kobo) using ROUND_HALF_UP. */
export function round2(value: DecimalInput): Decimal {
  return d(value).toDecimalPlaces(2, MonetaryDecimal.ROUND_HALF_UP);
}

/** Rounds to 4 decimal places for Moving Weighted Average unit costs using ROUND_HALF_UP. */
export function round4(value: DecimalInput): Decimal {
  return d(value).toDecimalPlaces(4, MonetaryDecimal.ROUND_HALF_UP);
}

/** Formats exact 2-decimal string suitable for PostgreSQL NUMERIC(14,2). */
export function toMoneyString(value: DecimalInput): string {
  return round2(value).toFixed(2);
}

/** Formats exact 4-decimal string suitable for PostgreSQL NUMERIC(14,4). */
export function toUnitCostString(value: DecimalInput): string {
  return round4(value).toFixed(4);
}

/**
 * Computes percentage (numerator * 100 / denominator) rounded to 2 decimal places,
 * safely returning "0.00" when denominator is 0.
 */
export function pctOf(numerator: DecimalInput, denominator: DecimalInput): string {
  const den = d(denominator);
  if (den.isZero()) return "0.00";
  return round2(d(numerator).mul(100).div(den)).toFixed(2);
}

/** Formats NGN currency string strictly at the presentation boundary. */
export function formatNGN(value: DecimalInput): string {
  const rounded = round2(value);
  const sign = rounded.isNegative() ? "-" : "";
  const absStr = rounded.abs().toFixed(2);
  const [intPart = "0", decPart = "00"] = absStr.split(".");
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}₦${groupedInt}.${decPart}`;
}
