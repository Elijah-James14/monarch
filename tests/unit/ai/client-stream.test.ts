import { describe, expect, it, vi, beforeEach } from "vitest";

const { generateContentStreamMock, generateContentMock } = vi.hoisted(() => ({
  generateContentStreamMock: vi.fn(),
  generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContentStream: generateContentStreamMock,
      generateContent: generateContentMock,
    };
  },
}));

import {
  createServerGeminiInvoker,
  isStreamAbortError,
} from "../../../src/lib/ai/client";

describe("Gemini client streaming invoker", () => {
  beforeEach(() => {
    generateContentStreamMock.mockReset();
    generateContentMock.mockReset();
    process.env.GEMINI_API_KEY = "test_key_placeholder";
    process.env.GEMINI_MODEL = "gemini-test-primary";
    process.env.GEMINI_FALLBACK_MODEL = "gemini-test-fallback";
  });

  it("streams non-thought text deltas, filters part.thought, and preserves thoughtSignature in modelContent", async () => {
    generateContentStreamMock.mockResolvedValueOnce(
      (async function* () {
        yield {
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ thought: true, text: "Hidden internal chain of thought" }],
              },
            },
          ],
        };
        yield {
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: '{"directAnswer":"Net ', thoughtSignature: "sig_abc" }],
              },
            },
          ],
        };
        yield {
          candidates: [
            {
              finishReason: "STOP",
              content: {
                role: "model",
                parts: [{ text: 'sales grew."}' }],
              },
            },
          ],
        };
      })()
    );

    const runtime = createServerGeminiInvoker();
    const deltas: string[] = [];
    const res = await runtime.invoke({
      model: runtime.primaryModel,
      contents: [{ role: "user", parts: [{ text: "How were sales?" }] }],
      config: {},
      timeoutMs: 5000,
      onTextDelta: (d) => deltas.push(d),
    });

    expect(deltas).toEqual(['{"directAnswer":"Net ', 'sales grew."}']);
    expect(res.text).toBe('{"directAnswer":"Net sales grew."}');
    expect(res.text).not.toContain("Hidden internal chain of thought");
    expect(res.finishReason).toBe("STOP");
    expect(res.modelContent?.parts?.[1]).toEqual(
      expect.objectContaining({ thoughtSignature: "sig_abc" })
    );
  });

  it("accumulates streamed functionCalls with thoughtSignature and aborts cleanly via caller AbortSignal", async () => {
    generateContentStreamMock.mockResolvedValueOnce(
      (async function* () {
        yield {
          functionCalls: [
            { id: "fc-1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
          ],
          candidates: [
            {
              finishReason: "STOP",
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      id: "fc-1",
                      name: "get_profit_and_loss",
                      args: { preset: "latest_month" },
                    },
                    thoughtSignature: "sig_fc_1",
                  },
                ],
              },
            },
          ],
        };
      })()
    );

    const runtime = createServerGeminiInvoker();
    const deltas: string[] = [];
    const fcRes = await runtime.invoke({
      model: runtime.primaryModel,
      contents: [{ role: "user", parts: [{ text: "Profit?" }] }],
      config: {},
      timeoutMs: 5000,
      onTextDelta: (d) => deltas.push(d),
    });

    expect(deltas).toEqual([]);
    expect(fcRes.functionCalls).toHaveLength(1);
    expect(fcRes.modelContent?.parts?.[0]).toEqual(
      expect.objectContaining({ thoughtSignature: "sig_fc_1" })
    );

    // Mid-stream cancellation via abortSignal throws MONARCH_STREAM_ABORTED cleanly
    const abortCtrl = new AbortController();
    generateContentStreamMock.mockResolvedValueOnce(
      (async function* () {
        yield {
          candidates: [
            {
              content: { role: "model", parts: [{ text: '{"directAnswer":"Start ' }] },
            },
          ],
        };
        abortCtrl.abort();
        await new Promise((resolve) => setTimeout(resolve, 200));
        yield {
          candidates: [
            {
              content: { role: "model", parts: [{ text: 'never reached"}' }] },
            },
          ],
        };
      })()
    );

    let caught: unknown = null;
    try {
      await runtime.invoke({
        model: runtime.primaryModel,
        contents: [{ role: "user", parts: [{ text: "Profit?" }] }],
        config: {},
        timeoutMs: 5000,
        abortSignal: abortCtrl.signal,
        onTextDelta: () => {},
      });
    } catch (err) {
      caught = err;
    }

    expect(isStreamAbortError(caught)).toBe(true);
  });
});
