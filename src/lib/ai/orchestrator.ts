import {
  createPartFromFunctionResponse,
  FunctionCallingConfigMode,
  type Content,
  type FunctionCall,
  type Part,
} from "@google/genai";
import {
  GeminiNarrativeOutputSchema,
  type AnalystChatApiResponse,
  type AnalystChatRequest,
  type GeminiNarrativeOutput,
} from "@/lib/analyst/analyst-contract";
import type { DatasetContextInfo } from "@/lib/db/queries/reporting";
import { resolveReportingPeriod } from "@/lib/finance/period";
import {
  AI_MODEL_TIMEOUT_MS,
  classifyGeminiError,
  createServerGeminiInvoker,
  isStreamAbortError,
  type GeminiErrorCategory,
  type GeminiModelInvoker,
  type GeminiRawResponse,
} from "@/lib/ai/client";
import {
  DISPATCHER_DEFAULT_LIMITS,
  ToolExecutionDispatcher,
  type DispatchedToolOutcome,
  type ToolExecutorOverride,
} from "@/lib/ai/dispatcher";
import { buildVerifiedEvidenceFromOutcomes } from "@/lib/ai/evidence-builder";
import {
  buildAnalystSystemInstruction,
  GEMINI_NARRATIVE_RESPONSE_SCHEMA,
} from "@/lib/ai/prompts";
import { applyPostGenerationFidelityGuard } from "@/lib/ai/response-guard";
import type { AnalystStreamEvent } from "@/lib/ai/stream-events";
import { IncrementalNarrativeJsonExtractor } from "@/lib/ai/stream-json-extractor";
import { GEMINI_TOOL_DECLARATIONS } from "@/lib/ai/tools";

export const AI_MAX_INVESTIGATION_ROUNDS = 4;
export const AI_OVERALL_TURN_DEADLINE_MS = 50_000;
export const AI_MAX_OUTPUT_TOKENS = 4096;

export type NarrativeParseFailureCategory =
  | "empty_response"
  | "truncated_json"
  | "invalid_json"
  | "schema_validation_failed";

export interface NarrativeParseDiagnostics {
  ok: true;
  narrative: GeminiNarrativeOutput;
  charCount: number;
}

export interface NarrativeParseFailure {
  ok: false;
  failureKind: NarrativeParseFailureCategory;
  charCount: number;
  finishReason?: string;
  parseError?: string;
  zodIssues?: Array<{ path: string; code: string; message: string }>;
}

export type NarrativeParseResult = NarrativeParseDiagnostics | NarrativeParseFailure;

export interface SafeOrchestrationDiagnostics {
  model: string;
  stage: string;
  providerStatus: number | null;
  errorCategory: GeminiErrorCategory | "parse_error" | "none";
  finishReason?: string;
  hasText: boolean;
  responseCharCount: number;
  parseFailureCategory?: NarrativeParseFailureCategory | null;
  zodErrorDetails?: Array<{ path: string; code: string; message: string }>;
  fallbackAttempted: boolean;
  fallbackOutcome: string | null;
}

export interface OrchestrateTurnInput {
  request: AnalystChatRequest;
  threadId: string;
  datasetContext: DatasetContextInfo;
  trustedHistory: Content[];
  modelConfig?: {
    primaryModel: string;
    fallbackModel?: string;
    invoke: GeminiModelInvoker;
  };
  toolExecutorOverride?: ToolExecutorOverride;
  maxModelTimeoutMs?: number;
  maxOverallTurnMs?: number;
  onEvent?: (event: AnalystStreamEvent) => void;
  abortSignal?: AbortSignal;
}

export interface OrchestrateTurnResult {
  response: AnalystChatApiResponse;
  outcomes: DispatchedToolOutcome[];
  periodWindow: string;
  failureCategory:
    | "none"
    | "timeout"
    | "empty"
    | "truncated"
    | "malformed"
    | "provider"
    | "non_retryable"
    | "aborted";
  diagnostics?: SafeOrchestrationDiagnostics;
}

/**
 * Extracts clean JSON candidate from fenced markdown blocks or surrounding prose
 * using quote/escape-aware balanced brace scanning.
 */
