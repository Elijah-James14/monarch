import { createHash } from "node:crypto";

/**
 * Deterministic 32-bit PRNG (Mulberry32) seeded from a string key.
 * Ensures identical synthetic data across machines and repeated runs.
 */
export class DeterministicRng {
  private state: number;

  constructor(seedKey: string) {
    const hash = createHash("sha256").update(seedKey).digest();
    this.state = hash.readUInt32BE(0) >>> 0;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** Returns true with given probability p in [0, 1]. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Picks one item uniformly from a non-empty readonly array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error("Cannot pick from empty array");
    }
    return items[this.int(0, items.length - 1)]!;
  }

  /** Picks one item using positive weights. */
  weightedPick<T>(items: readonly { value: T; weight: number }[]): T {
    const total = items.reduce((acc, item) => acc + item.weight, 0);
    let r = this.next() * total;
    for (const item of items) {
      r -= item.weight;
      if (r <= 0) return item.value;
    }
    return items[items.length - 1]!.value;
  }
}

/**
 * Generates a deterministic RFC-4122 v4-formatted UUID from a namespace and index/key.
 */
export function deterministicUuid(namespace: string, key: string | number): string {
  const bytes = createHash("sha256").update(`${namespace}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Parses YYYY-MM-DD as UTC midnight Date for pure calendar arithmetic. */
export function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(dateStr: string, deltaDays: number): string {
  const dt = parseIsoDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt);
}

export function listDatesInclusive(startStr: string, endStr: string): string[] {
  const dates: string[] = [];
  let current = startStr;
  while (current <= endStr) {
    dates.push(current);
    current = addDaysIso(current, 1);
  }
  return dates;
}

export function listMonthsInRange(startStr: string, endStr: string): string[] {
  const months: string[] = [];
  let [y, m] = startStr.split("-").map(Number) as [number, number];
  const [endY, endM] = endStr.split("-").map(Number) as [number, number];
  while (y < endY || (y === endY && m <= endM)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function monthLastDay(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number) as [number, number];
  const dt = new Date(Date.UTC(y, m, 0));
  return formatIsoDate(dt);
}

/**
 * Formats an Africa/Lagos (WAT, UTC+1) local date & time as an ISO-8601 offset string
 * so Postgres TIMESTAMPTZ and WAT reporting date always match identically.
 */
export function formatWatTimestamp(dateStr: string, hour: number, minute: number, second: number): string {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const ss = String(second).padStart(2, "0");
  return `${dateStr}T${hh}:${mm}:${ss}+01:00`;
}
