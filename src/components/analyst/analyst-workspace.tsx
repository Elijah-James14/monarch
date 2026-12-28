"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ChevronDown,
  Loader2,
  Sparkles,
  Square,
  Undo2,
} from "lucide-react";
import { AnalystContextControls } from "@/components/analyst/analyst-context-controls";
import {
  AnalystResponseCard,
  type AnalystSessionTurn,
} from "@/components/analyst/analyst-response-card";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import {
  AnalystChatRequestSchema,
  resolveAnalystTopicFromPrompt,
} from "@/lib/analyst/analyst-contract";
import {
  consumeAnalystAiRequest,
  createEmptyStreamDraft,
  type AnalystStreamDraft,
} from "@/lib/analyst/stream-client";
import type {
  AnalystWorkspaceData,
  SuggestedAnalystQuestion,
} from "@/lib/analyst/get-analyst-data";
import { cn } from "@/lib/utils";

interface AnalystThread {
  id: string;
  title: string;
  turns: AnalystSessionTurn[];
}

export interface AnalystWorkspaceProps {
  data: AnalystWorkspaceData;
}

function formatPeriodTag(data: AnalystWorkspaceData): string {
  if (data.overview) {
    return `${data.overview.period.startDate} to ${data.overview.period.endDate}`;
  }
  return "Selected period";
}

function createInitialThreads(data: AnalystWorkspaceData): AnalystThread[] {
  const persisted: AnalystThread[] = (data.initialThreads ?? []).map((thread) => ({
    id: thread.id,
    title: thread.title,
    turns: thread.turns.map((turn) => {
      const topic = turn.topic ?? resolveAnalystTopicFromPrompt(turn.userPrompt);
      const matchedBrief = data.domainBriefs[topic] ?? data.domainBriefs.general ?? null;
      return {
        id: turn.id,
        userPrompt: turn.userPrompt,
        periodLabel: turn.periodLabel,
        matchedBrief,
        liveResponse: turn.liveResponse,
        requestError: null,
      };
    }),
  }));

  if (data.runtime.geminiRuntimeImplemented) {
    if (persisted.length > 0) {
      return persisted;
    }
    return [{ id: "thread-1", title: "Current conversation", turns: [] }];
  }

  if (!data.initialPrompt) {
    return persisted.length > 0
      ? persisted
      : [{ id: "thread-1", title: "Current conversation", turns: [] }];
  }

  const topic = resolveAnalystTopicFromPrompt(data.initialPrompt);
  const matchedBrief = data.domainBriefs[topic] ?? data.domainBriefs.general ?? null;
  const initialStandbyThread: AnalystThread = {
    id: "thread-1",
    title: data.initialPrompt.slice(0, 42),
    turns: [
      {
        id: "initial-prompt",
        userPrompt: data.initialPrompt,
        periodLabel: formatPeriodTag(data),
        matchedBrief,
        liveResponse: null,
        requestError: null,
      },
    ],
  };

  return persisted.length > 0
    ? [initialStandbyThread, ...persisted.filter((t) => t.id !== "thread-1")]
    : [initialStandbyThread];
}

function createSubmissionIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `turn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function pickNextThreadId(threads: readonly AnalystThread[]): string {
  let n = threads.length + 1;
  while (threads.some((t) => t.id === `thread-${n}`)) {
    n += 1;
  }
  return `thread-${n}`;
}

export function AnalystWorkspace({ data }: AnalystWorkspaceProps) {
  const router = useRouter();
  const {
    runtime,
    safeguards,
    suggestedQuestions,
    snapshotStatus,
    snapshotError,
    overview,
    domainBriefs,
    params,
    metadata,
  } = data;

  const bounds = {
    earliestDate: metadata.earliestDate ?? "2024-12-01",
    asOfDate: metadata.asOfDate ?? "2026-11-30",
  };
  const currentPeriodLabel = formatPeriodTag(data);

  const [threads, setThreads] = React.useState<AnalystThread[]>(() =>
    createInitialThreads(data)
  );
  const [activeThreadId, setActiveThreadId] = React.useState<string>(
    () => createInitialThreads(data)[0]?.id ?? "thread-1"
  );
  const [serverTurnCount, setServerTurnCount] = React.useState<number>(
    () => data.serverTurnCount ?? 0
  );
  const [clearedBackup, setClearedBackup] = React.useState<AnalystThread | null>(null);
  const [draft, setDraft] = React.useState<string>("");
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [showMoreTopics, setShowMoreTopics] = React.useState<boolean>(false);
  const [showComposerPrompts, setShowComposerPrompts] = React.useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = React.useState<boolean>(false);
  const [liveAnnouncement, setLiveAnnouncement] = React.useState<string>("");

  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const bottomMarkerRef = React.useRef<HTMLDivElement | null>(null);
  const turnSeqRef = React.useRef<number>(1);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const lastAppliedInitialPromptRef = React.useRef<string | null>(
    data.runtime.geminiRuntimeImplemented ? null : data.initialPrompt
  );

  const activeThread =
    threads.find((t) => t.id === activeThreadId) ??
    threads[0] ?? { id: "thread-1", title: "Current conversation", turns: [] };
  const turns = activeThread.turns;

  const effectiveServerTurnCount = Math.max(
    serverTurnCount,
    data.serverTurnCount ?? 0
  );
  const usedTurnsCount = runtime.geminiRuntimeImplemented
    ? Math.max(
        effectiveServerTurnCount,
        turns.filter((t) => t.liveResponse?.status === "completed").length
      )
    : turns.length;
  const hasStreamingTurn = turns.some((t) => Boolean(t.streamingDraft));
  const turnsRemaining = Math.max(0, safeguards.maxTurnsPerSession - usedTurnsCount);
  const charCount = draft.length;
  const isOverLimit = charCount > safeguards.maxMessageChars;
  const isOfflineBlocked = snapshotStatus === "unavailable" && !runtime.geminiRuntimeImplemented;
  const canSubmit = !isSubmitting && !isOverLimit && turnsRemaining > 0 && !isOfflineBlocked;

  // Global "/" keyboard shortcut focuses the primary composer outside text inputs
  React.useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      textareaRef.current?.focus();
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, []);

  const scrollToLatest = React.useCallback(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomMarkerRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "end",
    });
  }, []);

  const appendTurnToThread = React.useCallback(
    (
      targetThreadId: string,
      serverReturnedThreadId: string | undefined,
      newTurn: AnalystSessionTurn
    ) => {
      const resolvedId = serverReturnedThreadId ?? targetThreadId;
      setThreads((prev) =>
        prev.map((thread) => {
          if (thread.id !== targetThreadId) return thread;
          const nextTitle =
            thread.turns.length === 0 ? newTurn.userPrompt.slice(0, 42) : thread.title;
          return {
            ...thread,
            id: resolvedId,
            title: nextTitle,
            turns: [...thread.turns, newTurn],
          };
        })
      );
      if (resolvedId !== activeThreadId) {
        setActiveThreadId(resolvedId);
      }
      window.setTimeout(scrollToLatest, 30);
    },
    [activeThreadId, scrollToLatest]
  );

  const updateTurnInThread = React.useCallback(
    (
      targetThreadId: string,
      turnId: string,
      updater: (turn: AnalystSessionTurn) => AnalystSessionTurn,
      serverReturnedThreadId?: string
    ) => {
      const resolvedId = serverReturnedThreadId ?? targetThreadId;
      setThreads((prev) =>
        prev.map((thread) => {
          if (thread.id !== targetThreadId && thread.id !== resolvedId) {
            return thread;
          }
          return {
            ...thread,
            id: resolvedId,
            turns: thread.turns.map((t) => (t.id === turnId ? updater(t) : t)),
          };
        })
      );
      if (resolvedId !== activeThreadId && targetThreadId === activeThreadId) {
        setActiveThreadId(resolvedId);
      }
    },
    [activeThreadId]
  );

  const removeTurnFromThread = React.useCallback(
    (targetThreadId: string, turnId: string) => {
      setThreads((prev) =>
        prev.map((thread) =>
          thread.id !== targetThreadId
            ? thread
            : {
                ...thread,
                turns: thread.turns.filter((t) => t.id !== turnId),
              }
        )
      );
    },
    []
  );

  const submitPrompt = React.useCallback(
    async (
      rawText: string,
      matchedQuestion: SuggestedAnalystQuestion | null = null,
      options?: { threadOverrideId?: string }
    ) => {
      if (isOfflineBlocked) return;

      const trimmed = rawText.trim();
      if (trimmed.length === 0) {
        setValidationError("Enter a business question to continue.");
        return;
      }
      if (trimmed.length > safeguards.maxMessageChars) {
        setValidationError(
          `Question exceeds the ${safeguards.maxMessageChars.toLocaleString("en-NG")}-character limit.`
        );
        return;
      }
      if (turnsRemaining === 0) {
        setValidationError(
          `Maximum ${safeguards.maxTurnsPerSession} turns reached. Start a new chat above.`
        );
        return;
      }

      setValidationError(null);
      setClearedBackup(null);
      setShowComposerPrompts(false);

      const targetThreadId = options?.threadOverrideId ?? activeThread.id;
      const topic = matchedQuestion?.topic ?? resolveAnalystTopicFromPrompt(trimmed);
      const matchedBrief = domainBriefs[topic] ?? domainBriefs.general ?? null;
      turnSeqRef.current += 1;
      const turnId = `${targetThreadId}-turn-${turnSeqRef.current}`;

      if (!matchedQuestion) {
        setDraft("");
      }

      if (!runtime.geminiRuntimeImplemented) {
        appendTurnToThread(targetThreadId, undefined, {
          id: turnId,
          userPrompt: trimmed,
          periodLabel: currentPeriodLabel,
          matchedBrief,
          liveResponse: null,
          requestError: null,
        });
        setLiveAnnouncement(`Verified brief ready for ${trimmed}`);
        return;
      }

      // Live Milestone 4 /api/ai/chat transport path: server owns authoritative history by signed session + threadId
      const idempotencyKey = createSubmissionIdempotencyKey();
      const requestPayload = AnalystChatRequestSchema.safeParse({
        message: trimmed,
        contextType: "analyst_chat",
        threadId: targetThreadId,
        idempotencyKey,
        period: {
          preset: params.preset,
          startDate: params.startDate,
          endDate: params.endDate,
          granularity: params.granularity,
          compareMode: params.compareMode,
        },
      });

      if (!requestPayload.success) {
        setValidationError("Unable to validate chat request payload.");
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsSubmitting(true);

      const initialDraft = createEmptyStreamDraft();
      let latestDraft: AnalystStreamDraft = initialDraft;
      appendTurnToThread(targetThreadId, undefined, {
        id: turnId,
        userPrompt: trimmed,
        periodLabel: currentPeriodLabel,
        matchedBrief,
        liveResponse: null,
        requestError: null,
        streamingDraft: initialDraft,
      });

      try {
        const result = await consumeAnalystAiRequest({
          endpoint: runtime.chatEndpointPath,
          body: requestPayload.data,
          signal: controller.signal,
          onDraftChange: (nextDraft) => {
            latestDraft = nextDraft;
            updateTurnInThread(targetThreadId, turnId, (t) => ({
              ...t,
              streamingDraft: nextDraft,
            }));
          },
        });

        const body = result.payload;
        if (typeof body?.sessionTurnCount === "number") {
          setServerTurnCount(body.sessionTurnCount);
        }

        const responseTopic =
          body?.structuredNarrative?.primaryVisualTopic ?? topic;
        const resolvedBrief = domainBriefs[responseTopic] ?? matchedBrief;

        updateTurnInThread(
          targetThreadId,
          turnId,
          (t) => ({
            ...t,
            matchedBrief: resolvedBrief,
            liveResponse: body,
            streamingDraft: null,
            requestError:
              !result.ok || !body
                ? body?.errorMessage ??
                  `AI request returned HTTP ${result.httpStatus}. Deterministic ledger metrics remain shown below.`
                : null,
          }),
          body?.threadId
        );
        window.setTimeout(scrollToLatest, 30);
        setLiveAnnouncement(`Analysis ready for ${trimmed}`);
      } catch (error) {
        const hasPartialProgress = Boolean(
          latestDraft.directAnswer.trim() ||
            latestDraft.verifiedEvidence ||
            latestDraft.toolCalls.length > 0
        );
        if (error instanceof DOMException && error.name === "AbortError") {
          if (!hasPartialProgress) {
            removeTurnFromThread(targetThreadId, turnId);
            setDraft(trimmed);
            setValidationError("Request cancelled before completion.");
          } else {
            updateTurnInThread(targetThreadId, turnId, (t) => ({
              ...t,
              streamingDraft: null,
              liveResponse: latestDraft.verifiedEvidence
                ? {
                    status: "unavailable",
                    modelUsed: latestDraft.modelUsed,
                    interpretation: null,
                    structuredNarrative: null,
                    verifiedEvidence: latestDraft.verifiedEvidence,
                    toolCalls: latestDraft.toolCalls,
                    errorMessage: "Analysis stopped before verification completed.",
                  }
                : null,
              requestError: "Analysis stopped before verification completed.",
            }));
          }
        } else {
          updateTurnInThread(targetThreadId, turnId, (t) => ({
            ...t,
            streamingDraft: null,
            liveResponse: latestDraft.verifiedEvidence
              ? {
                  status: "unavailable",
                  modelUsed: latestDraft.modelUsed,
                  interpretation: null,
                  structuredNarrative: null,
                  verifiedEvidence: latestDraft.verifiedEvidence,
                  toolCalls: latestDraft.toolCalls,
                  errorMessage:
                    "Network error while reaching /api/ai/chat. Deterministic ledger metrics remain shown below.",
                }
              : null,
            requestError:
              "Network error while reaching /api/ai/chat. Deterministic ledger metrics remain shown below.",
          }));
        }
      } finally {
        abortControllerRef.current = null;
        setIsSubmitting(false);
      }
    },
    [
      activeThread.id,
      appendTurnToThread,
      currentPeriodLabel,
      domainBriefs,
      isOfflineBlocked,
      params.compareMode,
      params.endDate,
      params.granularity,
      params.preset,
      params.startDate,
      removeTurnFromThread,
      runtime.chatEndpointPath,
      runtime.geminiRuntimeImplemented,
      safeguards.maxMessageChars,
      safeguards.maxTurnsPerSession,
      scrollToLatest,
      turnsRemaining,
      updateTurnInThread,
    ]
  );

  // Handle newly navigated ?prompt=... deep links without discarding active browser threads
  React.useEffect(() => {
    if (!data.initialPrompt || data.initialPrompt === lastAppliedInitialPromptRef.current) {
      return;
    }
    const promptText = data.initialPrompt;
    lastAppliedInitialPromptRef.current = promptText;

    if (runtime.geminiRuntimeImplemented) {
      const alreadyPersisted = activeThread.turns.some(
        (t) =>
          t.userPrompt === promptText &&
          t.liveResponse?.status === "completed"
      );
      if (!alreadyPersisted && turnsRemaining > 0) {
        queueMicrotask(() => {
          void submitPrompt(promptText, null, { threadOverrideId: activeThread.id });
        });
      }
      return;
    }

    const topic = resolveAnalystTopicFromPrompt(promptText);
    const matchedBrief = data.domainBriefs[topic] ?? data.domainBriefs.general ?? null;
    turnSeqRef.current += 1;
    const newTurn: AnalystSessionTurn = {
      id: `url-prompt-${turnSeqRef.current}`,
      userPrompt: promptText,
      periodLabel: currentPeriodLabel,
      matchedBrief,
      liveResponse: null,
      requestError: null,
    };
    queueMicrotask(() => {
      appendTurnToThread(activeThreadId, undefined, newTurn);
    });
  }, [
    activeThread.id,
    activeThread.turns,
    activeThreadId,
    appendTurnToThread,
    currentPeriodLabel,
    data.domainBriefs,
    data.initialPrompt,
    runtime.geminiRuntimeImplemented,
    submitPrompt,
    turnsRemaining,
  ]);

  const handleRetryTurn = async (turn: AnalystSessionTurn) => {
    if (!runtime.geminiRuntimeImplemented || isSubmitting) return;
    const retryThreadId = activeThread.id;
    const requestPayload = AnalystChatRequestSchema.safeParse({
      message: turn.userPrompt,
      contextType: "analyst_chat",
      threadId: retryThreadId,
      idempotencyKey: createSubmissionIdempotencyKey(),
      period: {
        preset: params.preset,
        startDate: params.startDate,
        endDate: params.endDate,
        granularity: params.granularity,
        compareMode: params.compareMode,
      },
    });
    if (!requestPayload.success) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsSubmitting(true);

    const retryDraft = createEmptyStreamDraft();
    let latestDraft: AnalystStreamDraft = retryDraft;
    updateTurnInThread(retryThreadId, turn.id, (t) => ({
      ...t,
      liveResponse: null,
      requestError: null,
      streamingDraft: retryDraft,
    }));

    try {
      const result = await consumeAnalystAiRequest({
        endpoint: runtime.chatEndpointPath,
        body: requestPayload.data,
        signal: controller.signal,
        onDraftChange: (nextDraft) => {
          latestDraft = nextDraft;
          updateTurnInThread(retryThreadId, turn.id, (t) => ({
            ...t,
            streamingDraft: nextDraft,
          }));
        },
      });
      const body = result.payload;
      if (typeof body?.sessionTurnCount === "number") {
        setServerTurnCount(body.sessionTurnCount);
      }
      updateTurnInThread(
        retryThreadId,
        turn.id,
        (t) => ({
          ...t,
          liveResponse: body,
          streamingDraft: null,
          requestError:
            !result.ok || !body
              ? body?.errorMessage ?? `AI request returned HTTP ${result.httpStatus}.`
              : null,
        }),
        body?.threadId
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        updateTurnInThread(retryThreadId, turn.id, (t) => ({
          ...t,
          streamingDraft: null,
          requestError: "Analysis stopped before verification completed.",
        }));
      } else {
        updateTurnInThread(retryThreadId, turn.id, (t) => ({
          ...t,
          streamingDraft: null,
          liveResponse: latestDraft.verifiedEvidence
            ? {
                status: "unavailable",
                modelUsed: latestDraft.modelUsed,
                interpretation: null,
                structuredNarrative: null,
                verifiedEvidence: latestDraft.verifiedEvidence,
                toolCalls: latestDraft.toolCalls,
                errorMessage: "Network error while retrying /api/ai/chat.",
              }
            : t.liveResponse,
          requestError: "Network error while retrying /api/ai/chat.",
        }));
      }
    } finally {
      abortControllerRef.current = null;
      setIsSubmitting(false);
    }
  };

  const handleNewConversation = () => {
    if (turns.length === 0 || isSubmitting) return;
    const nextId = pickNextThreadId(threads);
    setThreads((prev) => [{ id: nextId, title: "New chat", turns: [] }, ...prev]);
    setActiveThreadId(nextId);
    setClearedBackup(null);
    setValidationError(null);
    setDraft("");
    textareaRef.current?.focus();
  };

  const handleClearCurrentThread = () => {
    if (turns.length === 0 || isSubmitting) return;
    setClearedBackup({ ...activeThread, turns: [...activeThread.turns] });
    setThreads((prev) =>
      prev.map((thread) =>
        thread.id !== activeThread.id
          ? thread
          : { ...thread, title: "Current conversation", turns: [] }
      )
    );
    setValidationError(null);
  };

  const handleUndoClear = () => {
    if (!clearedBackup) return;
    setThreads((prev) =>
      prev.map((thread) =>
        thread.id === clearedBackup.id ? clearedBackup : thread
      )
    );
    setClearedBackup(null);
  };

  const handleReusePrompt = (promptText: string) => {
    setDraft(promptText);
    setValidationError(null);
    textareaRef.current?.focus();
  };

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void submitPrompt(draft, null);
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitPrompt(draft, null);
    }
  };

  const primaryStarters = suggestedQuestions.slice(0, 4);
  const secondaryStarters = suggestedQuestions.slice(4);

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col">
      {/* Compact Top Context & Sources Bar */}
      <AnalystContextControls
        data={data}
        period={overview?.period ?? null}
        bounds={bounds}
        threads={threads.map((t) => ({
          id: t.id,
          title: t.title,
          turnCount: t.turns.length,
        }))}
        activeThreadId={activeThread.id}
        hasActiveTurns={turns.length > 0}
        isSubmitting={isSubmitting}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
        onSelectThread={(id) => {
          setActiveThreadId(id);
          setClearedBackup(null);
        }}
        onNewConversation={handleNewConversation}
        onClearThread={handleClearCurrentThread}
      />

      {/* Screen-reader turnaround announcement without reading full tables */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Undo Clear Notification */}
      {clearedBackup ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-border bg-surface-subtle px-3.5 py-2 text-xs text-ink-secondary">
          <span>Conversation cleared from this view.</span>
          <Button type="button" variant="outline" size="sm" onClick={handleUndoClear}>
            <Undo2 className="size-3.5" aria-hidden="true" />
            <span>Undo</span>
          </Button>
        </div>
      ) : null}

      {/* Main Conversation Stream */}
      <div className="flex flex-1 flex-col">
        {isOfflineBlocked ? (
          <div className="my-auto py-8">
            <ErrorState
              title="Live MONARCH ledger unavailable"
              description={
                snapshotError ??
                "Unable to retrieve verified PostgreSQL metrics right now."
              }
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => router.refresh()}
                >
                  Retry connection
                </Button>
              }
            />
          </div>
        ) : turns.length === 0 ? (
          /* Empty State: Centered Minimal Conversation Welcome (Always Above the Fold) */
          <div className="my-auto flex flex-col items-center justify-center py-6 text-center sm:py-10">
            <div className="mb-3 inline-flex size-10 items-center justify-center rounded-full border border-brand-border bg-brand-subtle text-brand">
              <Sparkles className="size-5" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-ink">
              Ask MONARCH Analyst
            </h2>
            <p className="mt-1.5 max-w-[54ch] text-sm leading-relaxed text-ink-secondary">
              Explore revenue, margin shifts, product profit, stockout alerts, and paid
              campaigns for{" "}
              <span className="font-numeric font-medium text-ink">{currentPeriodLabel}</span>.
            </p>

            {!runtime.geminiRuntimeImplemented ? (
              <p className="mt-2.5 text-xs text-ink-muted">
                Guided Brief Mode active (live AI synthesis offline) ·{" "}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="font-medium text-brand underline underline-offset-4 hover:text-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  View snapshot &amp; sources
                </button>
              </p>
            ) : null}

            {/* Balanced 2x2 Primary Starter Prompts + "More topics" progressive reveal */}
            <div className="mt-6 w-full space-y-2.5 text-left">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {primaryStarters.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isSubmitting || turnsRemaining === 0}
                    onClick={() => void submitPrompt(item.prompt, item)}
                    className="flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border border-border bg-surface-subtle/60 px-3.5 py-3 text-left transition-colors hover:border-brand-border hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="text-xs font-medium text-brand">{item.category}</span>
                    <span className="text-sm leading-snug text-ink">{item.prompt}</span>
                  </button>
                ))}
              </div>

              {secondaryStarters.length > 0 ? (
                <div className="flex flex-col items-center pt-1">
                  <button
                    type="button"
                    aria-expanded={showMoreTopics}
                    onClick={() => setShowMoreTopics((v) => !v)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8"
                  >
                    <span>
                      {showMoreTopics
                        ? "Fewer topics"
                        : `More topics (${secondaryStarters.length})`}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform",
                        showMoreTopics && "rotate-180"
                      )}
                      aria-hidden="true"
                    />
                  </button>

                  {showMoreTopics ? (
                    <div className="mt-2 grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
                      {secondaryStarters.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isSubmitting || turnsRemaining === 0}
                          onClick={() => void submitPrompt(item.prompt, item)}
                          className="flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border border-border bg-surface-subtle/45 px-3 py-2.5 text-left transition-colors hover:border-brand-border hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                        >
                          <span className="text-xs font-medium text-brand">{item.category}</span>
                          <span className="text-xs leading-snug text-ink">{item.prompt}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          /* Open-Canvas Multi-Turn Transcript */
          <div
            aria-label="Analyst conversation transcript"
            className="flex-1 space-y-6 py-5"
          >
            {turns.map((turn, index) => {
              const prevTurn = index > 0 ? turns[index - 1] : null;
              const showPeriodDivider = Boolean(
                prevTurn && prevTurn.periodLabel !== turn.periodLabel
              );
              return (
                <AnalystResponseCard
                  key={turn.id}
                  turn={turn}
                  showPeriodDivider={showPeriodDivider}
                  onSelectFollowUp={(followUp) => void submitPrompt(followUp, null)}
                  onReusePrompt={handleReusePrompt}
                  onRetryTurn={handleRetryTurn}
                  disabledActions={isSubmitting || turnsRemaining === 0}
                />
              );
            })}

            {isSubmitting && !hasStreamingTurn ? (
              <div
                role="status"
                className="flex items-center gap-2.5 py-2 text-xs text-ink-secondary"
              >
                <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
                <span>Analyzing verified MONARCH ledgers...</span>
              </div>
            ) : null}

            <div ref={bottomMarkerRef} />
          </div>
        )}
      </div>

      {/* Primary Docked Message Composer (Always Visible Above Fold & Bottom of Thread) */}
      <div className="sticky bottom-0 z-20 bg-canvas pb-1 pt-2">
        {showComposerPrompts && turns.length > 0 ? (
          <div
            aria-label="Quick executive prompts"
            className="mb-2 flex flex-wrap gap-1.5 rounded-lg border border-border bg-surface p-2.5 shadow-sm"
          >
            {suggestedQuestions.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={isSubmitting || turnsRemaining === 0}
                onClick={() => void submitPrompt(item.prompt, item)}
                className="inline-flex min-h-11 items-center rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-left text-xs text-ink transition-colors hover:border-brand-border hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8"
              >
                {item.prompt}
              </button>
            ))}
          </div>
        ) : null}

        <form onSubmit={handleFormSubmit} className="space-y-1.5">
          <div className="rounded-xl border border-border-control bg-surface-subtle px-3.5 pb-2.5 pt-3 shadow-xs transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
            <label htmlFor="analyst-prompt-input" className="sr-only">
              Ask MONARCH Analyst
            </label>
            <textarea
              ref={textareaRef}
              id="analyst-prompt-input"
              value={draft}
              disabled={isSubmitting || turnsRemaining === 0 || isOfflineBlocked}
              aria-invalid={Boolean(validationError) || isOverLimit}
              aria-describedby={validationError ? "analyst-composer-error" : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={handleComposerKeyDown}
              rows={2}
              placeholder="Ask a question about revenue, margins, stockouts, or campaigns... (/ to focus)"
              className="max-h-40 w-full resize-y bg-transparent text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                {turns.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={showComposerPrompts}
                    onClick={() => setShowComposerPrompts((v) => !v)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-8"
                  >
                    <span>Prompts</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform",
                        showComposerPrompts && "rotate-180"
                      )}
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <span>Ex-VAT · Grounded in PostgreSQL</span>
                )}

                {charCount >= 1000 || isOverLimit ? (
                  <span
                    className={cn(
                      "font-numeric",
                      isOverLimit ? "font-semibold text-negative" : "text-warning"
                    )}
                  >
                    {charCount.toLocaleString("en-NG")} /{" "}
                    {safeguards.maxMessageChars.toLocaleString("en-NG")}
                  </span>
                ) : null}

                {turnsRemaining <= 5 ? (
                  <span className="font-numeric text-warning">
                    {turnsRemaining} turns left
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {isSubmitting ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => abortControllerRef.current?.abort()}
                  >
                    <Square className="size-3 fill-current" aria-hidden="true" />
                    <span>Stop</span>
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!canSubmit}
                    aria-label="Send question"
                  >
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                    <span>Send</span>
                  </Button>
                )}
              </div>
            </div>
          </div>

          {validationError || isOverLimit ? (
            <p
              id="analyst-composer-error"
              role="alert"
              className="px-1 text-xs font-medium text-negative"
            >
              {validationError ??
                `Message exceeds ${safeguards.maxMessageChars.toLocaleString("en-NG")}-character limit.`}
            </p>
          ) : null}
        </form>
      </div>
    </div>
  );
}
