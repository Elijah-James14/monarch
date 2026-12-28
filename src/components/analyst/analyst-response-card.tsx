"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Table2,
  Wrench,
} from "lucide-react";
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
import { MONARCH_CHART_COLORS, useChartMounted } from "@/components/charts/chart-theme";
import {
  formatAccountingNGN,
  formatCompactNGN,
  Money,
  VarianceBadge,
} from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  AnalystChatApiResponse,
  AnalystDomainEvidencePack,
  AnalystStructuredChart,
  AnalystToolProvenance,
} from "@/lib/analyst/analyst-contract";
import type { AnalystStreamDraft } from "@/lib/analyst/stream-client";
import { cn } from "@/lib/utils";

export interface AnalystSessionTurn {
  id: string;
  userPrompt: string;
  periodLabel: string;
  matchedBrief: AnalystDomainEvidencePack | null;
  liveResponse: AnalystChatApiResponse | null;
  requestError: string | null;
  streamingDraft?: AnalystStreamDraft | null;
}

function EvidenceChartTooltip({
  active,
  payload,
  valueFormat,
  seriesLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{
    payload: { label: string; fullLabel?: string; exactDisplay: string };
  }>;
  valueFormat: "currency" | "number";
  seriesLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-[195px] rounded-md border border-border-strong bg-surface-elevated p-2.5 text-xs text-ink shadow-sm">
      <p className="font-semibold text-ink">{item.fullLabel ?? item.label}</p>
      <p className="mt-1 flex items-center justify-between gap-3 text-ink-secondary">
        <span>{seriesLabel}</span>
        <span className="font-numeric font-semibold text-ink">
          {valueFormat === "currency"
            ? formatAccountingNGN(item.exactDisplay)
            : item.exactDisplay}
        </span>
      </p>
    </div>
  );
}

