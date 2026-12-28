import * as React from "react";

export const MONARCH_CHART_COLORS = {
  grid: "#1f2835",
  axis: "#94a3b8",
  axisLine: "#344254",
  cursor: "#1b2430",
  emerald: "#10b981",
  emeraldSoft: "#34d399",
  emeraldFill: "#059669",
  blue: "#60a5fa",
  slate: "#64748b",
  amber: "#fbbf24",
  coral: "#f87171",
  bronze: "#d6ad78",
} as const;

export const MONARCH_CATEGORICAL_PALETTE = [
  "#10b981", // Emerald primary
  "#60a5fa", // Steel Blue
  "#d6ad78", // Champagne Bronze
  "#a78bfa", // Muted Indigo/Violet
  "#38bdf8", // Sky Teal
  "#fbbf24", // Amber
  "#94a3b8", // Slate
] as const;

function emptySubscribe() {
  return () => {};
}

/** Hydration-safe client mount check for Recharts containers without SSR dimension warnings. */
export function useChartMounted(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}