function extractJsonCandidate(rawText: string): {
  candidate: string;
  looksTruncated: boolean;
} {
  const trimmed = rawText.trim();
  const fullFence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fullFence?.[1]) {
    return { candidate: fullFence[1].trim(), looksTruncated: false };
  }

  const embeddedFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (embeddedFence?.[1]) {
    return { candidate: embeddedFence[1].trim(), looksTruncated: false };
  }

  // Handle fenced markdown that was truncated before closing ```
  const openFence = trimmed.match(/^```(?:json)?\s*([\s\S]+)$/i);
  const scanTarget = openFence?.[1]?.trim() ?? trimmed;

  const firstBrace = scanTarget.indexOf("{");
  if (firstBrace === -1) {
    return { candidate: scanTarget, looksTruncated: false };
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = firstBrace; i < scanTarget.length; i += 1) {
    const ch = scanTarget[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return {
          candidate: scanTarget.slice(firstBrace, i + 1),
          looksTruncated: false,
        };
      }
    }
  }

  return {
    candidate: scanTarget.slice(firstBrace),
    looksTruncated: depth > 0 || inString,
  };
}

const VALID_BASE_ROUTES = new Set([
  "/dashboard",
  "/sales",
  "/inventory",
  "/marketing",
  "/reports",
]);

function normalizeRouteHref(rawHref: unknown): unknown {
  if (typeof rawHref !== "string") return rawHref;
  const trimmed = rawHref.trim();
  if (trimmed.startsWith("/products")) return "/inventory";
  if (trimmed.startsWith("/reports/pnl")) return "/reports";
  const basePath = trimmed.split(/[?#]/, 1)[0] ?? trimmed;
  return VALID_BASE_ROUTES.has(basePath) ? basePath : rawHref;
}

function normalizeCandidateNarrativeJson(rawObj: unknown): unknown {
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
    return rawObj;
  }
  const clone: Record<string, unknown> = { ...(rawObj as Record<string, unknown>) };

  if (clone.executiveSummary === undefined) {
    clone.executiveSummary = null;
  }
  if (clone.periodComparisonSummary === undefined) {
    clone.periodComparisonSummary = null;
  }

  if (Array.isArray(clone.possibleExplanations)) {
    clone.possibleExplanations = clone.possibleExplanations.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0
    );
  }
  if (Array.isArray(clone.uncertaintiesAndLimitations)) {
    clone.uncertaintiesAndLimitations = clone.uncertaintiesAndLimitations.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0
    );
  }
  if (Array.isArray(clone.recommendations)) {
    clone.recommendations = clone.recommendations.map((r) => {
      if (!r || typeof r !== "object" || Array.isArray(r)) return r;
      const item = { ...(r as Record<string, unknown>) };
      item.href = normalizeRouteHref(item.href);
      return item;
    });
  }

  return clone;
}

/**
 * Parses and validates model text against `GeminiNarrativeOutputSchema`,
 * distinguishing empty output, truncated JSON, invalid JSON, and Zod schema failures.
 */
export function parseAndValidateNarrativeWithDiagnostics(
  rawText: string | undefined,
  finishReason?: string
): NarrativeParseResult {
  const charCount = rawText?.length ?? 0;
  if (!rawText || !rawText.trim()) {
    return {
      ok: false,
      failureKind: "empty_response",
      charCount: 0,
      finishReason,
    };
  }

  const { candidate, looksTruncated } = extractJsonCandidate(rawText);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(candidate);
  } catch (err) {
    const parseMessage = err instanceof Error ? err.message : String(err);
    const truncated =
      looksTruncated ||
      finishReason === "MAX_TOKENS" ||
      /unexpected end of json|unterminated string/i.test(parseMessage);

    return {
      ok: false,
      failureKind: truncated ? "truncated_json" : "invalid_json",
      charCount,
      finishReason,
      parseError: parseMessage,
    };
  }

  const normalized = normalizeCandidateNarrativeJson(parsedJson);
  const validated = GeminiNarrativeOutputSchema.safeParse(normalized);
  if (!validated.success) {
    return {
      ok: false,
      failureKind: "schema_validation_failed",
      charCount,
      finishReason,
      zodIssues: validated.error.issues.map((iss) => ({
        path: iss.path.join(".") || "(root)",
        code: iss.code,
        message: iss.message,
      })),
    };
  }

  return {
    ok: true,
    narrative: validated.data,
    charCount,
  };
}

export function tryParseGeminiNarrative(
  rawText: string | undefined
): GeminiNarrativeOutput | null {
  const res = parseAndValidateNarrativeWithDiagnostics(rawText);
  return res.ok ? res.narrative : null;
}

function logSafeDiagnostics(diag: SafeOrchestrationDiagnostics): void {
  console.warn("[MONARCH_AI_DIAG]", JSON.stringify(diag));
}

function buildModelTurnContent(
  response: GeminiRawResponse,
  functionCalls: readonly FunctionCall[]
): Content {
  if (
    response.modelContent &&
    Array.isArray(response.modelContent.parts) &&
    response.modelContent.parts.length > 0
  ) {
    return {
      role: "model",
      parts: response.modelContent.parts,
    };
  }
  return {
    role: "model",
    parts: functionCalls.map((fc) => ({ functionCall: fc })),
  };
}

function buildFunctionResponseParts(
  functionCalls: readonly FunctionCall[],
  outcomes: readonly DispatchedToolOutcome[]
): Part[] {
  return functionCalls.map((fc, idx) => {
    const outcome = outcomes[idx];
    const callName = fc.name ?? outcome?.toolName ?? "unknown";
    const callId = fc.id ?? "";

    const responseObj: Record<string, unknown> = outcome?.succeeded
      ? { output: outcome.resultPayload }
      : {
          error:
            outcome?.errorMessage ??
            outcome?.errorCode ??
            "Tool call rejected or failed cleanly.",
          errorCode: outcome?.errorCode ?? "TOOL_VALIDATION_ERROR",
        };

    return createPartFromFunctionResponse(callId, callName, responseObj);
  });
}

function buildSynthesisContents(
  turnContents: readonly Content[],
  lastTextCandidate: string | undefined
): Content[] {
  if (lastTextCandidate && lastTextCandidate.trim().length > 0) {
    return [
      ...turnContents,
      { role: "model", parts: [{ text: lastTextCandidate }] },
      {
        role: "user",
        parts: [
          {
            text: "Format your final grounded response strictly matching the JSON output schema using only verified figures from retrieved tools.",
          },
        ],
      },
    ];
  }

  const synthDirective: Part = {
    text: "Synthesize your final grounded JSON response now using strictly the verified figures retrieved so far. Note any uninvestigated limitations explicitly.",
  };

  // Avoid creating two consecutive role:'user' turns when turnContents already ends with functionResponse
  const lastTurn = turnContents[turnContents.length - 1];
  if (lastTurn && lastTurn.role === "user") {
    return [
      ...turnContents.slice(0, -1),
      {
        role: "user",
        parts: [...(lastTurn.parts ?? []), synthDirective],
      },
    ];
  }

  return [
    ...turnContents,
    { role: "user", parts: [synthDirective] },
  ];
}

function userFacingParseErrorMessage(failure: NarrativeParseFailure): string {
  if (failure.failureKind === "empty_response") {
    return failure.finishReason && failure.finishReason !== "STOP"
      ? `The AI model returned no narrative content (finish reason: ${failure.finishReason}). Please retry.`
      : "The AI model returned an empty response without completing analysis. Please retry.";
  }
  if (failure.failureKind === "truncated_json") {
    return "The AI model response was truncated before finishing structured JSON output. Please retry or narrow the question.";
  }
  if (failure.failureKind === "schema_validation_failed") {
    return "The AI model output violated required analyst schema constraints and could not be verified.";
  }
  return "The AI model returned an improperly formatted response that could not be verified.";
}

/**
 * Executes the bounded multi-round Gemini reasoning + read-only BI tool loop,
 * enforces fallback policy, deterministically constructs verified evidence,
 * and validates post-generation numeric and accounting fidelity.
 */
export async function orchestrateAnalystTurn(
  input: OrchestrateTurnInput
): Promise<OrchestrateTurnResult> {
  const { request, threadId, datasetContext, trustedHistory } = input;

  const modelRuntime = input.modelConfig ?? createServerGeminiInvoker();
  const perModelTimeoutMs = input.maxModelTimeoutMs ?? AI_MODEL_TIMEOUT_MS;
  const overallTurnMs = input.maxOverallTurnMs ?? AI_OVERALL_TURN_DEADLINE_MS;
  const turnStartedAt = Date.now();

  const bounds = {
    earliestDate: datasetContext.earliestDate,
    asOfDate: datasetContext.asOfDate,
  };
  const resolvedPeriod = resolveReportingPeriod({
    preset: request.period.preset,
    startDate: request.period.startDate,
    endDate: request.period.endDate,
    granularity: request.period.granularity ?? "monthly",
    compareMode: request.period.compareMode,
    bounds,
  });
  const periodWindow = `${resolvedPeriod.startDate} to ${resolvedPeriod.endDate}`;

  const systemInstruction = buildAnalystSystemInstruction({
    contextType: request.contextType,
    datasetContext,
    activePeriod: {
      preset: resolvedPeriod.preset,
      startDate: resolvedPeriod.startDate,
      endDate: resolvedPeriod.endDate,
      granularity: resolvedPeriod.granularity,
      compareMode: resolvedPeriod.comparison.mode,
    },
    explainTarget: request.explainTarget,
  });

  const dispatcher = new ToolExecutionDispatcher({
    limits: DISPATCHER_DEFAULT_LIMITS,
    datasetContext,
    executorOverride: input.toolExecutorOverride,
  });

  const allOutcomes: DispatchedToolOutcome[] = [];
  const turnContents: Content[] = [
    ...trustedHistory,
    { role: "user", parts: [{ text: request.message.trim() }] },
  ];

  let activeModel = modelRuntime.primaryModel;
  let fallbackUsed = false;
  let fallbackOutcome: string | null = null;
  let currentStage = "tool_round_1";

  const createAbortError = (): Error => {
    const err = new Error("MONARCH_STREAM_ABORTED");
    err.name = "AbortError";
    return err;
  };

  const jsonExtractor = new IncrementalNarrativeJsonExtractor();
  let streamedProseCount = 0;
  let emittedProvenanceCount = 0;

  const emitEvent = (event: AnalystStreamEvent) => {
    if (!input.abortSignal?.aborted) {
      input.onEvent?.(event);
    }
  };

  const resetDraftIfStreamed = (reason: "synthesis_pass" | "fallback_model") => {
    jsonExtractor.reset();
    if (streamedProseCount > 0) {
      streamedProseCount = 0;
      emitEvent({ type: "reset_draft", reason });
    }
  };

  const handleTextDelta = input.onEvent
    ? (chunkDelta: string) => {
        if (input.abortSignal?.aborted) return;
        const deltas = jsonExtractor.feed(chunkDelta);
        for (const item of deltas) {
          streamedProseCount += 1;
          emitEvent({
            type: "text_delta",
            section: item.section,
            delta: item.delta,
          });
        }
      }
    : undefined;

  const callModelWithPolicy = async (
    stageLabel: string,
    stepContents: Content[],
    config: Parameters<GeminiModelInvoker>[0]["config"],
    onTextDelta?: (delta: string) => void
  ): Promise<GeminiRawResponse> => {
    if (input.abortSignal?.aborted) {
      throw createAbortError();
    }
    currentStage = stageLabel;
    const remainingMs = overallTurnMs - (Date.now() - turnStartedAt);
    if (remainingMs <= 500) {
      throw new Error("MONARCH_MODEL_TIMEOUT");
    }

    const timeoutMs = Math.min(perModelTimeoutMs, remainingMs);
    try {
      return await modelRuntime.invoke({
        model: activeModel,
        contents: stepContents,
        config,
        timeoutMs,
        onTextDelta,
        abortSignal: input.abortSignal,
      });
    } catch (primaryErr) {
      if (isStreamAbortError(primaryErr) || input.abortSignal?.aborted) {
        throw primaryErr;
      }

      const classified = classifyGeminiError(primaryErr);
      const canFallback =
        !fallbackUsed &&
        Boolean(modelRuntime.fallbackModel) &&
        modelRuntime.fallbackModel !== activeModel &&
        (classified.category === "transient_provider" ||
          classified.category === "timeout");

      if (!canFallback || !modelRuntime.fallbackModel) {
        throw primaryErr;
      }

      const fallbackRemainingMs = overallTurnMs - (Date.now() - turnStartedAt);
      if (fallbackRemainingMs <= 500) {
        throw primaryErr;
      }

      fallbackUsed = true;
      const failedPrimaryModel = activeModel;
      activeModel = modelRuntime.fallbackModel;
      fallbackOutcome = `switched_from_${failedPrimaryModel}_on_${classified.httpStatus ?? classified.category}`;

      logSafeDiagnostics({
        model: failedPrimaryModel,
        stage: stageLabel,
        providerStatus: classified.httpStatus,
        errorCategory: classified.category,
        hasText: false,
        responseCharCount: 0,
        parseFailureCategory: null,
        fallbackAttempted: true,
        fallbackOutcome: `invoking_${activeModel}`,
      });

      resetDraftIfStreamed("fallback_model");
      emitEvent({
        type: "status",
        phase: stageLabel.includes("synthesis") ? "synthesizing" : "checking_tools",
        message: `Primary model paused; continuing with backup model (${activeModel})...`,
        model: activeModel,
      });

      return await modelRuntime.invoke({
        model: activeModel,
        contents: stepContents,
        config,
        timeoutMs: Math.min(perModelTimeoutMs, fallbackRemainingMs),
        onTextDelta,
        abortSignal: input.abortSignal,
      });
    }
  };

  let narrative: GeminiNarrativeOutput | null = null;
  let lastParseFailure: NarrativeParseFailure | null = null;
  let incompleteInvestigationNotice: string | null = null;

  try {
    if (input.abortSignal?.aborted) {
      throw createAbortError();
    }

    let lastTextCandidate: string | undefined;

    for (let round = 1; round <= AI_MAX_INVESTIGATION_ROUNDS; round += 1) {
      if (input.abortSignal?.aborted) {
        throw createAbortError();
      }
      jsonExtractor.reset();
      emitEvent({
        type: "status",
        phase: "checking_tools",
        message:
          round === 1
            ? "Inspecting question and retrieving verified ledger tools..."
            : `Running follow-up verification round ${round}...`,
        round,
        model: activeModel,
      });

      const response = await callModelWithPolicy(
        `tool_round_${round}`,
        turnContents,
        {
          systemInstruction,
          temperature: 0.2,
          maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
          tools: [{ functionDeclarations: [...GEMINI_TOOL_DECLARATIONS] }],
          toolConfig: {
            functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO },
          },
        },
        handleTextDelta
      );

      const functionCalls = response.functionCalls ?? [];
      if (functionCalls.length === 0) {
        lastTextCandidate = response.text;
        const parsedDirect = parseAndValidateNarrativeWithDiagnostics(
          response.text,
          response.finishReason
        );
        if (parsedDirect.ok) {
          narrative = parsedDirect.narrative;
        } else {
          lastParseFailure = parsedDirect;
          logSafeDiagnostics({
            model: activeModel,
            stage: `direct_parse_round_${round}`,
            providerStatus: 200,
            errorCategory: "parse_error",
            finishReason: parsedDirect.finishReason,
            hasText: parsedDirect.charCount > 0,
            responseCharCount: parsedDirect.charCount,
            parseFailureCategory: parsedDirect.failureKind,
            zodErrorDetails: parsedDirect.zodIssues,
            fallbackAttempted: fallbackUsed,
            fallbackOutcome,
          });
        }
        break;
      }

      if (input.abortSignal?.aborted) {
        throw createAbortError();
      }

      const outcomes = await dispatcher.executeRound(
        functionCalls.map((fc) => ({
          name: fc.name,
          args: fc.args ?? {},
        }))
      );
      allOutcomes.push(...outcomes);

      if (input.abortSignal?.aborted) {
        throw createAbortError();
      }

      const currentProvenance = dispatcher.getProvenance();
      for (let i = emittedProvenanceCount; i < currentProvenance.length; i += 1) {
        emitEvent({
          type: "tool_result",
          provenance: currentProvenance[i]!,
        });
      }
      emittedProvenanceCount = currentProvenance.length;
      if (input.onEvent && allOutcomes.length > 0) {
        emitEvent({
          type: "evidence",
          verifiedEvidence: buildVerifiedEvidenceFromOutcomes(
            allOutcomes,
            "general"
          ),
          toolCalls: currentProvenance,
        });
      }

      turnContents.push(buildModelTurnContent(response, functionCalls));
      turnContents.push({
        role: "user",
        parts: buildFunctionResponseParts(functionCalls, outcomes),
      });

      const budgetHit = outcomes.some(
        (o) =>
          o.errorCode === "TOOL_BUDGET_EXCEEDED" ||
          o.errorCode === "MAX_ROUNDS_EXCEEDED"
      );
      if (budgetHit) {
        incompleteInvestigationNotice =
          "Investigation reached the per-turn tool execution limit before completing all follow-up lookups; results reflect retrieved verified data only.";
        break;
      }

      if (round === AI_MAX_INVESTIGATION_ROUNDS) {
        incompleteInvestigationNotice =
          "Investigation reached the maximum 4-round tool depth limit; synthesis summarizes only evidence retrieved within those rounds.";
      }
    }

    // Perform bounded structured-output synthesis if text wasn't already valid schema JSON
    if (!narrative) {
      if (input.abortSignal?.aborted) {
        throw createAbortError();
      }

      resetDraftIfStreamed("synthesis_pass");
      emitEvent({
        type: "status",
        phase: "synthesizing",
        message: "Drafting structured explanation from verified figures...",
        model: activeModel,
      });

      const synthesisPrompt = buildSynthesisContents(
        turnContents,
        lastTextCandidate
      );

      const synthConfig = {
        systemInstruction,
        temperature: 0.1,
        maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        responseSchema: GEMINI_NARRATIVE_RESPONSE_SCHEMA,
        tools: [{ functionDeclarations: [...GEMINI_TOOL_DECLARATIONS] }],
        toolConfig: {
          functionCallingConfig: { mode: FunctionCallingConfigMode.NONE },
        },
      };

      const synthResponse = await callModelWithPolicy(
        "structured_synthesis",
        synthesisPrompt,
        synthConfig,
        handleTextDelta
      );
      const synthParsed = parseAndValidateNarrativeWithDiagnostics(
        synthResponse.text,
        synthResponse.finishReason
      );

      if (synthParsed.ok) {
        narrative = synthParsed.narrative;
        lastParseFailure = null;
      } else {
        lastParseFailure = synthParsed;
        logSafeDiagnostics({
          model: activeModel,
          stage: "structured_synthesis",
          providerStatus: 200,
          errorCategory: "parse_error",
          finishReason: synthParsed.finishReason,
          hasText: synthParsed.charCount > 0,
          responseCharCount: synthParsed.charCount,
          parseFailureCategory: synthParsed.failureKind,
          zodErrorDetails: synthParsed.zodIssues,
          fallbackAttempted: fallbackUsed,
          fallbackOutcome,
        });

        // Single recovery attempt on configured fallback model when not yet attempted
        if (
          !fallbackUsed &&
          modelRuntime.fallbackModel &&
          modelRuntime.fallbackModel !== activeModel
        ) {
          fallbackUsed = true;
          const prevModel = activeModel;
          activeModel = modelRuntime.fallbackModel;
          fallbackOutcome = `switched_from_${prevModel}_on_${synthParsed.failureKind}`;

          resetDraftIfStreamed("fallback_model");
          emitEvent({
            type: "status",
            phase: "synthesizing",
            message: `Re-drafting structured analysis on backup model (${activeModel})...`,
            model: activeModel,
          });

          const retrySynth = await callModelWithPolicy(
            "fallback_synthesis",
            synthesisPrompt,
            synthConfig,
            handleTextDelta
          );
          const retryParsed = parseAndValidateNarrativeWithDiagnostics(
            retrySynth.text,
            retrySynth.finishReason
          );
          if (retryParsed.ok) {
            narrative = retryParsed.narrative;
            lastParseFailure = null;
            fallbackOutcome = `${fallbackOutcome}_recovered`;
          } else {
            lastParseFailure = retryParsed;
            fallbackOutcome = `${fallbackOutcome}_failed_${retryParsed.failureKind}`;
            logSafeDiagnostics({
              model: activeModel,
              stage: "fallback_synthesis",
              providerStatus: 200,
              errorCategory: "parse_error",
              finishReason: retryParsed.finishReason,
              hasText: retryParsed.charCount > 0,
              responseCharCount: retryParsed.charCount,
              parseFailureCategory: retryParsed.failureKind,
              zodErrorDetails: retryParsed.zodIssues,
              fallbackAttempted: true,
              fallbackOutcome,
            });
          }
        }
      }
    }
  } catch (err) {
    if (isStreamAbortError(err) || input.abortSignal?.aborted) {
      return {
        response: {
          status: "unavailable",
          threadId,
          modelUsed: activeModel,
          interpretation: null,
          structuredNarrative: null,
          verifiedEvidence: buildVerifiedEvidenceFromOutcomes(
            allOutcomes,
            "general"
          ),
          toolCalls: dispatcher.getProvenance(),
          errorMessage: "Analysis stream cancelled.",
        },
        outcomes: allOutcomes,
        periodWindow,
        failureCategory: "aborted",
      };
    }

    const classified = classifyGeminiError(err);
    const diag: SafeOrchestrationDiagnostics = {
      model: activeModel,
      stage: currentStage,
      providerStatus: classified.httpStatus,
      errorCategory: classified.category,
      hasText: false,
      responseCharCount: 0,
      parseFailureCategory: null,
      fallbackAttempted: fallbackUsed,
      fallbackOutcome: fallbackOutcome ?? (fallbackUsed ? "failed_on_fallback" : null),
    };
    logSafeDiagnostics(diag);

    const partialEvidence = buildVerifiedEvidenceFromOutcomes(
      allOutcomes,
      "general"
    );
    return {
      response: {
        status: "unavailable",
        threadId,
        modelUsed: activeModel,
        interpretation: null,
        structuredNarrative: null,
        verifiedEvidence: partialEvidence,
        toolCalls: dispatcher.getProvenance(),
        errorMessage: classified.safeMessage,
      },
      outcomes: allOutcomes,
      periodWindow,
      failureCategory:
        classified.category === "timeout"
          ? "timeout"
          : classified.category === "transient_provider"
            ? "provider"
            : "non_retryable",
      diagnostics: diag,
    };
  }

  if (!narrative) {
    const failure = lastParseFailure ?? {
      ok: false as const,
      failureKind: "invalid_json" as const,
      charCount: 0,
    };
    const diag: SafeOrchestrationDiagnostics = {
      model: activeModel,
      stage: currentStage,
      providerStatus: 200,
      errorCategory: "parse_error",
      finishReason: failure.finishReason,
      hasText: failure.charCount > 0,
      responseCharCount: failure.charCount,
      parseFailureCategory: failure.failureKind,
      zodErrorDetails: failure.zodIssues,
      fallbackAttempted: fallbackUsed,
      fallbackOutcome,
    };

    const mappedCategory: OrchestrateTurnResult["failureCategory"] =
      failure.failureKind === "empty_response"
        ? "empty"
        : failure.failureKind === "truncated_json"
          ? "truncated"
          : "malformed";

    const partialEvidence = buildVerifiedEvidenceFromOutcomes(
      allOutcomes,
      "general"
    );
    return {
      response: {
        status: "unavailable",
        threadId,
        modelUsed: activeModel,
        interpretation: null,
        structuredNarrative: null,
        verifiedEvidence: partialEvidence,
        toolCalls: dispatcher.getProvenance(),
        errorMessage: userFacingParseErrorMessage(failure),
      },
      outcomes: allOutcomes,
      periodWindow,
      failureCategory: mappedCategory,
      diagnostics: diag,
    };
  }

  emitEvent({
    type: "status",
    phase: "verifying",
    message: "Verifying narrative consistency against ledger evidence...",
    model: activeModel,
  });

  const rawEvidence = buildVerifiedEvidenceFromOutcomes(
    allOutcomes,
    narrative.primaryVisualTopic
  );

  const guarded = applyPostGenerationFidelityGuard({
    narrative,
    outcomes: allOutcomes,
    verifiedEvidence: rawEvidence,
    incompleteInvestigationNotice,
  });

  const combinedWhatHappened = guarded.narrative.executiveSummary
    ? `${guarded.narrative.directAnswer}\n\n${guarded.narrative.executiveSummary}`
    : guarded.narrative.directAnswer;

  return {
    response: {
      status: "completed",
      threadId,
      modelUsed: activeModel,
      interpretation: {
        whatHappened: combinedWhatHappened,
        whyItMayHaveHappened: guarded.narrative.possibleExplanations,
        nextChecks: guarded.narrative.recommendations,
      },
      structuredNarrative: guarded.narrative,
      verifiedEvidence: guarded.verifiedEvidence,
      toolCalls: dispatcher.getProvenance(),
    },
    outcomes: allOutcomes,
    periodWindow,
    failureCategory: "none",
  };
}
