"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputControl, SelectControl } from "@/components/ui/controls";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  buildModuleHref,
  COMPARE_MODE_OPTIONS,
  PERIOD_PRESET_OPTIONS,
} from "@/lib/dashboard/overview-params";
import {
  resolveReportingPeriod,
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
} from "@/lib/finance/period";
import type { AnalystWorkspaceData } from "@/lib/analyst/get-analyst-data";
import { cn } from "@/lib/utils";

export interface ThreadSummaryItem {
  id: string;
  title: string;
  turnCount: number;
}

export interface AnalystContextControlsProps {
  data: AnalystWorkspaceData;
  period: ResolvedReportingPeriod | null;
  bounds: { earliestDate: string; asOfDate: string };
  threads: readonly ThreadSummaryItem[];
  activeThreadId: string;
  hasActiveTurns: boolean;
  isSubmitting: boolean;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  onSelectThread: (threadId: string) => void;
  onNewConversation: () => void;
  onClearThread: () => void;
}

export function AnalystContextControls({
  data,
  period,
  bounds,
  threads,
  activeThreadId,
  hasActiveTurns,
  isSubmitting,
  drawerOpen,
  onDrawerOpenChange,
  onSelectThread,
  onNewConversation,
  onClearThread,
}: AnalystContextControlsProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const { params, comparisonCapabilities, overview, snapshotStatus, snapshotError, runtime, tools, safeguards } = data;

  const [showCustomDates, setShowCustomDates] = React.useState(params.preset === "custom");
  const [customStart, setCustomStart] = React.useState(
    params.startDate ?? period?.startDate ?? bounds.earliestDate
  );
  const [customEnd, setCustomEnd] = React.useState(
    params.endDate ?? period?.endDate ?? bounds.asOfDate
  );

  const navigateWith = (next: {
    preset: PeriodPreset;
    compareMode: CompareMode;
    startDate?: string;
    endDate?: string;
  }) => {
    const href = buildModuleHref({
      basePath: "/analyst",
      preset: next.preset,
      granularity:
        params.granularitySource === "explicit" ? params.granularity : undefined,
      compareMode: next.compareMode,
      startDate: next.startDate,
      endDate: next.endDate,
    });
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const handlePresetChange = (nextPreset: PeriodPreset) => {
    if (nextPreset === "custom") {
      setShowCustomDates(true);
      return;
    }
    setShowCustomDates(false);
    const nextCompare =
      params.compareMode === "yoy" &&
      !resolveReportingPeriod({
        bounds,
        preset: nextPreset,
        compareMode: "yoy",
      }).comparison.available
        ? "pop"
        : params.compareMode;
    navigateWith({ preset: nextPreset, compareMode: nextCompare });
  };

  const handleCompareChange = (nextCompare: CompareMode) => {
    if (nextCompare === "yoy" && !comparisonCapabilities.yoyAvailable) return;
    navigateWith({
      preset: params.preset,
      compareMode: nextCompare,
      startDate: params.preset === "custom" ? period?.startDate : undefined,
      endDate: params.preset === "custom" ? period?.endDate : undefined,
    });
  };

  const handleCustomSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!customStart || !customEnd) return;
    const orderedStart = customStart <= customEnd ? customStart : customEnd;
    const orderedEnd = customStart <= customEnd ? customEnd : customStart;
    navigateWith({
      preset: "custom",
      compareMode: params.compareMode,
      startDate: orderedStart,
      endDate: orderedEnd,
    });
  };

  const topRiskSignals = overview ? overview.riskSignals.slice(0, 3) : [];
  const missingCount = runtime.capabilityChecklist.filter((c) => c.status === "missing").length;

  return (
    <div className="space-y-2.5 border-b border-border/75 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Compact Period & Comparison Selectors */}
        <div className="flex flex-wrap items-center gap-2">
          <SelectControl
            aria-label="Reporting period"
            value={showCustomDates ? "custom" : params.preset}
            disabled={isPending}
            onChange={(e) => handlePresetChange(e.target.value as PeriodPreset)}
            className="w-auto min-w-[165px]"
          >
            {PERIOD_PRESET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SelectControl>

          <SelectControl
            aria-label="Comparison baseline"
            value={period?.comparison.mode ?? params.compareMode}
            disabled={isPending}
            onChange={(e) => handleCompareChange(e.target.value as CompareMode)}
            className="w-auto"
          >
            {COMPARE_MODE_OPTIONS.map((opt) => {
              const disabled = opt.value === "yoy" && !comparisonCapabilities.yoyAvailable;
              return (
                <option key={opt.value} value={opt.value} disabled={disabled}>
                  {opt.shortLabel}
                </option>
              );
            })}
          </SelectControl>

          {period ? (
            <span className="hidden font-numeric text-xs text-ink-muted sm:inline">
              {period.startDate} – {period.endDate}
            </span>
          ) : null}
        </div>

        {/* Minimal Thread & Snapshot Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {threads.length > 1 ? (
            <SelectControl
              aria-label="Switch conversation thread"
              value={activeThreadId}
              onChange={(e) => onSelectThread(e.target.value)}
              className="w-auto max-w-[170px]"
            >
              {threads.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.turnCount})
                </option>
              ))}
            </SelectControl>
          ) : null}

          {hasActiveTurns ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onNewConversation}
                disabled={isSubmitting}
              >
                <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                <span>New chat</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearThread}
                disabled={isSubmitting}
                aria-label="Clear active conversation"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Clear</span>
              </Button>
            </>
          ) : null}

          <Sheet open={drawerOpen} onOpenChange={onDrawerOpenChange}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <SlidersHorizontal className="size-3.5 text-brand" aria-hidden="true" />
                <span>Snapshot &amp; Sources</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" size="md" closeLabel="Close snapshot and sources panel">
              <SheetHeader>
                <SheetTitle>Snapshot &amp; Grounding Sources</SheetTitle>
                <SheetDescription>
                  Verified PostgreSQL ledger figures, read-only tool contract, and AI runtime readiness.
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-xs">
                {/* Deterministic Source Snapshot */}
                <section aria-label="Deterministic Source Snapshot" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                      <Database className="size-4 text-brand" aria-hidden="true" />
                      Deterministic Source Snapshot
                    </h3>
                    <Badge variant={snapshotStatus === "ready" ? "positive" : "warning"}>
                      {snapshotStatus === "ready" ? "Live Figures" : "Offline"}
                    </Badge>
                  </div>

                  {snapshotStatus === "ready" && overview ? (
                    <>
                      <p className="font-numeric text-ink-muted">
                        Window: {overview.period.startDate} to {overview.period.endDate} (NGN Ex-VAT)
                      </p>
                      <dl className="divide-y divide-border/75 rounded-md border border-border bg-surface-subtle/40 px-3.5">
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-ink-secondary">Net Merchandise Sales</dt>
                          <dd className="font-numeric font-semibold text-ink">
                            <Money value={overview.kpis.netMerchandiseSales.current} />
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-ink-secondary">
                            Gross Profit ({overview.kpis.merchandiseGrossMarginPct.currentPct}%)
                          </dt>
                          <dd className="font-numeric font-semibold text-ink">
                            <Money value={overview.kpis.merchandiseGrossProfit.current} />
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-ink-secondary">Operating Profit (EBIT)</dt>
                          <dd className="flex items-center gap-2 font-numeric font-semibold text-ink">
                            <Money
                              value={overview.kpis.operatingProfitEbit.current}
                              emphasizeNegative
                            />
                            {overview.kpis.operatingProfitEbit.deltaPct !== null ? (
                              <VarianceBadge
                                valuePct={overview.kpis.operatingProfitEbit.deltaPct}
                                direction="positive-good"
                              />
                            ) : null}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-ink-secondary">Net Profit After Tax</dt>
                          <dd className="font-numeric font-semibold text-positive">
                            <Money value={overview.kpis.netProfitAfterTax.current} emphasizeNegative />
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-ink-secondary">Inventory Valuation (MWAC)</dt>
                          <dd className="font-numeric font-medium text-ink">
                            <Money value={overview.kpis.inventoryAssetValuation.current} />
                          </dd>
                        </div>
                      </dl>

                      {topRiskSignals.length > 0 ? (
                        <div className="space-y-2 pt-1">
                          <p className="flex items-center gap-1.5 font-semibold text-ink">
                            <AlertTriangle className="size-3.5 text-warning" aria-hidden="true" />
                            Top Active Risk Signals
                          </p>
                          <ul className="space-y-1.5">
                            {topRiskSignals.map((sig) => (
                              <li
                                key={sig.id}
                                className="rounded border border-border/80 bg-surface-subtle/50 px-3 py-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-ink">{sig.title}</span>
                                  <Badge
                                    variant={
                                      sig.severity === "high"
                                        ? "negative"
                                        : sig.severity === "medium"
                                          ? "warning"
                                          : "info"
                                    }
                                  >
                                    {sig.severity}
                                  </Badge>
                                </div>
                                <p className="mt-0.5 text-ink-muted">{sig.affectedEntityLabel}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="rounded-md border border-warning-border bg-warning-bg/35 p-3 text-ink-secondary">
                      <p className="font-semibold text-ink">Live ledger telemetry unreachable</p>
                      <p className="mt-1">{snapshotError}</p>
                    </div>
                  )}
                </section>

                {/* AI Readiness & Missing Backend Integration */}
                <section aria-label="AI Readiness Checklist" className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">AI Integration Status</h3>
                    <Badge variant={runtime.geminiRuntimeImplemented ? "positive" : "bronze"}>
                      {runtime.capabilityChecklist.length - missingCount}/
                      {runtime.capabilityChecklist.length} Ready
                    </Badge>
                  </div>
                  <p className="leading-relaxed text-ink-muted">
                    {runtime.standbyReason}{" "}
                    {runtime.geminiRuntimeImplemented
                      ? "Conversation history is isolated per signed HttpOnly session cookie and persisted server-side in PostgreSQL."
                      : "Conversation history stays in browser memory while server AI credentials are inactive."}
                  </p>
                  <ul className="space-y-2">
                    {runtime.capabilityChecklist.map((item) => (
                      <li
                        key={item.id}
                        className="rounded border border-border/80 bg-surface-subtle/40 px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                            <CheckCircle2
                              className={cn(
                                "size-3.5 shrink-0",
                                item.status === "ready" ? "text-positive" : "text-warning"
                              )}
                              aria-hidden="true"
                            />
                            {item.component}
                          </span>
                          <Badge variant={item.status === "ready" ? "positive" : "warning"}>
                            {item.status === "ready" ? "Ready" : "Missing"}
                          </Badge>
                        </div>
                        <p className="mt-1 pl-5 leading-relaxed text-ink-muted">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Authorized Read-Only Tools & Safeguards */}
                <section aria-label="Authorized Read-Only Tools" className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">Validated Read-Only Tools</h3>
                    <Badge variant="outline">
                      <Lock className="size-3" aria-hidden="true" />
                      Server Only
                    </Badge>
                  </div>
                  <ul className="space-y-1.5">
                    {tools.map((tool) => (
                      <li
                        key={tool.name}
                        className="rounded border border-border/75 bg-surface-subtle/40 px-3 py-2"
                      >
                        <p className="font-mono font-medium text-brand">{tool.name}</p>
                        <p className="mt-0.5 text-ink-muted">{tool.purpose}</p>
                      </li>
                    ))}
                  </ul>
                  <dl className="grid grid-cols-2 gap-3 rounded border border-border/75 bg-surface-subtle/40 px-3 py-2.5">
                    <div>
                      <dt className="text-ink-muted">Session Quota</dt>
                      <dd className="mt-0.5 font-numeric font-medium text-ink">
                        {safeguards.perSessionHourlyLimit}/hr · {safeguards.perSessionDailyLimit}/day
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">IP Quota</dt>
                      <dd className="mt-0.5 font-numeric font-medium text-ink">
                        {safeguards.perIpHourlyLimit}/hr · {safeguards.perIpDailyLimit}/day
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* Inline Custom Range Picker only when Custom is active */}
      {showCustomDates ? (
        <form
          onSubmit={handleCustomSubmit}
          className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-surface-subtle/55 px-3 py-2.5"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="analyst-custom-start" className="text-xs text-ink-muted">
              Start (WAT)
            </label>
            <InputControl
              id="analyst-custom-start"
              type="date"
              value={customStart}
              min={bounds.earliestDate}
              max={bounds.asOfDate}
              onChange={(e) => setCustomStart(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="analyst-custom-end" className="text-xs text-ink-muted">
              End (WAT)
            </label>
            <InputControl
              id="analyst-custom-end"
              type="date"
              value={customEnd}
              min={bounds.earliestDate}
              max={bounds.asOfDate}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" loading={isPending}>
            Apply range
          </Button>
        </form>
      ) : null}
    </div>
  );
}
