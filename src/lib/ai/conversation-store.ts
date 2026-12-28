import type { Content } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  GeminiNarrativeOutputSchema,
  ThreadIdSchema,
  type AnalystChatApiResponse,
  type AnalystPersistedThreadPayload,
  type AnalystPersistedTurnPayload,
  type AnalystToolProvenance,
} from "@/lib/analyst/analyst-contract";
import { createServiceRoleAdminClient } from "@/lib/db/client";
import type { DispatchedToolOutcome } from "@/lib/ai/dispatcher";
import { sanitizeJsonForStorage } from "@/lib/ai/sanitize";

export const MAX_GEMINI_HISTORY_MESSAGES = 10;
export const MAX_STORED_TOOL_PAYLOAD_BYTES = 48_000;

const DbMessageRowSchema = z.object({
  id: z.string().uuid(),
  session_id: z.string().uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  context_type: z.enum(["analyst_chat", "explain_metric"]),
  context_payload_json: z.record(z.string(), z.unknown()).nullable(),
  model_used: z.string().nullable(),
  status: z.enum(["completed", "rate_limited", "error"]),
  created_at: z.string(),
});

const DbToolCallRowSchema = z.object({
  message_id: z.string().uuid(),
  sequence_no: z.number().int().min(1),
  tool_name: z.string(),
  validated_args_json: z.record(z.string(), z.unknown()),
  execution_ms: z.number().int().min(0),
  succeeded: z.boolean(),
  error_code: z.string().nullable(),
});

const PersistRpcRowSchema = z.object({
  user_message_id: z.string().uuid(),
  assistant_message_id: z.string().uuid(),
  turn_count: z.number().int().min(0),
  deduplicated: z.boolean(),
});

function capToolPayloadForDb(payload: unknown): Record<string, unknown> {
  const sanitized = sanitizeJsonForStorage(payload);
  const asObj =
    sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)
      ? (sanitized as Record<string, unknown>)
      : { value: sanitized };

  const json = JSON.stringify(asObj);
  if (Buffer.byteLength(json, "utf8") <= MAX_STORED_TOOL_PAYLOAD_BYTES) {
    return asObj;
  }

  return {
    truncatedForStorage: true,
    originalByteLength: Buffer.byteLength(json, "utf8"),
    preview: json.slice(0, 2000),
  };
}

/**
 * Normalizes raw database messages into strictly alternating, chronological
 * Gemini `Content[]` turns while annotating prior assistant answers so stale
 * metrics cannot override fresh tool calls.
 */
export function buildSafeGeminiHistoryFromDbRows(
  rows: ReadonlyArray<z.infer<typeof DbMessageRowSchema>>,
  maxMessages = MAX_GEMINI_HISTORY_MESSAGES
): Content[] {
  const completedRows = rows.filter(
    (r) => r.status === "completed" && r.content.trim().length > 0
  );

  // Pair strictly alternating user -> model turns BEFORE slicing the tail window
  const contents: Content[] = [];
  for (const row of completedRows) {
    const expectedRole = row.role === "user" ? "user" : "model";
    if (contents.length === 0 && expectedRole !== "user") {
      // Never start a Gemini conversation history window with an orphaned model turn
      continue;
    }
    const last = contents[contents.length - 1];
    if (last && last.role === expectedRole) {
      // Maintain strict user -> model alternation even if irregular rows exist
      continue;
    }

    if (expectedRole === "user") {
      contents.push({
        role: "user",
        parts: [{ text: row.content.trim() }],
      });
    } else {
      const ctx = row.context_payload_json ?? {};
      const periodStr =
        typeof ctx.periodWindow === "string" && ctx.periodWindow.trim()
          ? ctx.periodWindow.trim()
          : null;
      const toolNames = Array.isArray(ctx.toolNames)
        ? ctx.toolNames.filter((n): n is string => typeof n === "string").join(", ")
        : null;
      const metaPrefix =
        periodStr || toolNames
          ? `[Historical context only${periodStr ? ` · Window: ${periodStr}` : ""}${toolNames ? ` · Tools: ${toolNames}` : ""}. Re-query tools if periods or filters change.]\n`
          : "";
      contents.push({
        role: "model",
        parts: [{ text: `${metaPrefix}${row.content.trim()}` }],
      });
    }
  }

  // Ensure the history tail ends with 'model' so the incoming user prompt starts cleanly
  while (contents.length > 0 && contents[contents.length - 1]?.role === "user") {
    contents.pop();
  }

  const pairSafeLimit = Math.max(0, maxMessages - (maxMessages % 2));
  if (pairSafeLimit === 0) return [];
  return contents.length > pairSafeLimit
    ? contents.slice(contents.length - pairSafeLimit)
    : contents;
}

