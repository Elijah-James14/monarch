import type {
  AnalystChatApiResponse,
  AnalystToolProvenance,
} from "@/lib/analyst/analyst-contract";

export type StreamableNarrativeSection =
  | "directAnswer"
  | "executiveSummary"
  | "periodComparisonSummary"
  | "interpretation";

export type AnalystStreamStatusPhase =
  | "checking_tools"
  | "synthesizing"
  | "verifying";

export type AnalystStreamEvent =
  | {
      type: "status";
      phase: AnalystStreamStatusPhase;
      message: string;
      round?: number;
      model?: string;
    }
  | {
      type: "tool_result";
      provenance: AnalystToolProvenance;
    }
  | {
      type: "evidence";
      verifiedEvidence: AnalystChatApiResponse["verifiedEvidence"];
      toolCalls: readonly AnalystToolProvenance[];
    }
  | {
      type: "text_delta";
      section: StreamableNarrativeSection;
      delta: string;
    }
  | {
      type: "reset_draft";
      reason: "synthesis_pass" | "fallback_model";
    }
  | {
      type: "done";
      httpStatus: number;
      payload: AnalystChatApiResponse;
    }
  | {
      type: "error";
      httpStatus: number;
      payload: AnalystChatApiResponse;
    };

const sseEncoder = new TextEncoder();

export function encodeAnalystSseEvent(event: AnalystStreamEvent): Uint8Array {
  const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  return sseEncoder.encode(frame);
}
