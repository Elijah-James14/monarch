import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  AnalystChatRequestSchema,
  type AnalystChatApiResponse,
} from "@/lib/analyst/analyst-contract";
import {
  getAiSafeguardConfig,
  getMissingAiServerEnvKeys,
  hasAiGeminiEnv,
  hasIpHashSalt,
  hasPublicSupabaseEnv,
  hasSessionSigningSecret,
  hasSupabaseRestKeys,
} from "@/lib/config/env";
import { fetchDatasetContext } from "@/lib/db/queries/reporting";
import { resolveReportingPeriod } from "@/lib/finance/period";
import {
  loadTrustedGeminiHistory,
  lookupCachedExplainResponse,
  persistCompletedAiTurn,
} from "@/lib/ai/conversation-store";
import { orchestrateAnalystTurn } from "@/lib/ai/orchestrator";
import {
  enforceAtomicAiRateLimits,
  enforceExplainCacheReadGuard,
  extractTrustedClientIp,
} from "@/lib/ai/rate-limit";
import { redactSensitiveText } from "@/lib/ai/sanitize";
import {
  MONARCH_AI_SESSION_COOKIE,
  resolveNormalizedThreadId,
  resolveOrCreateServerSession,
  type ServerAiSessionState,
} from "@/lib/ai/session";
import { encodeAnalystSseEvent } from "@/lib/ai/stream-events";

function attachSessionCookie(
  response: NextResponse,
  sessionState: ServerAiSessionState | null
): NextResponse {
  if (sessionState?.setCookieValue) {
    response.cookies.set(
      sessionState.cookieOptions.name,
      sessionState.setCookieValue,
      sessionState.cookieOptions
    );
  }
  return response;
}

function makeErrorPayload(
  status: "rate_limited" | "unavailable",
  errorMessage: string,
  extra?: Partial<AnalystChatApiResponse>
): AnalystChatApiResponse {
  return {
    status,
    modelUsed: null,
    interpretation: null,
    structuredNarrative: null,
    verifiedEvidence: null,
    toolCalls: [],
    errorMessage,
    ...extra,
  };
}