/**
 * Loads authoritative server-side conversation history strictly scoped by the
 * HMAC-verified session ID and validated thread ID. Client-supplied history is ignored.
 */
export async function loadTrustedGeminiHistory(params: {
  sessionId: string;
  threadId: string;
  contextType: "analyst_chat" | "explain_metric";
  maxMessages?: number;
  adminClient?: SupabaseClient;
}): Promise<Content[]> {
  if (typeof window !== "undefined") {
    throw new Error("loadTrustedGeminiHistory must never execute client-side.");
  }

  const maxMessages = Math.max(
    0,
    Math.min(20, params.maxMessages ?? MAX_GEMINI_HISTORY_MESSAGES)
  );
  if (maxMessages === 0) return [];

  const adminClient = params.adminClient ?? createServiceRoleAdminClient();
  const { data, error } = await adminClient
    .from("ai_messages")
    .select(
      "id, session_id, role, content, context_type, context_payload_json, model_used, status, created_at"
    )
    .eq("session_id", params.sessionId)
    .eq("context_type", params.contextType)
    .eq("status", "completed")
    .filter("context_payload_json->>threadId", "eq", params.threadId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(maxMessages + 4);

  if (error || !data) {
    return [];
  }

  const parsedRows: z.infer<typeof DbMessageRowSchema>[] = [];
  for (const raw of data) {
    const res = DbMessageRowSchema.safeParse(raw);
    if (res.success) {
      parsedRows.push(res.data);
    }
  }

  // Restore chronological order (oldest -> newest) before trimming to balanced pairs
  parsedRows.reverse();
  return buildSafeGeminiHistoryFromDbRows(parsedRows, maxMessages);
}

/**
 * Checks whether the verified session already generated a completed explanation for
 * an identical metric + period signature so repeated explain requests do not waste quota.
 */
export async function lookupCachedExplainResponse(params: {
  sessionId: string;
  explainSignature: string;
  adminClient?: SupabaseClient;
}): Promise<AnalystChatApiResponse | null> {
  if (typeof window !== "undefined") {
    throw new Error("lookupCachedExplainResponse must never execute client-side.");
  }

  const adminClient = params.adminClient ?? createServiceRoleAdminClient();
  const { data, error } = await adminClient
    .from("ai_messages")
    .select(
      "id, session_id, role, content, context_type, context_payload_json, model_used, status, created_at"
    )
    .eq("session_id", params.sessionId)
    .eq("context_type", "explain_metric")
    .eq("role", "assistant")
    .eq("status", "completed")
    .filter("context_payload_json->>explainSignature", "eq", params.explainSignature)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  const parsedMsg = DbMessageRowSchema.safeParse(data);
  if (!parsedMsg.success) return null;

  const ctx = parsedMsg.data.context_payload_json ?? {};
  const responseSnap = ctx.responseSnapshot as AnalystChatApiResponse | undefined;
  if (!responseSnap || responseSnap.status !== "completed") {
    return null;
  }

  return {
    ...responseSnap,
    cached: true,
  };
}

/**
 * Atomically persists a completed user/assistant exchange, all ordered tool calls,
 * and increments ai_sessions.turn_count in one PostgreSQL transaction.
 */
export async function persistCompletedAiTurn(params: {
  sessionId: string;
  threadId: string;
  contextType: "analyst_chat" | "explain_metric";
  userMessage: string;
  periodWindow: string;
  periodInput: {
    preset: string;
    startDate?: string;
    endDate?: string;
    granularity?: string;
    compareMode: string;
  };
  response: AnalystChatApiResponse;
  outcomes: readonly DispatchedToolOutcome[];
  maxTurnsPerSession: number;
  idempotencyKey?: string | null;
  explainSignature?: string | null;
  adminClient?: SupabaseClient;
}): Promise<{
  userMessageId: string;
  assistantMessageId: string;
  turnCount: number;
  deduplicated: boolean;
}> {
  if (typeof window !== "undefined") {
    throw new Error("persistCompletedAiTurn must never execute client-side.");
  }

  const adminClient = params.adminClient ?? createServiceRoleAdminClient();

  const assistantText =
    params.response.structuredNarrative?.directAnswer ??
    params.response.interpretation?.whatHappened ??
    "Verified MONARCH ledger analysis completed.";

  const serializedToolCalls = params.outcomes.map((tc) => ({
    sequenceNo: Math.max(1, tc.sequenceNo),
    toolName: tc.toolName,
    validatedArgsJson: sanitizeJsonForStorage(tc.validatedArgsJson),
    resultPayloadJson: capToolPayloadForDb(tc.resultPayload),
    executionMs: Math.max(0, Math.trunc(tc.executionMs)),
    succeeded: tc.succeeded,
    errorCode: tc.errorCode ?? null,
  }));

  const userContextJson: Record<string, unknown> = {
    threadId: params.threadId,
    periodWindow: params.periodWindow,
    period: params.periodInput,
  };

  const assistantContextJson: Record<string, unknown> = {
    threadId: params.threadId,
    periodWindow: params.periodWindow,
    toolNames: params.response.toolCalls.map((t) => t.toolName),
    ...(params.explainSignature ? { explainSignature: params.explainSignature } : {}),
    responseSnapshot: {
      status: params.response.status,
      threadId: params.threadId,
      modelUsed: params.response.modelUsed,
      interpretation: params.response.interpretation,
      structuredNarrative: params.response.structuredNarrative ?? null,
      verifiedEvidence: params.response.verifiedEvidence,
      toolCalls: params.response.toolCalls,
    },
  };

  const { data, error } = await adminClient.rpc("persist_ai_conversation_turn", {
    p_session_id: params.sessionId,
    p_context_type: params.contextType,
    p_user_content: params.userMessage,
    p_user_context_json: userContextJson,
    p_assistant_content: assistantText,
    p_assistant_context_json: assistantContextJson,
    p_model_used: params.response.modelUsed,
    p_status: params.response.status === "completed" ? "completed" : "error",
    p_tool_calls: serializedToolCalls,
    p_increment_turn: true,
    p_max_turns: params.maxTurnsPerSession,
    p_idempotency_key: params.idempotencyKey ?? null,
  });

  if (error) {
    throw new Error(`Failed to persist AI conversation turn: ${error.message}`);
  }

  const firstRow = Array.isArray(data) ? data[0] : data;
  const parsed = PersistRpcRowSchema.parse(firstRow);

  return {
    userMessageId: parsed.user_message_id,
    assistantMessageId: parsed.assistant_message_id,
    turnCount: parsed.turn_count,
    deduplicated: parsed.deduplicated,
  };
}

/**
 * Rehydrates completed server-persisted analyst threads strictly belonging to the
 * verified session cookie for safe SSR initialization on `/analyst`.
 */
export async function loadPersistedWorkspaceThreads(params: {
  sessionId: string;
  serverTurnCount: number;
  adminClient?: SupabaseClient;
}): Promise<{
  serverTurnCount: number;
  threads: AnalystPersistedThreadPayload[];
}> {
  if (typeof window !== "undefined") {
    throw new Error("loadPersistedWorkspaceThreads must never execute client-side.");
  }

  const adminClient = params.adminClient ?? createServiceRoleAdminClient();
  const { data: msgRows, error: msgError } = await adminClient
    .from("ai_messages")
    .select(
      "id, session_id, role, content, context_type, context_payload_json, model_used, status, created_at"
    )
    .eq("session_id", params.sessionId)
    .eq("context_type", "analyst_chat")
    .eq("status", "completed")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(60);

  if (msgError || !msgRows || msgRows.length === 0) {
    return { serverTurnCount: params.serverTurnCount, threads: [] };
  }

  const validMsgs = msgRows
    .map((r) => DbMessageRowSchema.safeParse(r))
    .filter((r) => r.success)
    .map((r) => r.data);

  const assistantIds = validMsgs
    .filter((m) => m.role === "assistant")
    .map((m) => m.id);

  const toolCallsByMsgId = new Map<string, AnalystToolProvenance[]>();
  if (assistantIds.length > 0) {
    const { data: tcRows } = await adminClient
      .from("ai_tool_calls")
      .select(
        "message_id, sequence_no, tool_name, validated_args_json, execution_ms, succeeded, error_code"
      )
      .in("message_id", assistantIds)
      .order("sequence_no", { ascending: true });

    if (Array.isArray(tcRows)) {
      for (const rawTc of tcRows) {
        const parsedTc = DbToolCallRowSchema.safeParse(rawTc);
        if (!parsedTc.success) continue;
        const list = toolCallsByMsgId.get(parsedTc.data.message_id) ?? [];
        list.push({
          sequenceNo: parsedTc.data.sequence_no,
          toolName: parsedTc.data.tool_name,
          validatedArgsJson: parsedTc.data.validated_args_json,
          executionMs: parsedTc.data.execution_ms,
          succeeded: parsedTc.data.succeeded,
          errorCode: parsedTc.data.error_code,
        });
        toolCallsByMsgId.set(parsedTc.data.message_id, list);
      }
    }
  }

  const threadsMap = new Map<
    string,
    { id: string; title: string; turns: AnalystPersistedTurnPayload[]; lastUpdated: string }
  >();
  const pendingUserByThread = new Map<string, z.infer<typeof DbMessageRowSchema>>();

  for (const msg of validMsgs) {
    const ctx = msg.context_payload_json ?? {};
    const rawThreadId = typeof ctx.threadId === "string" ? ctx.threadId : "thread-1";
    const tidParsed = ThreadIdSchema.safeParse(rawThreadId);
    const threadId = tidParsed.success ? tidParsed.data : "thread-1";

    if (msg.role === "user") {
      pendingUserByThread.set(threadId, msg);
      continue;
    }

    const userMsg = pendingUserByThread.get(threadId);
    pendingUserByThread.delete(threadId);
    if (!userMsg) continue;

    const snap = ctx.responseSnapshot as AnalystChatApiResponse | undefined;
    const periodWindow =
      typeof ctx.periodWindow === "string" && ctx.periodWindow.trim()
        ? ctx.periodWindow
        : "Selected period";

    const parsedNarrative = snap?.structuredNarrative
      ? GeminiNarrativeOutputSchema.safeParse(snap.structuredNarrative)
      : null;

    const dbToolCalls = toolCallsByMsgId.get(msg.id);
    const liveResponse: AnalystChatApiResponse = snap
      ? {
          ...snap,
          threadId,
          sessionTurnCount: params.serverTurnCount,
          toolCalls:
            dbToolCalls && dbToolCalls.length > 0 ? dbToolCalls : snap.toolCalls ?? [],
        }
      : {
          status: "completed",
          threadId,
          sessionTurnCount: params.serverTurnCount,
          modelUsed: msg.model_used,
          interpretation: {
            whatHappened: msg.content,
            whyItMayHaveHappened: [],
            nextChecks: [],
          },
          verifiedEvidence: null,
          toolCalls: dbToolCalls ?? [],
        };

    const existing = threadsMap.get(threadId) ?? {
      id: threadId,
      title: userMsg.content.slice(0, 42),
      turns: [],
      lastUpdated: msg.created_at,
    };

    existing.turns.push({
      id: msg.id,
      userPrompt: userMsg.content,
      periodLabel: periodWindow,
      topic: parsedNarrative?.success ? parsedNarrative.data.primaryVisualTopic : undefined,
      liveResponse,
    });
    existing.lastUpdated = msg.created_at;
    threadsMap.set(threadId, existing);
  }

  const orderedThreads = Array.from(threadsMap.values())
    .sort((a, b) => b.lastUpdated.localeCompare(a.lastUpdated))
    .map(({ id, title, turns }) => ({ id, title, turns }));

  return {
    serverTurnCount: params.serverTurnCount,
    threads: orderedThreads,
  };
}
