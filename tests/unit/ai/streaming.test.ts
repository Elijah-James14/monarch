import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalystChatApiResponse } from "../../../src/lib/analyst/analyst-contract";
import { consumeAnalystAiRequest } from "../../../src/lib/analyst/stream-client";
import {
  encodeAnalystSseEvent,
  type AnalystStreamEvent,
} from "../../../src/lib/ai/stream-events";
import { IncrementalNarrativeJsonExtractor } from "../../../src/lib/ai/stream-json-extractor";
import {
  classifyGeminiError,
  isStreamAbortError,
} from "../../../src/lib/ai/client";

function encodeSseChunks(events: AnalystStreamEvent[], extraRawChunks: string[] = []): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const frames = [
    ...events.map((e) => encodeAnalystSseEvent(e)),
    ...extraRawChunks.map((s) => encoder.encode(s)),
  ];

  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(frame);
      }
      controller.close();
    },
  });
}

describe("Milestone 4 Incremental Narrative JSON Extractor & SSE Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts narrative prose incrementally across split unicode Naira escapes, null fields, nested structures, and markdown fences", () => {
    const extractor = new IncrementalNarrativeJsonExtractor();

    const payload = [
      "```json\n",
      '{\n  "responseTier": "diagnostic",\n',
      '  "directAnswer": "Net Merchandise Sales hit \\u20',
      'A621,870,380.42 in November \\"2026\\".",\n',
      '  "executiveSummary": "Gross margin stayed at 49.46%\\nacross shirts.",\n',
      '  "periodComparisonSummary": null,\n',
      '  "possibleExplanations": ["Strong shirt volume"],\n',
      '  "recommendations": [{"label": "Open P&L", "href": "/reports", "reason": "Review"}],\n',
      '  "interpretation": "Operating profit closed at \\u20A6494,853.54.",\n',
      '  "primaryVisualTopic": "profitability"\n',
      "}\n```",
    ];

    const emitted: Array<{ section: string; delta: string }> = [];
    for (const chunk of payload) {
      // Feed irregular 3-character slices to simulate arbitrary TCP/SSE packet splits
      for (let i = 0; i < chunk.length; i += 3) {
        const piece = chunk.slice(i, i + 3);
        emitted.push(...extractor.feed(piece));
      }
    }

    const joined = {
      directAnswer: emitted
        .filter((e) => e.section === "directAnswer")
        .map((e) => e.delta)
        .join(""),
      executiveSummary: emitted
        .filter((e) => e.section === "executiveSummary")
        .map((e) => e.delta)
        .join(""),
      periodComparisonSummary: emitted
        .filter((e) => e.section === "periodComparisonSummary")
        .map((e) => e.delta)
        .join(""),
      interpretation: emitted
        .filter((e) => e.section === "interpretation")
        .map((e) => e.delta)
        .join(""),
    };

    expect(joined.directAnswer).toBe(
      'Net Merchandise Sales hit ₦21,870,380.42 in November "2026".'
    );
    expect(joined.executiveSummary).toBe(
      "Gross margin stayed at 49.46%\nacross shirts."
    );
    expect(joined.periodComparisonSummary).toBe("");
    expect(joined.interpretation).toBe(
      "Operating profit closed at ₦494,853.54."
    );

    // Ensure non-streamable array/enum strings never leaked into narrative sections
    const allText = Object.values(joined).join(" ");
    expect(allText).not.toContain("Strong shirt volume");
    expect(allText).not.toContain("Open P&L");
    expect(allText).not.toContain("diagnostic");
    expect(allText).not.toContain("profitability");

    // Confirm reset() wipes partial state cleanly for fallback retries
    extractor.feed('{"directAnswer":"Partial fail');
    extractor.reset();
    const afterReset = extractor
      .feed('{"directAnswer":"Clean fallback."}')
      .map((e) => e.delta)
      .join("");
    expect(afterReset).toBe("Clean fallback.");
  });

  it("consumeAnalystAiRequest handles live SSE frames, keepalives, reset_draft, and instant JSON cache hits", async () => {
    const completedPayload: AnalystChatApiResponse = {
      status: "completed",
      threadId: "thread-1",
      modelUsed: "fallback-gemini",
      sessionTurnCount: 1,
      interpretation: {
        whatHappened: "Fallback verified answer.",
        whyItMayHaveHappened: [],
        nextChecks: [],
      },
      verifiedEvidence: {
        metrics: [{ label: "Net Merchandise Sales", value: "21870380.42", kind: "money" }],
        disclosures: [],
      },
      toolCalls: [],
    };

    const encoder = new TextEncoder();
    const streamBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encodeAnalystSseEvent({
          type: "status",
          phase: "checking_tools",
          message: "Checking ledgers...",
        }));
        controller.enqueue(encoder.encode(": keepalive\n\n"));
        controller.enqueue(
          encodeAnalystSseEvent({
            type: "evidence",
            verifiedEvidence: completedPayload.verifiedEvidence!,
            toolCalls: [],
          })
        );
        controller.enqueue(
          encodeAnalystSseEvent({
            type: "text_delta",
            section: "directAnswer",
            delta: "Unfinished primary draft...",
          })
        );
        controller.enqueue(
          encodeAnalystSseEvent({
            type: "reset_draft",
            reason: "fallback_model",
          })
        );
        controller.enqueue(
          encodeAnalystSseEvent({
            type: "text_delta",
            section: "directAnswer",
            delta: "Fallback verified answer.",
          })
        );
        controller.enqueue(
          encodeAnalystSseEvent({
            type: "done",
            httpStatus: 200,
            payload: completedPayload,
          })
        );
        controller.close();
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(streamBody, {
        status: 200,
        headers: { "Content-Type": "text/event-stream; charset=utf-8" },
      })
    );

    const draftSnapshots: string[] = [];
    const sseResult = await consumeAnalystAiRequest({
      endpoint: "/api/ai/chat",
      body: {
        message: "Net sales?",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      signal: new AbortController().signal,
      onDraftChange: (d) => {
        draftSnapshots.push(d.directAnswer);
      },
    });

    expect(sseResult.ok).toBe(true);
    expect(sseResult.httpStatus).toBe(200);
    expect(sseResult.payload?.modelUsed).toBe("fallback-gemini");
    expect(draftSnapshots).toContain("Unfinished primary draft...");
    expect(draftSnapshots).toContain("");
    expect(draftSnapshots[draftSnapshots.length - 1]).toBe(
      "Fallback verified answer."
    );

    // JSON cache hit on /api/ai/explain returns directly even when client accepts text/event-stream
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ...completedPayload, cached: true }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    const cacheResult = await consumeAnalystAiRequest({
      endpoint: "/api/ai/explain",
      body: {
        message: "Explain Net Sales",
        contextType: "explain_metric",
        period: { preset: "latest_month", compareMode: "none" },
      },
      signal: new AbortController().signal,
    });
    expect(cacheResult.ok).toBe(true);
    expect(cacheResult.payload?.cached).toBe(true);

    // Unexpected mid-stream close retains partial verifiedEvidence cleanly
    const partialStream = encodeSseChunks([
      {
        type: "evidence",
        verifiedEvidence: completedPayload.verifiedEvidence!,
        toolCalls: [],
      },
    ]);
    fetchSpy.mockResolvedValueOnce(
      new Response(partialStream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    );
    const interrupted = await consumeAnalystAiRequest({
      endpoint: "/api/ai/chat",
      body: {
        message: "Net sales?",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      signal: new AbortController().signal,
    });
    expect(interrupted.ok).toBe(false);
    expect(interrupted.payload?.verifiedEvidence?.metrics?.length).toBe(1);
  });

  it("distinguishes caller stream cancellation from model timeouts cleanly", () => {
    const cancelErr = Object.assign(new Error("MONARCH_STREAM_ABORTED"), {
      name: "AbortError",
    });
    expect(isStreamAbortError(cancelErr)).toBe(true);
    const classifiedCancel = classifyGeminiError(cancelErr);
    expect(classifiedCancel.category).toBe("non_retryable");
    expect(classifiedCancel.httpStatus).toBe(499);

    const timeoutErr = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    expect(isStreamAbortError(timeoutErr)).toBe(false);
    const classifiedTimeout = classifyGeminiError(timeoutErr);
    expect(classifiedTimeout.category).toBe("timeout");
    expect(classifiedTimeout.httpStatus).toBe(504);
  });
});