function formatRateLimitMessage(
  blockedScope: string | null,
  retryAfterSeconds: number,
  maxTurns: number
): string {
  if (blockedScope === "session_turn_limit") {
    return `Maximum ${maxTurns} turns reached for this session. Wait or clear cookies to start a new quota cycle.`;
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  if (
    blockedScope === "explain_cache_session_hourly" ||
    blockedScope === "explain_cache_ip_hourly"
  ) {
    return `Too many repeated explanation requests in this hour. Retry in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  if (blockedScope === "session_hourly" || blockedScope === "ip_hourly") {
    return `Hourly AI analysis limit reached (${blockedScope.replace("_", " ")}). Retry in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  return `Daily AI analysis limit reached (${(blockedScope ?? "quota").replace("_", " ")}). Verified ledger dashboards remain available.`;
}

function buildExplainSignature(params: {
  message: string;
  preset: string;
  startDate: string;
  endDate: string;
  compareMode: string;
  explainTarget?: unknown;
}): string {
  return createHash("sha256")
    .update(JSON.stringify(params), "utf8")
    .digest("hex");
}

function resolveExplainThreadId(
  rawThreadId: string | undefined,
  metricKey: string | undefined
): string {
  if (rawThreadId) {
    return resolveNormalizedThreadId(rawThreadId);
  }
  if (metricKey) {
    const safeMetric = metricKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
    if (safeMetric) {
      return resolveNormalizedThreadId(`explain_${safeMetric}`);
    }
  }
  return "explain_default";
}

export async function handleAiApiRequest(
  request: NextRequest,
  endpointMode: "analyst_chat" | "explain_metric"
): Promise<Response> {
  // 1. Validate request JSON payload early
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      makeErrorPayload("unavailable", "Invalid JSON request body."),
      { status: 400 }
    );
  }

  const candidateBody =
    endpointMode === "explain_metric" &&
    rawBody &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody) &&
    !("contextType" in rawBody)
      ? { ...(rawBody as Record<string, unknown>), contextType: "explain_metric" }
      : rawBody;

  const parsedRequest = AnalystChatRequestSchema.safeParse(candidateBody);
  if (!parsedRequest.success) {
    const firstIssue = parsedRequest.error.issues[0];
    return NextResponse.json(
      makeErrorPayload(
        "unavailable",
        firstIssue
          ? `${firstIssue.path.join(".") || "request"}: ${firstIssue.message}`
          : "Invalid analyst request parameters."
      ),
      { status: 400 }
    );
  }

  const reqData = parsedRequest.data;
  if (endpointMode === "explain_metric" && reqData.contextType !== "explain_metric") {
    return NextResponse.json(
      makeErrorPayload(
        "unavailable",
        "Requests to /api/ai/explain must use contextType 'explain_metric'."
      ),
      { status: 400 }
    );
  }

  // 2. Check full server configuration readiness without inventing or leaking credentials
  const missingAiKeys = getMissingAiServerEnvKeys();
  const runtimeConfigured =
    missingAiKeys.length === 0 &&
    hasAiGeminiEnv() &&
    hasSessionSigningSecret() &&
    hasIpHashSalt() &&
    hasPublicSupabaseEnv() &&
    hasSupabaseRestKeys();

  if (!runtimeConfigured) {
    const details =
      missingAiKeys.length > 0
        ? `Missing server AI keys: ${missingAiKeys.join(", ")}.`
        : "Supabase credentials are incomplete on this server.";
    return NextResponse.json(
      makeErrorPayload(
        "unavailable",
        `Live Gemini runtime is not configured on this server. ${details}`
      ),
      { status: 503 }
    );
  }

  let sessionState: ServerAiSessionState | null = null;

  try {
    // 3. Authenticate / issue HMAC-signed anonymous session + server thread ID
    const safeguards = getAiSafeguardConfig();
    if (reqData.message.length > safeguards.maxMessageChars) {
      return NextResponse.json(
        makeErrorPayload(
          "unavailable",
          `Message exceeds configured ${safeguards.maxMessageChars}-character limit.`
        ),
        { status: 400 }
      );
    }

    const rawCookie = request.cookies.get(MONARCH_AI_SESSION_COOKIE)?.value ?? null;
    sessionState = await resolveOrCreateServerSession({
      rawCookieValue: rawCookie,
    });

    const threadId =
      endpointMode === "explain_metric"
        ? resolveExplainThreadId(reqData.threadId, reqData.explainTarget?.metricKey)
        : resolveNormalizedThreadId(reqData.threadId);

    const clientIp = extractTrustedClientIp(request.headers);
    let datasetContext: Awaited<ReturnType<typeof fetchDatasetContext>> | null = null;
    let resolvedPeriod: ReturnType<typeof resolveReportingPeriod> | null = null;
    let explainSignature: string | null = null;

    // 4a. For verified existing sessions calling /api/ai/explain, check cache BEFORE burning
    // Gemini synthesis quota, protected by a dedicated DB cache-read throttle.
    if (endpointMode === "explain_metric" && !sessionState.isNewSession) {
      const cacheGuard = await enforceExplainCacheReadGuard({
        sessionId: sessionState.sessionId,
        clientIp,
      });

      if (!cacheGuard.allowed) {
        const retryAfter = Math.max(0, cacheGuard.retryAfterSeconds);
        const res = NextResponse.json(
          makeErrorPayload(
            "rate_limited",
            formatRateLimitMessage(
              cacheGuard.blockedScope,
              retryAfter,
              safeguards.maxTurnsPerSession
            ),
            {
              threadId,
              sessionTurnCount: sessionState.turnCount,
              retryAfterSeconds: retryAfter,
            }
          ),
          {
            status: 429,
            headers:
              retryAfter > 0 ? { "Retry-After": String(retryAfter) } : undefined,
          }
        );
        return attachSessionCookie(res, sessionState);
      }

      datasetContext = await fetchDatasetContext();
      resolvedPeriod = resolveReportingPeriod({
        preset: reqData.period.preset,
        startDate: reqData.period.startDate,
        endDate: reqData.period.endDate,
        granularity: reqData.period.granularity ?? "monthly",
        compareMode: reqData.period.compareMode,
        bounds: {
          earliestDate: datasetContext.earliestDate,
          asOfDate: datasetContext.asOfDate,
        },
      });
      explainSignature = buildExplainSignature({
        message: reqData.message,
        preset: resolvedPeriod.preset,
        startDate: resolvedPeriod.startDate,
        endDate: resolvedPeriod.endDate,
        compareMode: resolvedPeriod.comparison.mode,
        explainTarget: reqData.explainTarget ?? null,
      });

      const cached = await lookupCachedExplainResponse({
        sessionId: sessionState.sessionId,
        explainSignature,
      });
      if (cached) {
        const res = NextResponse.json(
          {
            ...cached,
            threadId,
            sessionTurnCount: sessionState.turnCount,
            cached: true,
          } satisfies AnalystChatApiResponse,
          { status: 200 }
        );
        return attachSessionCookie(res, sessionState);
      }
    }

    // 4b. Enforce atomic turn limit + 4-window session/IP PostgreSQL quotas for uncached AI requests
    const quota = await enforceAtomicAiRateLimits({
      sessionId: sessionState.sessionId,
      turnCount: sessionState.turnCount,
      clientIp,
      safeguards,
    });

    if (!quota.allowed) {
      const retryAfter = Math.max(0, quota.retryAfterSeconds);
      const res = NextResponse.json(
        makeErrorPayload(
          "rate_limited",
          formatRateLimitMessage(
            quota.blockedScope,
            retryAfter,
            safeguards.maxTurnsPerSession
          ),
          {
            threadId,
            sessionTurnCount: sessionState.turnCount,
            retryAfterSeconds: retryAfter,
          }
        ),
        {
          status: 429,
          headers:
            retryAfter > 0 ? { "Retry-After": String(retryAfter) } : undefined,
        }
      );
      return attachSessionCookie(res, sessionState);
    }

    // 5. Ensure dataset bounds & period boundaries are resolved for orchestrator + persistence
    if (!datasetContext || !resolvedPeriod) {
      datasetContext = await fetchDatasetContext();
      resolvedPeriod = resolveReportingPeriod({
        preset: reqData.period.preset,
        startDate: reqData.period.startDate,
        endDate: reqData.period.endDate,
        granularity: reqData.period.granularity ?? "monthly",
        compareMode: reqData.period.compareMode,
        bounds: {
          earliestDate: datasetContext.earliestDate,
          asOfDate: datasetContext.asOfDate,
        },
      });
    }

    if (endpointMode === "explain_metric" && !explainSignature) {
      explainSignature = buildExplainSignature({
        message: reqData.message,
        preset: resolvedPeriod.preset,
        startDate: resolvedPeriod.startDate,
        endDate: resolvedPeriod.endDate,
        compareMode: resolvedPeriod.comparison.mode,
        explainTarget: reqData.explainTarget ?? null,
      });
    }

    // 6. Load authoritative conversation history strictly from PostgreSQL (client history ignored)
    const trustedHistory =
      endpointMode === "analyst_chat"
        ? await loadTrustedGeminiHistory({
            sessionId: sessionState.sessionId,
            threadId,
            contextType: "analyst_chat",
          })
        : [];

    const acceptHeader = request.headers.get("accept") ?? "";
    const wantsStream =
      reqData.stream === true || acceptHeader.includes("text/event-stream");

    if (wantsStream) {
      const activeSession = sessionState;
      const activeDatasetContext = datasetContext;
      const activePeriod = resolvedPeriod;
      const abortController = new AbortController();
      let closed = false;
      let pingTimer: ReturnType<typeof setInterval> | undefined;
      const keepaliveBytes = new TextEncoder().encode(": keepalive\n\n");

      const safeEnqueue = (bytes: Uint8Array) => {
        if (closed) return;
        try {
          // Controller reference checked inside closure below
          streamController?.enqueue(bytes);
        } catch {
          closed = true;
        }
      };

      const onRequestAbort = () => {
        abortController.abort();
      };
      if (request.signal.aborted) {
        abortController.abort();
      } else {
        request.signal.addEventListener("abort", onRequestAbort, { once: true });
      }

      let streamController: ReadableStreamDefaultController<Uint8Array> | null =
        null;

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          streamController = controller;
          pingTimer = setInterval(() => {
            safeEnqueue(keepaliveBytes);
          }, 15_000);

          try {
            if (abortController.signal.aborted) {
              return;
            }

            safeEnqueue(
              encodeAnalystSseEvent({
                type: "status",
                phase: "checking_tools",
                message: "Connected. Preparing verified business analysis...",
              })
            );

            const orchestration = await orchestrateAnalystTurn({
              request: reqData,
              threadId,
              datasetContext: activeDatasetContext,
              trustedHistory,
              onEvent: (event) => {
                if (!abortController.signal.aborted) {
                  safeEnqueue(encodeAnalystSseEvent(event));
                }
              },
              abortSignal: abortController.signal,
            });

            if (
              abortController.signal.aborted ||
              orchestration.failureCategory === "aborted"
            ) {
              return;
            }

            if (orchestration.response.status === "completed") {
              const persisted = await persistCompletedAiTurn({
                sessionId: activeSession.sessionId,
                threadId,
                contextType: reqData.contextType,
                userMessage: reqData.message,
                periodWindow: orchestration.periodWindow,
                periodInput: {
                  preset: activePeriod.preset,
                  startDate: activePeriod.startDate,
                  endDate: activePeriod.endDate,
                  granularity: activePeriod.granularity,
                  compareMode: activePeriod.comparison.mode,
                },
                response: orchestration.response,
                outcomes: orchestration.outcomes,
                maxTurnsPerSession: safeguards.maxTurnsPerSession,
                idempotencyKey: reqData.idempotencyKey,
                explainSignature,
              });

              safeEnqueue(
                encodeAnalystSseEvent({
                  type: "done",
                  httpStatus: 200,
                  payload: {
                    ...orchestration.response,
                    threadId,
                    sessionTurnCount: persisted.turnCount,
                    cached: persisted.deduplicated,
                  } satisfies AnalystChatApiResponse,
                })
              );
            } else {
              const isProviderAuthIssue =
                orchestration.diagnostics?.providerStatus === 401 ||
                orchestration.diagnostics?.providerStatus === 403;
              const httpStatus =
                orchestration.failureCategory === "timeout"
                  ? 504
                  : orchestration.failureCategory === "provider" ||
                      isProviderAuthIssue
                    ? 503
                    : 502;

              safeEnqueue(
                encodeAnalystSseEvent({
                  type: "error",
                  httpStatus,
                  payload: {
                    ...orchestration.response,
                    threadId,
                    sessionTurnCount: activeSession.turnCount,
                  } satisfies AnalystChatApiResponse,
                })
              );
            }
          } catch (streamErr) {
            if (!abortController.signal.aborted) {
              const safeMsg =
                streamErr instanceof Error
                  ? redactSensitiveText(streamErr.message)
                  : "Unexpected server error";
              console.error("MONARCH AI SSE stream failure:", safeMsg);

              const isTurnRaceCap =
                streamErr instanceof Error &&
                streamErr.message.includes("AI_SESSION_TURN_LIMIT_EXCEEDED");

              safeEnqueue(
                encodeAnalystSseEvent({
                  type: "error",
                  httpStatus: isTurnRaceCap ? 429 : 500,
                  payload: makeErrorPayload(
                    isTurnRaceCap ? "rate_limited" : "unavailable",
                    isTurnRaceCap
                      ? "Maximum session turns reached."
                      : "An unexpected internal error prevented completing this AI analysis.",
                    {
                      threadId,
                      sessionTurnCount: activeSession.turnCount,
                    }
                  ),
                })
              );
            }
          } finally {
            if (pingTimer !== undefined) {
              clearInterval(pingTimer);
            }
            request.signal.removeEventListener("abort", onRequestAbort);
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {
                // Stream already closed by peer disconnect.
              }
            }
          }
        },
        cancel() {
          closed = true;
          abortController.abort();
        },
      });

      const streamResponse = new NextResponse(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        },
      });
      return attachSessionCookie(streamResponse, activeSession);
    }

    // 7. Execute bounded live Gemini + read-only BI tool orchestration (non-streaming JSON)
    const orchestration = await orchestrateAnalystTurn({
      request: reqData,
      threadId,
      datasetContext,
      trustedHistory,
    });

    if (orchestration.response.status === "completed") {
      const persisted = await persistCompletedAiTurn({
        sessionId: sessionState.sessionId,
        threadId,
        contextType: reqData.contextType,
        userMessage: reqData.message,
        periodWindow: orchestration.periodWindow,
        periodInput: {
          preset: resolvedPeriod.preset,
          startDate: resolvedPeriod.startDate,
          endDate: resolvedPeriod.endDate,
          granularity: resolvedPeriod.granularity,
          compareMode: resolvedPeriod.comparison.mode,
        },
        response: orchestration.response,
        outcomes: orchestration.outcomes,
        maxTurnsPerSession: safeguards.maxTurnsPerSession,
        idempotencyKey: reqData.idempotencyKey,
        explainSignature,
      });

      const res = NextResponse.json(
        {
          ...orchestration.response,
          threadId,
          sessionTurnCount: persisted.turnCount,
          cached: persisted.deduplicated,
        } satisfies AnalystChatApiResponse,
        { status: 200 }
      );
      return attachSessionCookie(res, sessionState);
    }

    const isProviderAuthIssue =
      orchestration.diagnostics?.providerStatus === 401 ||
      orchestration.diagnostics?.providerStatus === 403;
    const httpStatus =
      orchestration.failureCategory === "timeout"
        ? 504
        : orchestration.failureCategory === "provider" || isProviderAuthIssue
          ? 503
          : 502;

    const failedRes = NextResponse.json(
      {
        ...orchestration.response,
        threadId,
        sessionTurnCount: sessionState.turnCount,
      } satisfies AnalystChatApiResponse,
      { status: httpStatus }
    );
    return attachSessionCookie(failedRes, sessionState);
  } catch (err) {
    const safeMsg =
      err instanceof Error
        ? redactSensitiveText(err.message)
        : "Unexpected server error";
    console.error("MONARCH AI route handler failure:", safeMsg);

    const isTurnRaceCap =
      err instanceof Error &&
      err.message.includes("AI_SESSION_TURN_LIMIT_EXCEEDED");

    const errorRes = NextResponse.json(
      makeErrorPayload(
        isTurnRaceCap ? "rate_limited" : "unavailable",
        isTurnRaceCap
          ? "Maximum session turns reached."
          : "An unexpected internal error prevented completing this AI analysis.",
        {
          ...(sessionState ? { sessionTurnCount: sessionState.turnCount } : {}),
        }
      ),
      { status: isTurnRaceCap ? 429 : 500 }
    );
    return attachSessionCookie(errorRes, sessionState);
  }
}