function EmbeddedEvidenceChart({ chart }: { chart: AnalystStructuredChart }) {
  const mounted = useChartMounted();
  const hasNegatives = chart.points.some((p) => p.value < 0 || p.negative);
  const chartHeight = Math.max(176, chart.points.length * 38 + 34);
  const positiveBarColor =
    chart.tone === "cost" ? MONARCH_CHART_COLORS.blue : MONARCH_CHART_COLORS.emerald;

  return (
    <div
      className="w-full px-3 py-3"
      style={{ height: chartHeight }}
      role="img"
      aria-label={chart.title}
    >
      {!mounted ? (
        <Skeleton className="h-full w-full" />
      ) : (
        <ResponsiveContainer width="100%" height={chartHeight}>
          <BarChart
            layout="vertical"
            data={[...chart.points]}
            margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
          >
            <CartesianGrid
              stroke={MONARCH_CHART_COLORS.grid}
              strokeDasharray="3 3"
              horizontal={false}
            />
            <XAxis
              type="number"
              tickFormatter={(val: number) =>
                chart.valueFormat === "currency"
                  ? formatCompactNGN(String(val))
                  : val.toLocaleString("en-NG")
              }
              tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
              axisLine={{ stroke: MONARCH_CHART_COLORS.axisLine }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={104}
              tick={{ fontSize: 12, fill: MONARCH_CHART_COLORS.axis }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={
                <EvidenceChartTooltip
                  valueFormat={chart.valueFormat}
                  seriesLabel={chart.seriesLabel}
                />
              }
              cursor={{ fill: MONARCH_CHART_COLORS.cursor, opacity: 0.7 }}
            />
            {hasNegatives ? (
              <ReferenceLine x={0} stroke={MONARCH_CHART_COLORS.axis} strokeDasharray="2 2" />
            ) : null}
            <Bar
              dataKey="value"
              radius={[0, 3, 3, 0]}
              barSize={20}
              isAnimationActive={false}
            >
              {chart.points.map((pt, idx) => (
                <Cell
                  key={`${pt.label}-${idx}`}
                  fill={
                    pt.value < 0 || pt.negative
                      ? MONARCH_CHART_COLORS.coral
                      : positiveBarColor
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export interface AnalystResponseCardProps {
  turn: AnalystSessionTurn;
  showPeriodDivider?: boolean;
  onSelectFollowUp: (prompt: string) => void;
  onReusePrompt?: (prompt: string) => void;
  onRetryTurn?: (turn: AnalystSessionTurn) => void;
  disabledActions?: boolean;
}

export function AnalystResponseCard({
  turn,
  showPeriodDivider = false,
  onSelectFollowUp,
  onReusePrompt,
  onRetryTurn,
  disabledActions = false,
}: AnalystResponseCardProps) {
  const brief = turn.matchedBrief;
  const live = turn.liveResponse;
  const streamingDraft = turn.streamingDraft ?? null;
  const isCompletedLive = live?.status === "completed" && live.interpretation !== null;
  const structured = isCompletedLive ? live.structuredNarrative ?? null : null;
  const responseTier = structured?.responseTier ?? "diagnostic";
  const hasLiveFailure =
    Boolean(turn.requestError) ||
    live?.status === "rate_limited" ||
    live?.status === "unavailable";
  const isStreaming = Boolean(streamingDraft) && !isCompletedLive && !hasLiveFailure;

  const metrics = isStreaming
    ? streamingDraft?.verifiedEvidence?.metrics ?? []
    : live?.verifiedEvidence?.metrics ?? brief?.metrics ?? [];
  const table = isStreaming
    ? streamingDraft?.verifiedEvidence?.table
    : live?.verifiedEvidence?.table ?? brief?.table;
  const chart = isStreaming
    ? streamingDraft?.verifiedEvidence?.chart
    : live?.verifiedEvidence?.chart ?? brief?.chart;

  const baseDisclosures = isStreaming
    ? streamingDraft?.verifiedEvidence?.disclosures ?? []
    : live?.verifiedEvidence?.disclosures ?? brief?.disclosures ?? [];
  const mergedDisclosures = [...baseDisclosures];
  for (const item of structured?.uncertaintiesAndLimitations ?? []) {
    if (item && !mergedDisclosures.includes(item)) {
      mergedDisclosures.push(item);
    }
  }
  const disclosures = mergedDisclosures;

  const defaultArtifact =
    brief?.preferredVisual === "chart" && chart
      ? "chart"
      : table
        ? "table"
        : chart
          ? "chart"
          : "table";
  const [artifactView, setArtifactView] = React.useState<"table" | "chart">(defaultArtifact);
  const [copied, setCopied] = React.useState(false);

  const summaryParagraph = isStreaming
    ? streamingDraft?.directAnswer ?? ""
    : structured
      ? structured.directAnswer
      : isCompletedLive && live.interpretation
        ? live.interpretation.whatHappened
        : hasLiveFailure
          ? "Live AI synthesis did not complete for this request. Authoritative ledger figures for the selected reporting window appear below."
          : brief?.directSummary ??
            "Verified ledger figures for the selected reporting window appear below.";

  const showExecutiveSummary = isStreaming
    ? Boolean(streamingDraft?.executiveSummary?.trim())
    : Boolean(structured?.executiveSummary) && responseTier !== "concise";
  const executiveSummaryText = isStreaming
    ? streamingDraft?.executiveSummary ?? ""
    : structured?.executiveSummary ?? "";
  const periodComparisonText = isStreaming
    ? streamingDraft?.periodComparisonSummary ?? ""
    : structured?.periodComparisonSummary ?? "";
  const rawInterpretationText = isStreaming
    ? streamingDraft?.interpretation ?? ""
    : structured && responseTier !== "concise"
      ? structured.interpretation
      : "";
  const distinctInterpretation =
    rawInterpretationText.trim().length > 0 &&
    rawInterpretationText.trim() !== summaryParagraph.trim() &&
    rawInterpretationText.trim() !== executiveSummaryText.trim()
      ? rawInterpretationText.trim()
      : null;
  const copyPayload = [
    summaryParagraph,
    showExecutiveSummary ? executiveSummaryText : null,
    periodComparisonText || null,
    distinctInterpretation,
  ]
    .filter((segment): segment is string => Boolean(segment && segment.trim()))
    .join("\n\n");

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(copyPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context; silently ignore
    }
  };

  const toolProvenance: readonly AnalystToolProvenance[] = isStreaming
    ? streamingDraft?.toolCalls ?? []
    : live?.toolCalls && live.toolCalls.length > 0
      ? live.toolCalls
      : (brief?.toolNames ?? ["get_business_overview", "get_profit_and_loss"]).map(
          (name, idx) => ({
            sequenceNo: idx + 1,
            toolName: name,
            validatedArgsJson: { window: turn.periodLabel },
            executionMs: 0,
            succeeded: true,
            routeHref: brief?.targetRoute ?? "/dashboard",
          })
        );

  const hasBothVisuals = Boolean(table && chart);
  const activeVisualTitle =
    artifactView === "chart" && chart ? chart.title : table?.title ?? "Verified Figures";

  return (
    <div className="space-y-4">
      {showPeriodDivider ? (
        <div className="flex items-center gap-3 py-1 text-xs text-ink-muted">
          <div className="h-px flex-1 bg-border/70" />
          <span className="font-numeric">Reporting window: {turn.periodLabel}</span>
          <div className="h-px flex-1 bg-border/70" />
        </div>
      ) : null}

      {/* Minimal User Prompt Bubble */}
      <div className="group flex flex-col items-end gap-1">
        <div className="max-w-[88%] rounded-2xl border border-border-strong/75 bg-surface-elevated px-4 py-2.5 text-sm leading-relaxed text-ink sm:max-w-[78%]">
          <p>{turn.userPrompt}</p>
        </div>
        <div className="flex items-center gap-2 px-1 text-xs text-ink-muted">
          <span className="font-numeric">{turn.periodLabel}</span>
          {onReusePrompt ? (
            <button
              type="button"
              onClick={() => onReusePrompt(turn.userPrompt)}
              className="inline-flex min-h-8 items-center gap-1 rounded px-1.5 text-xs text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Pencil className="size-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Open-Canvas Assistant Response (ChatGPT/Claude/Gemini clean prose + 1 focused data artifact) */}
      <article
        aria-label={`Analysis for ${turn.userPrompt}`}
        className="space-y-4 border-b border-border/60 pb-6 last:border-b-0 last:pb-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-brand-subtle text-brand">
              <Sparkles className="size-3.5" aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold text-ink">MONARCH Analyst</h3>
            <Badge variant={isStreaming || isCompletedLive ? "info" : "outline"}>
              {isStreaming
                ? "Streaming Draft · Verifying"
                : isCompletedLive
                  ? "AI Interpretation · Verified Data"
                  : "Verified Brief"}
            </Badge>
          </div>

          <button
            type="button"
            disabled={!copyPayload.trim()}
            onClick={() => void handleCopySummary()}
            aria-label="Copy summary"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40 lg:min-h-8"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-positive" aria-hidden="true" />
                <span className="text-positive">Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Live API Error or Rate-Limit Handling */}
        {turn.requestError || live?.status === "rate_limited" || live?.status === "unavailable" ? (
          <div className="flex flex-col gap-2 rounded-md border border-warning-border bg-warning-bg/35 px-3.5 py-2.5 text-xs text-ink-secondary sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <div>
                <p className="font-semibold text-ink">
                  {live?.status === "rate_limited"
                    ? "Session or IP Rate Limit Reached"
                    : "AI Synthesis Request Unavailable"}
                </p>
                <p>
                  {turn.requestError ??
                    live?.errorMessage ??
                    "Live narrative synthesis did not complete. Verified ledger figures remain shown below."}
                </p>
              </div>
            </div>
            {onRetryTurn ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onRetryTurn(turn)}
                disabled={disabledActions}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Readable Conversational Prose adapted to streaming & responseTier */}
        <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.65] text-ink">
          {isStreaming ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 text-xs text-ink-secondary"
            >
              <Loader2
                className="size-3.5 shrink-0 animate-spin text-brand motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>{streamingDraft?.statusMessage ?? "Streaming analysis..."}</span>
            </div>
          ) : null}

          {summaryParagraph.trim().length > 0 ? (
            <p className="whitespace-pre-line">{summaryParagraph}</p>
          ) : isStreaming ? (
            <div className="space-y-2 pt-0.5" aria-hidden="true">
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : null}

          {showExecutiveSummary && executiveSummaryText.trim().length > 0 ? (
            <p className="whitespace-pre-line text-sm leading-[1.65] text-ink-secondary">
              {executiveSummaryText}
            </p>
          ) : null}

          {periodComparisonText.trim().length > 0 ? (
            <div className="space-y-0.5 rounded-md border border-border/75 bg-surface-subtle/40 px-3 py-2">
              {responseTier !== "concise" ? (
                <p className="text-xs font-medium text-ink-muted">
                  Period Comparison Baseline
                </p>
              ) : null}
              <p className="font-numeric text-xs leading-relaxed text-ink-secondary">
                {periodComparisonText}
              </p>
            </div>
          ) : null}

          {distinctInterpretation ? (
            <div className="space-y-1 pt-0.5">
              <p className="text-xs font-medium text-ink-muted">
                Analytical Interpretation
              </p>
              <p className="whitespace-pre-line text-sm leading-[1.65] text-ink-secondary">
                {distinctInterpretation}
              </p>
            </div>
          ) : null}

          {brief?.topic === "general" && !isCompletedLive && !hasLiveFailure && !isStreaming ? (
            <p className="text-xs text-ink-muted">
              Showing the general period overview. Ask about profitability, margin drivers,
              products, stockout alerts, campaigns, or business risks for focused tables.
            </p>
          ) : null}

          {isCompletedLive &&
          live.interpretation &&
          live.interpretation.whyItMayHaveHappened.length > 0 &&
          (structured === null || responseTier !== "concise") ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-medium text-ink-muted">
                Analytical Hypotheses (AI Interpretation · Not Causal Proof)
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink-secondary">
                {live.interpretation.whyItMayHaveHappened.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        {/* Clean Unboxed Key Metrics Strip */}
        {metrics.length > 0 ? (
          <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-border/70 py-3 sm:grid-cols-4">
            {metrics.map((metric) => (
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
                {metric.note ? (
                  <p className="truncate text-xs text-ink-muted">{metric.note}</p>
                ) : null}
              </div>
            ))}
          </dl>
        ) : null}

        {/* Single Primary Visual Artifact (Table OR Chart, with clean toggle when both exist) */}
        {(table || chart) ? (
          <div className="overflow-hidden rounded-lg border border-border/85 bg-surface/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-surface-subtle/50 px-3.5 py-2.5">
              <div className="min-w-0">
                <h4 className="text-xs font-semibold text-ink">{activeVisualTitle}</h4>
              </div>

              {hasBothVisuals ? (
                <div
                  role="group"
                  aria-label="Evidence visual format"
                  className="inline-flex items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={artifactView === "table"}
                    onClick={() => setArtifactView("table")}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      artifactView === "table"
                        ? "bg-surface-elevated text-ink shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    )}
                  >
                    <Table2 className="size-3.5" aria-hidden="true" />
                    <span>Table</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={artifactView === "chart"}
                    onClick={() => setArtifactView("chart")}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8",
                      artifactView === "chart"
                        ? "bg-surface-elevated text-ink shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    )}
                  >
                    <BarChart3 className="size-3.5" aria-hidden="true" />
                    <span>Chart</span>
                  </button>
                </div>
              ) : null}
            </div>

            {artifactView === "chart" && chart ? (
              <EmbeddedEvidenceChart chart={chart} />
            ) : table ? (
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    {table.columns.map((col, cIdx) => (
                      <TableHead
                        key={`${col.label}-${cIdx}`}
                        numeric={col.numeric}
                        stickyColumn={cIdx === 0}
                        className={
                          cIdx === 0
                            ? "w-[155px] max-w-[155px] sm:w-auto sm:max-w-none"
                            : undefined
                        }
                      >
                        {col.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {table.rows.map((row, rIdx) => (
                    <TableRow key={rIdx}>
                      {row.map((cell, cIdx) => {
                        const isNumeric = table.columns[cIdx]?.numeric;
                        return (
                          <TableCell
                            key={cIdx}
                            numeric={isNumeric}
                            stickyColumn={cIdx === 0}
                            className={cn(
                              "text-xs",
                              cIdx === 0 && "w-[155px] max-w-[155px] sm:w-auto sm:max-w-none"
                            )}
                          >
                            {cell.money !== undefined ? (
                              <Money
                                value={cell.money}
                                emphasizeNegative={cell.emphasizeNegative}
                              />
                            ) : cell.badgeVariant ? (
                              <Badge variant={cell.badgeVariant}>{cell.text}</Badge>
                            ) : (
                              <span>{cell.text}</span>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : chart ? (
              <EmbeddedEvidenceChart chart={chart} />
            ) : null}
          </div>
        ) : null}

        {/* Minimal Action & Progressive Provenance Footer */}
        <div className="space-y-3 pt-1">
          {structured &&
          responseTier !== "concise" &&
          structured.uncertaintiesAndLimitations.length > 0 ? (
            <div className="space-y-1 rounded-md border border-border/70 bg-surface-subtle/35 px-3 py-2 text-xs text-ink-muted">
              <p className="font-medium text-ink-secondary">Scope &amp; Limitations</p>
              <ul className="space-y-0.5">
                {structured.uncertaintiesAndLimitations.slice(0, 3).map((note, idx) => (
                  <li key={idx}>• {note}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {isCompletedLive &&
          live.interpretation &&
          live.interpretation.nextChecks.length > 0 &&
          responseTier !== "concise" &&
          live.interpretation.nextChecks.some((c) => Boolean(c.reason?.trim())) ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink-muted">Recommended Next Checks</p>
              <ul className="space-y-1.5">
                {live.interpretation.nextChecks.map((check) => (
                  <li
                    key={check.href + check.label}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-auto min-h-11 max-w-full whitespace-normal py-1.5 text-left lg:min-h-8"
                    >
                      <Link href={check.href}>
                        <span>{check.label}</span>
                        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </Button>
                    {check.reason ? (
                      <span className="max-w-[56ch] text-ink-secondary">{check.reason}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!isStreaming ? (
            <div className="flex flex-wrap items-center gap-2">
              {!(
                isCompletedLive &&
                live.interpretation &&
                live.interpretation.nextChecks.length > 0 &&
                responseTier !== "concise" &&
                live.interpretation.nextChecks.some((c) => Boolean(c.reason?.trim()))
              ) ? (
                isCompletedLive &&
                live.interpretation &&
                live.interpretation.nextChecks.length > 0 ? (
                  live.interpretation.nextChecks.map((check) => (
                    <Button
                      key={check.href + check.label}
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-auto min-h-11 max-w-full whitespace-normal py-1.5 text-left lg:min-h-8"
                    >
                      <Link href={check.href} title={check.reason || undefined}>
                        <span>{check.label}</span>
                        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </Button>
                  ))
                ) : (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-auto min-h-11 max-w-full whitespace-normal py-1.5 text-left lg:min-h-8"
                  >
                    <Link href={brief?.targetRoute ?? "/dashboard"}>
                      <span>{brief?.targetLabel ?? "Open Dashboard"}</span>
                      <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </Button>
                )
              ) : null}

              {brief?.followUpPrompts.slice(0, 3).map((followUp) => (
                <button
                  key={followUp}
                  type="button"
                  disabled={disabledActions}
                  onClick={() => onSelectFollowUp(followUp)}
                  className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-md border border-border bg-surface-subtle/60 px-2.5 py-1.5 text-left text-xs text-ink-secondary transition-colors hover:border-brand-border hover:bg-surface-elevated hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 lg:min-h-8"
                >
                  <ChevronRight className="size-3 shrink-0 text-brand" aria-hidden="true" />
                  <span>{followUp}</span>
                </button>
              ))}
            </div>
          ) : null}

          {!isStreaming || toolProvenance.length > 0 ? (
            <details className="text-xs text-ink-muted">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-7">
                <Wrench className="size-3.5 text-brand" aria-hidden="true" />
                <span>
                  Sources &amp; methodology ({toolProvenance.length}{" "}
                  {toolProvenance.length === 1 ? "tool" : "tools"})
                </span>
              </summary>
              <div className="mt-2 space-y-2 rounded-md border border-border/80 bg-surface-subtle/40 p-3">
                {disclosures.length > 0 ? (
                  <ul className="space-y-1 text-ink-secondary">
                    {disclosures.map((note, idx) => (
                      <li key={idx}>• {note}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="min-w-0 space-y-1 border-t border-border/70 pt-2 font-mono">
                  {toolProvenance.map((tc) => (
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
              </div>
            </details>
          ) : null}
        </div>
      </article>
    </div>
  );
}
