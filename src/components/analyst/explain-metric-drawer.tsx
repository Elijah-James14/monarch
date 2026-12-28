"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Money, VarianceBadge } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AnalystChatRequestSchema,
  type AnalystChatApiResponse,
} from "@/lib/analyst/analyst-contract";
import {
  consumeAnalystAiRequest,
  type AnalystStreamDraft,
} from "@/lib/analyst/stream-client";
import {
  buildAnalystContinueHref,
  type ExplainRequestDescriptor,
} from "@/lib/analyst/explain-descriptors";
import { cn } from "@/lib/utils";

interface ExplainDrawerContextValue {
  openExplain: (descriptor: ExplainRequestDescriptor) => void;
}

const ExplainDrawerContext = React.createContext<ExplainDrawerContextValue | null>(null);

function createExplainIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface DashboardExplainProviderProps {
  granularitySource?: "auto" | "explicit";
  children?: React.ReactNode;
}

export function DashboardExplainProvider({
  granularitySource = "auto",
  children,
}: DashboardExplainProviderProps) {
  const [open, setOpen] = React.useState(false);
  const [activeDescriptor, setActiveDescriptor] =
    React.useState<ExplainRequestDescriptor | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [streamDraft, setStreamDraft] = React.useState<AnalystStreamDraft | null>(null);
  const [response, setResponse] = React.useState<AnalystChatApiResponse | null>(null);
  const [requestError, setRequestError] = React.useState<string | null>(null);

  const cacheRef = React.useRef<Map<string, AnalystChatApiResponse>>(new Map());
  const abortRef = React.useRef<AbortController | null>(null);

  const runExplainRequest = React.useCallback(
    async (descriptor: ExplainRequestDescriptor, bypassCache = false) => {
      if (!bypassCache) {
        const memCached = cacheRef.current.get(descriptor.cacheKey);
        if (memCached && memCached.status === "completed") {
          setResponse({ ...memCached, cached: true });
          setStreamDraft(null);
          setRequestError(null);
          setLoading(false);
          return;
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setStreamDraft(null);
      setRequestError(null);
      setResponse(null);

      const parsed = AnalystChatRequestSchema.safeParse({
        message: descriptor.promptMessage,
        contextType: "explain_metric",
        idempotencyKey: createExplainIdempotencyKey(),
        explainTarget: {
          topic: descriptor.topic,
          metricKey: descriptor.metricKey,
          entityLabel: descriptor.entityLabel,
        },
        period: descriptor.period,
      });

      if (!parsed.success) {
        setLoading(false);
        setRequestError("Unable to validate contextual explanation request.");
        return;
      }

      try {
        const result = await consumeAnalystAiRequest({
          endpoint: "/api/ai/explain",
          body: parsed.data,
          signal: controller.signal,
          onDraftChange: (draft) => {
            setStreamDraft(draft);
          },
        });

        const body = result.payload;

        if (result.ok && body?.status === "completed") {
          cacheRef.current.set(descriptor.cacheKey, body);
          setResponse(body);
          setRequestError(null);
        } else {
          setResponse(body);
          setRequestError(
            body?.errorMessage ??
              `Explanation request returned HTTP ${result.httpStatus}. Verified ledger values remain visible below.`
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setRequestError("Explanation request was cancelled.");
        } else {
          setRequestError(
            "Network error while contacting /api/ai/explain. Open full AI Analyst or retry in a moment."
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setStreamDraft(null);
        setLoading(false);
      }
    },
    []
  );

  const openExplain = React.useCallback(
    (descriptor: ExplainRequestDescriptor) => {
      setActiveDescriptor(descriptor);
      setOpen(true);
      void runExplainRequest(descriptor, false);
    },
    [runExplainRequest]
  );

  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setStreamDraft(null);
      setLoading(false);
    }
  }, []);

  const contextValue = React.useMemo(
    () => ({ openExplain }),
    [openExplain]
  );

  const isCompleted = response?.status === "completed" && response.interpretation !== null;
  const structured = isCompleted ? response.structuredNarrative ?? null : null;
  const responseTier = structured?.responseTier ?? "concise";
  const directText =
    structured?.directAnswer ??
    response?.interpretation?.whatHappened ??
    null;
  const executiveText =
    responseTier !== "concise" && structured?.executiveSummary
      ? structured.executiveSummary
      : null;
  const distinctInterpretation =
    structured &&
    structured.interpretation.trim().length > 0 &&
    structured.interpretation.trim() !== (directText?.trim() ?? "") &&
    structured.interpretation.trim() !== (executiveText?.trim() ?? "")
      ? structured.interpretation.trim()
      : null;

  const baseDisclosures = response?.verifiedEvidence?.disclosures ?? [];
  const mergedDisclosures = [...baseDisclosures];
  for (const item of structured?.uncertaintiesAndLimitations ?? []) {
    if (item && !mergedDisclosures.includes(item)) {
      mergedDisclosures.push(item);
    }
  }

  const analystHref = activeDescriptor
    ? buildAnalystContinueHref(activeDescriptor, granularitySource)
    : "/analyst";

  return (
    <ExplainDrawerContext.Provider value={contextValue}>
      {children}

      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          size="md"
          closeLabel="Close explanation drawer"
          data-testid="explain-metric-drawer"
        >
          <SheetHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="size-4 shrink-0 text-brand" aria-hidden="true" />
              <SheetTitle>
                {activeDescriptor ? `Explain: ${activeDescriptor.title}` : "Metric Explanation"}
              </SheetTitle>
            </div>
            {activeDescriptor ? (
              <SheetDescription className="font-numeric text-xs">
                Window: {activeDescriptor.windowLabel} · {activeDescriptor.comparisonLabel} · Ex-VAT (NGN)
              </SheetDescription>
            ) : null}
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
            {/* Immediate Deterministic Context Anchor */}
            {activeDescriptor ? (
              <div className="space-y-1.5 rounded-md border border-border bg-surface-subtle/50 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink-muted">Deterministic Context</span>
                  <Badge variant="outline">Authoritative Ledger</Badge>
                </div>
                <p className="font-numeric text-sm font-semibold text-ink">
                  {activeDescriptor.valueSummary}
                </p>
                {activeDescriptor.baselineSummary ? (
                  <p className="font-numeric text-xs text-ink-secondary">
                    {activeDescriptor.baselineSummary}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Loading / Live Streaming State */}
            {loading ? (
              <div role="status" aria-live="polite" className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-2">
                    <Loader2
                      className="size-3.5 shrink-0 animate-spin text-brand motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    <span>
                      {streamDraft?.statusMessage ??
                        "Querying verified BI tools and synthesizing explanation..."}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => abortRef.current?.abort()}
                    className="min-h-11 lg:min-h-7"
                  >
                    Cancel
                  </Button>
                </div>

                {streamDraft && streamDraft.directAnswer.trim().length > 0 ? (
                  <div className="space-y-3">
                    <Badge variant="info">Streaming Draft · Verifying</Badge>
                    <div className="max-w-[66ch] space-y-2.5 leading-[1.65] text-ink">
                      <p className="whitespace-pre-line">{streamDraft.directAnswer}</p>
                      {streamDraft.executiveSummary.trim().length > 0 ? (
                        <p className="whitespace-pre-line text-ink-secondary">
                          {streamDraft.executiveSummary}
                        </p>
                      ) : null}
                      {streamDraft.periodComparisonSummary.trim().length > 0 ? (
                        <p className="rounded-md border border-border/75 bg-surface-subtle/40 px-3 py-2 font-numeric text-xs leading-relaxed text-ink-secondary">
                          {streamDraft.periodComparisonSummary}
                        </p>
                      ) : null}
                      {streamDraft.interpretation.trim().length > 0 &&
                      streamDraft.interpretation.trim() !== streamDraft.directAnswer.trim() &&
                      streamDraft.interpretation.trim() !==
                        streamDraft.executiveSummary.trim() ? (
                        <p className="whitespace-pre-line text-ink-secondary">
                          {streamDraft.interpretation}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <>
                    <Skeleton className="h-4 w-5/6" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-3/4" />
                    {!streamDraft?.verifiedEvidence?.metrics?.length ? (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <Skeleton className="h-14 w-full" />
                        <Skeleton className="h-14 w-full" />
                      </div>
                    ) : null}
                  </>
                )}

                {streamDraft?.verifiedEvidence?.metrics &&
                streamDraft.verifiedEvidence.metrics.length > 0 ? (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border/75 py-3">
                    {streamDraft.verifiedEvidence.metrics.map((metric) => (
                      <div key={metric.label} className="min-w-0 space-y-0.5">
                        <dt className="truncate text-xs text-ink-muted">{metric.label}</dt>
                        <dd className="flex flex-wrap items-baseline gap-1.5 font-numeric text-sm font-semibold text-ink">
                          {metric.kind === "money" ? (
                            <Money
                              value={metric.value}
                              emphasizeNegative={metric.emphasizeNegative}
                            />
                          ) : (
                            <span>{metric.value}</span>
                          )}
                          {metric.deltaPct !== null && metric.deltaPct !== undefined ? (
                            <VarianceBadge
                              valuePct={metric.deltaPct}
                              direction={
                                metric.positiveIsGood === false
                                  ? "negative-good"
                                  : "positive-good"
                              }
                            />
                          ) : null}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            ) : null}

            {/* Unavailable / Rate Limit / Error Feedback */}
            {!loading && (requestError || response?.status === "rate_limited" || response?.status === "unavailable") ? (
              <div
                role="alert"
                className="space-y-2.5 rounded-md border border-warning-border bg-warning-bg/35 px-3.5 py-3 text-xs text-ink-secondary"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold text-ink">
                      {response?.status === "rate_limited"
                        ? "Session or IP Rate Limit Reached"
                        : "AI Explanation Unavailable"}
                    </p>
                    <p className="leading-relaxed">
                      {requestError ??
                        response?.errorMessage ??
                        "Live explanation did not complete. Verified deterministic figures remain intact on the dashboard."}
                    </p>
                  </div>
                </div>
                {activeDescriptor ? (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void runExplainRequest(activeDescriptor, true)}
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      Retry
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Completed Verified AI Narrative */}
            {!loading && isCompleted ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info">
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    AI Interpretation · Verified Data
                  </Badge>
                  {response.cached ? (
                    <Badge variant="outline">Cached in Session</Badge>
                  ) : null}
                </div>

                <div className="max-w-[66ch] space-y-2.5 leading-[1.65] text-ink">
                  {directText ? <p className="whitespace-pre-line">{directText}</p> : null}

                  {executiveText ? (
                    <p className="whitespace-pre-line text-ink-secondary">{executiveText}</p>
                  ) : null}

                  {structured?.periodComparisonSummary ? (
                    <p className="rounded-md border border-border/75 bg-surface-subtle/40 px-3 py-2 font-numeric text-xs leading-relaxed text-ink-secondary">
                      {structured.periodComparisonSummary}
                    </p>
                  ) : null}

                  {distinctInterpretation ? (
                    <div className="space-y-1 pt-0.5">
                      <p className="text-xs font-medium text-ink-muted">
                        Analytical Interpretation
                      </p>
                      <p className="whitespace-pre-line text-ink-secondary">
                        {distinctInterpretation}
                      </p>
                    </div>
                  ) : null}

                  {response.interpretation &&
                  response.interpretation.whyItMayHaveHappened.length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-xs font-medium text-ink-muted">
                        Analytical Hypotheses (AI Interpretation · Not Causal Proof)
                      </p>
                      <ul className="list-disc space-y-1 pl-5 text-sm text-ink-secondary">
                        {response.interpretation.whyItMayHaveHappened.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Verified Tool Metrics (when returned on completion or partial recovery) */}
            {!loading &&
            response?.verifiedEvidence?.metrics &&
            response.verifiedEvidence.metrics.length > 0 ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border/75 py-3">
                {response.verifiedEvidence.metrics.map((metric) => (
                  <div key={metric.label} className="min-w-0 space-y-0.5">
                    <dt className="truncate text-xs text-ink-muted">{metric.label}</dt>
                    <dd className="flex flex-wrap items-baseline gap-1.5 font-numeric text-sm font-semibold text-ink">
                      {metric.kind === "money" ? (
                        <Money
                          value={metric.value}
                          emphasizeNegative={metric.emphasizeNegative}
                        />
                      ) : (
                        <span>{metric.value}</span>
                      )}
                      {metric.deltaPct !== null && metric.deltaPct !== undefined ? (
                        <VarianceBadge
                          valuePct={metric.deltaPct}
                          direction={
                            metric.positiveIsGood === false ? "negative-good" : "positive-good"
                          }
                        />
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {/* Collapsible Tool Provenance & Methodology Disclosures */}
            {!loading && response && (response.toolCalls.length > 0 || mergedDisclosures.length > 0) ? (
              <details className="text-xs text-ink-muted">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-7">
                  <Wrench className="size-3.5 text-brand" aria-hidden="true" />
                  <span>
                    Sources &amp; methodology ({response.toolCalls.length}{" "}
                    {response.toolCalls.length === 1 ? "tool" : "tools"})
                  </span>
                </summary>
                <div className="mt-2 space-y-2 rounded-md border border-border/80 bg-surface-subtle/40 p-3">
                  {mergedDisclosures.length > 0 ? (
                    <ul className="space-y-1 text-ink-secondary">
                      {mergedDisclosures.map((note, idx) => (
                        <li key={idx}>• {note}</li>
                      ))}
                    </ul>
                  ) : null}
                  {response.toolCalls.length > 0 ? (
                    <div className="min-w-0 space-y-1 border-t border-border/70 pt-2 font-mono">
                      {response.toolCalls.map((tc) => (
                        <p
                          key={`${tc.sequenceNo}-${tc.toolName}`}
                          className="min-w-0 break-words [overflow-wrap:anywhere] text-brand"
                        >
                          {tc.toolName}({JSON.stringify(tc.validatedArgsJson)})
                          <span className="ml-2 inline-block whitespace-nowrap font-sans text-ink-muted">
                            {tc.succeeded ? "Verified" : tc.errorCode ?? "Error"}
                            {tc.executionMs > 0 ? ` · ${tc.executionMs}ms` : ""}
                          </span>
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              </details>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-subtle px-5 py-3.5 print:hidden">
            <span className="text-xs text-ink-muted">
              Synthetic dataset · Grounded read-only BI
            </span>
            <Button asChild variant="default" size="sm">
              <Link href={analystHref}>
                <span>Continue in AI Analyst</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </ExplainDrawerContext.Provider>
  );
}

export interface ExplainTriggerButtonProps {
  descriptor: ExplainRequestDescriptor;
  label?: string;
  variant?: "ghost" | "outline";
  className?: string;
}

export function ExplainTriggerButton({
  descriptor,
  label = "Explain",
  variant = "ghost",
  className,
}: ExplainTriggerButtonProps) {
  const ctx = React.useContext(ExplainDrawerContext);

  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      aria-label={`Explain ${descriptor.title}`}
      onClick={() => ctx?.openExplain(descriptor)}
      className={cn(
        "print:hidden",
        variant === "ghost" &&
          "h-auto min-h-11 px-2 text-xs text-ink-secondary hover:text-ink lg:min-h-7",
        className
      )}
    >
      <Sparkles className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
      <span>{label}</span>
    </Button>
  );
}
