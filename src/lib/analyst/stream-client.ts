"use client";

import type {
  AnalystChatApiResponse,
  AnalystChatRequest,
  AnalystToolProvenance,
} from "@/lib/analyst/analyst-contract";
import type {
  AnalystStreamEvent,
  AnalystStreamStatusPhase,
} from "@/lib/ai/stream-events";

export interface AnalystStreamDraft {
  directAnswer: string;
  executiveSummary: string;
  periodComparisonSummary: string;
  interpretation: string;
  statusPhase: AnalystStreamStatusPhase | null;
  statusMessage: string | null;
  modelUsed: string | null;
  toolCalls: AnalystToolProvenance[];
  verifiedEvidence: AnalystChatApiResponse["verifiedEvidence"];
}

export function createEmptyStreamDraft(): AnalystStreamDraft {
  return {
    directAnswer: "",
    executiveSummary: "",
    periodComparisonSummary: "",
    interpretation: "",
    statusPhase: "checking_tools",
    statusMessage: "Connecting to verified MONARCH ledgers...",
    modelUsed: null,
    toolCalls: [],
    verifiedEvidence: null,
  };
}

export interface ConsumeAnalystAiRequestResult {
  ok: boolean;
  httpStatus: number;
  payload: AnalystChatApiResponse | null;
}

function applyStreamEventToDraft(
  draft: AnalystStreamDraft,
  event: AnalystStreamEvent
): void {
  switch (event.type) {
    case "status": {
      draft.statusPhase = event.phase;
      draft.statusMessage = event.message;
      if (event.model) {
        draft.modelUsed = event.model;
      }
      return;
    }
    case "tool_result": {
      const exists = draft.toolCalls.some(
        (item) =>
          item.sequenceNo === event.provenance.sequenceNo &&
          item.toolName === event.provenance.toolName
      );
      if (!exists) {
        draft.toolCalls = [...draft.toolCalls, event.provenance];
      }
      return;
    }
    case "evidence": {
      draft.verifiedEvidence = event.verifiedEvidence;
      draft.toolCalls = [...event.toolCalls];
      return;
    }
    case "text_delta": {
      draft[event.section] += event.delta;
      return;
    }
    case "reset_draft": {
      draft.directAnswer = "";
      draft.executiveSummary = "";
      draft.periodComparisonSummary = "";
      draft.interpretation = "";
      return;
    }
    case "done":
    case "error": {
      return;
    }
  }
}

function cloneDraft(draft: AnalystStreamDraft): AnalystStreamDraft {
  return {
    ...draft,
    toolCalls: [...draft.toolCalls],
  };
}

/**
 * Calls `/api/ai/chat` or `/api/ai/explain` with opt-in SSE streaming (`Accept: text/event-stream`).
 * Seamlessly handles synchronous JSON responses (`400`/`429`/`503` errors and instant cached explain hits)
 * as well as live incremental SSE frames (`status`, `tool_result`, `evidence`, `text_delta`, `reset_draft`, `done`, `error`).
 */
export async function consumeAnalystAiRequest(params: {
  endpoint: string;
  body: AnalystChatRequest;
  signal: AbortSignal;
  onDraftChange?: (draft: AnalystStreamDraft) => void;
}): Promise<ConsumeAnalystAiRequestResult> {
  const response = await fetch(params.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
    },
    signal: params.signal,
    body: JSON.stringify({
      ...params.body,
      stream: true,
    }),
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const payload = (await response
      .json()
      .catch(() => null)) as AnalystChatApiResponse | null;
    return {
      ok: response.ok,
      httpStatus: response.status,
      payload,
    };
  }

  if (!response.body) {
    return {
      ok: false,
      httpStatus: response.status || 502,
      payload: null,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const draft = createEmptyStreamDraft();
  let buffer = "";
  let terminalResult: ConsumeAnalystAiRequestResult | null = null;

  const processFrame = (rawFrame: string) => {
    const normalized = rawFrame.replace(/\r\n/g, "\n").trim();
    if (!normalized) return;

    const dataLines: string[] = [];
    for (const line of normalized.split("\n")) {
      if (!line || line.startsWith(":")) {
        continue;
      }
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;

    let parsedEvent: AnalystStreamEvent;
    try {
      parsedEvent = JSON.parse(dataLines.join("\n")) as AnalystStreamEvent;
    } catch {
      return;
    }

    if (parsedEvent.type === "done") {
      terminalResult = {
        ok: true,
        httpStatus: parsedEvent.httpStatus || 200,
        payload: parsedEvent.payload,
      };
      return;
    }

    if (parsedEvent.type === "error") {
      terminalResult = {
        ok: false,
        httpStatus: parsedEvent.httpStatus || 502,
        payload: parsedEvent.payload,
      };
      return;
    }

    applyStreamEventToDraft(draft, parsedEvent);
    params.onDraftChange?.(cloneDraft(draft));
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        processFrame(frame);
      }
    }

    if (buffer.trim().length > 0) {
      processFrame(buffer);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore stream cancel errors after abort or completion.
    }
  }

  if (terminalResult) {
    return terminalResult;
  }

  return {
    ok: false,
    httpStatus: response.status >= 400 ? response.status : 502,
    payload: draft.verifiedEvidence
      ? {
          status: "unavailable",
          modelUsed: draft.modelUsed,
          interpretation: null,
          structuredNarrative: null,
          verifiedEvidence: draft.verifiedEvidence,
          toolCalls: draft.toolCalls,
          errorMessage:
            "The live analysis stream closed before final verification finished.",
        }
      : null,
  };
}
