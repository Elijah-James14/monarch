"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CalendarRange, GitCompareArrows, Layers3, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  buildModuleHref,
  COMPARE_MODE_OPTIONS,
  GRANULARITY_OPTIONS,
  PERIOD_PRESET_OPTIONS,
  resolveDefaultGranularityForPreset,
  type ParsedOverviewParams,
} from "@/lib/dashboard/overview-params";
import {
  resolveReportingPeriod,
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
  type TimeGranularity,
} from "@/lib/finance/period";
import { cn } from "@/lib/utils";

export interface PeriodControlBarProps {
  basePath?: string;
  preservedParams?: Record<string, string | undefined>;
  showGranularity?: boolean;
  showComparison?: boolean;
  period: ResolvedReportingPeriod;
  parsedParams: ParsedOverviewParams;
  bounds: {
    earliestDate: string;
    asOfDate: string;
  };
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
}

export function PeriodControlBar({
  basePath = "/dashboard",
  preservedParams,
  showGranularity = true,
  showComparison = true,
  period,
  parsedParams,
  bounds,
  comparisonCapabilities,
}: PeriodControlBarProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();

  const [showCustomForm, setShowCustomForm] = React.useState(
    parsedParams.preset === "custom"
  );
  const [customStart, setCustomStart] = React.useState(
    parsedParams.startDate ?? period.startDate
  );
  const [customEnd, setCustomEnd] = React.useState(
    parsedParams.endDate ?? period.endDate
  );
  const [customError, setCustomError] = React.useState<string | null>(null);

  const navigateWith = (next: {
    preset: PeriodPreset;
    granularity?: TimeGranularity;
    compareMode: CompareMode;
    startDate?: string;
    endDate?: string;
  }) => {
    const href = buildModuleHref({
      ...next,
      basePath,
      extraParams: preservedParams,
    });
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const handlePresetClick = (nextPreset: PeriodPreset) => {
    setCustomError(null);
    if (nextPreset === "custom") {
      setShowCustomForm((prev) => !prev);
      return;
    }
    setShowCustomForm(false);
    const nextCompare =
      parsedParams.compareMode === "yoy" &&
      !resolveReportingPeriod({
        bounds,
        preset: nextPreset,
        compareMode: "yoy",
      }).comparison.available
        ? "pop"
        : parsedParams.compareMode;
    navigateWith({
      preset: nextPreset,
      granularity:
        parsedParams.granularitySource === "explicit"
          ? parsedParams.granularity
          : undefined,
      compareMode: nextCompare,
    });
  };

  const handleGranularityAutoClick = () => {
    setCustomError(null);
    navigateWith({
      preset: parsedParams.preset,
      granularity: undefined,
      compareMode: parsedParams.compareMode,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
    });
  };

  const handleGranularityClick = (nextGran: TimeGranularity) => {
    setCustomError(null);
    navigateWith({
      preset: parsedParams.preset,
      granularity: nextGran,
      compareMode: parsedParams.compareMode,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
    });
  };

  const handleCompareClick = (nextCompare: CompareMode) => {
    setCustomError(null);
    if (nextCompare === "yoy" && !comparisonCapabilities.yoyAvailable) {
      return;
    }
    navigateWith({
      preset: parsedParams.preset,
      granularity:
        parsedParams.granularitySource === "explicit"
          ? parsedParams.granularity
          : undefined,
      compareMode: nextCompare,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
    });
  };

  const handleCustomSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!customStart || !customEnd) {
      setCustomError("Select both start and end dates within the 24-month dataset.");
      return;
    }
    setCustomError(null);
    const orderedStart = customStart <= customEnd ? customStart : customEnd;
    const orderedEnd = customStart <= customEnd ? customEnd : customStart;
    navigateWith({
      preset: "custom",
      granularity:
        parsedParams.granularitySource === "explicit"
          ? parsedParams.granularity
          : undefined,
      compareMode: parsedParams.compareMode,
      startDate: orderedStart,
      endDate: orderedEnd,
    });
  };

  return (
    <Card className="bg-surface print:hidden" aria-label="Reporting period controls">
      <CardContent className="space-y-4 py-4">
        {/* Top Control Row: Period Presets */}
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              <CalendarRange className="size-3.5 text-brand" aria-hidden="true" />
              <span>Reporting Period</span>
            </div>
            <div
              role="group"
              aria-label="Period presets"
              className="flex flex-wrap items-center gap-1.5"
            >
              {PERIOD_PRESET_OPTIONS.map((opt) => {
                const isActive = parsedParams.preset === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    aria-expanded={opt.value === "custom" ? showCustomForm : undefined}
                    disabled={isPending}
                    onClick={() => handlePresetClick(opt.value)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-md border px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60 lg:min-h-9",
                      isActive
                        ? "border-brand bg-brand font-semibold text-brand-ink shadow-xs"
                        : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    )}
                  >
                    <span className="sm:hidden">{opt.shortLabel}</span>
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Granularity & Comparison */}
          {showGranularity || showComparison ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
              {showGranularity ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    <Layers3 className="size-3.5 text-ink-muted" aria-hidden="true" />
                    <span>Granularity</span>
                  </div>
                  <div
                    role="group"
                    aria-label="Time granularity"
                    className="flex flex-wrap items-center gap-1"
                  >
                    <button
                      type="button"
                      aria-pressed={parsedParams.granularitySource === "auto"}
                      disabled={isPending}
                      title={`Reset granularity to preset default (${resolveDefaultGranularityForPreset(
                        parsedParams.preset,
                        period.startDate,
                        period.endDate
                      )})`}
                      onClick={handleGranularityAutoClick}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60 lg:min-h-9",
                        parsedParams.granularitySource === "auto"
                          ? "border-brand-border bg-brand-subtle text-brand-ink-subtle shadow-xs"
                          : "border-border-control bg-surface-subtle text-ink-muted hover:bg-surface-muted hover:text-ink"
                      )}
                    >
                      Auto
                    </button>
                    {GRANULARITY_OPTIONS.map((opt) => {
                      const isActive = period.granularity === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={isActive}
                          disabled={isPending}
                          onClick={() => handleGranularityClick(opt.value)}
                          className={cn(
                            "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60 lg:min-h-9",
                            isActive
                              ? "border-brand bg-brand font-semibold text-brand-ink shadow-xs"
                              : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {showComparison ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    <GitCompareArrows className="size-3.5 text-ink-muted" aria-hidden="true" />
                    <span>Comparison</span>
                  </div>
                  <div
                    role="group"
                    aria-label="Comparison baseline"
                    className="flex flex-wrap items-center gap-1"
                  >
                    {COMPARE_MODE_OPTIONS.map((opt) => {
                      const isYoyBlocked =
                        opt.value === "yoy" && !comparisonCapabilities.yoyAvailable;
                      const isActive = isYoyBlocked
                        ? false
                        : period.comparison.mode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={isActive}
                          disabled={isPending || isYoyBlocked}
                          title={
                            isYoyBlocked
                              ? comparisonCapabilities.yoyUnavailableReason ??
                                "Requires 12+ months prior baseline"
                              : opt.label
                          }
                          onClick={() => handleCompareClick(opt.value)}
                          className={cn(
                            "inline-flex min-h-11 items-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9",
                            isActive
                              ? "border-brand bg-brand font-semibold text-brand-ink shadow-xs"
                              : "border-border-control bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink"
                          )}
                        >
                          {opt.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Custom Date Range Drawer */}
        {showCustomForm ? (
          <form
            onSubmit={handleCustomSubmit}
            className="flex flex-col gap-3 rounded-md border border-border bg-surface-subtle p-3 sm:flex-row sm:flex-wrap sm:items-end"
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="overview-custom-start"
                className="text-xs font-medium text-ink-secondary"
              >
                Start Date (WAT)
              </label>
              <input
                id="overview-custom-start"
                type="date"
                value={customStart}
                min={bounds.earliestDate}
                max={bounds.asOfDate}
                onChange={(e) => setCustomStart(e.target.value)}
                className="font-numeric min-h-11 rounded-md border border-border-control bg-surface px-3 py-1.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9 lg:text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="overview-custom-end"
                className="text-xs font-medium text-ink-secondary"
              >
                End Date (WAT)
              </label>
              <input
                id="overview-custom-end"
                type="date"
                value={customEnd}
                min={bounds.earliestDate}
                max={bounds.asOfDate}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="font-numeric min-h-11 rounded-md border border-border-control bg-surface px-3 py-1.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9 lg:text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" loading={isPending}>
                Apply range
              </Button>
              {parsedParams.preset !== "custom" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCustomForm(false)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
            {customError ? (
              <p role="alert" className="w-full text-xs font-medium text-negative">
                {customError}
              </p>
            ) : null}
          </form>
        ) : null}

        {/* Active Window Summary & Disclosures */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-3 text-xs text-ink-secondary">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span>
              Active Window:{" "}
              <strong className="font-numeric font-semibold text-ink">
                {period.startDate} to {period.endDate}
              </strong>{" "}
              <span className="font-numeric text-ink-muted">
                ({period.dayCount} day{period.dayCount === 1 ? "" : "s"})
              </span>
            </span>

            <span aria-hidden="true" className="text-border-strong">
              |
            </span>

            <span>
              Baseline:{" "}
              {period.comparison.available ? (
                <strong className="font-medium text-ink">
                  {period.comparison.label}
                </strong>
              ) : (
                <span className="text-ink-muted">
                  {period.comparison.unavailableReason ?? period.comparison.label}
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPending ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"
              >
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Updating ledger
              </span>
            ) : null}

            {period.isIncompletePeriod ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="warning">
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  Incomplete Period
                </Badge>
                {period.incompleteReason ? (
                  <span className="max-w-[65ch] text-xs font-medium text-warning">
                    {period.incompleteReason}
                  </span>
                ) : null}
              </div>
            ) : null}

            {period.comparison.isEquivalentElapsedSpan ? (
              <Badge variant="info">
                Equivalent elapsed-day comparison
              </Badge>
            ) : null}

            {!comparisonCapabilities.yoyAvailable && period.comparison.mode !== "yoy" ? (
              <span className="text-ink-muted">
                YoY disabled ({comparisonCapabilities.yoyUnavailableReason})
              </span>
            ) : null}
          </div>
        </div>

        {parsedParams.paramNotices.length > 0 || period.wasClamped ? (
          <div
            role="status"
            className="rounded-md border border-info-border bg-info-bg/70 px-3 py-2 text-xs text-info"
          >
            {parsedParams.paramNotices.join(" ")}
            {period.wasClamped &&
            !parsedParams.paramNotices.some((n) => n.includes("clamped"))
              ? ` Reporting dates were clamped inside ${bounds.earliestDate} to ${bounds.asOfDate}.`
              : ""}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
