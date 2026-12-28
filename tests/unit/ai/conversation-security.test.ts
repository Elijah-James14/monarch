import { describe, expect, it, vi } from "vitest";
import { buildSafeGeminiHistoryFromDbRows } from "../../../src/lib/ai/conversation-store";
import {
  getSessionCookieOptions,
  issueSignedSessionToken,
  lookupExistingServerSession,
  resolveNormalizedThreadId,
  verifySignedSessionToken,
} from "../../../src/lib/ai/session";

const SECRET = "unit-test-signing-secret-0123456789abcdef";

describe("Stage 3 Conversation History Security & Session Isolation", () => {
  it("normalizes DB messages into strictly alternating bounded windows and filters incomplete status", () => {
    const mkRow = (
      idx: number,
      role: "user" | "assistant",
      status: "completed" | "error" | "rate_limited",
      content: string,
      periodWindow?: string
    ) => ({
      id: `00000000-0000-4000-8000-0000000000${String(idx).padStart(2, "0")}`,
      session_id: "11111111-1111-4000-8000-000000000001",
      role,
      content,
      context_type: "analyst_chat" as const,
      context_payload_json: periodWindow ? { periodWindow, toolNames: ["get_profit_and_loss"] } : null,
      model_used: role === "assistant" ? "gemini-model" : null,
      status,
      created_at: `2026-11-30T10:0${idx}:00.000Z`,
    });

    const rows = [
      // Orphaned leading model turn must be dropped cleanly
      mkRow(1, "assistant", "completed", "Orphan reply"),
      mkRow(2, "user", "completed", "Turn 1 user"),
      mkRow(3, "assistant", "completed", "Turn 1 assistant", "2026-11-01 to 2026-11-30"),
      // Failed message must be excluded
      mkRow(4, "assistant", "error", "Failed answer"),
      // Consecutive user without assistant reply -> repaired alternation
      mkRow(5, "user", "completed", "Turn 2 user"),
      mkRow(6, "user", "completed", "Turn 2 duplicate user"),
      mkRow(7, "assistant", "completed", "Turn 2 assistant", "2026-11-01 to 2026-11-30"),
      // Trailing user without model reply gets popped cleanly before new incoming prompt
      mkRow(8, "user", "completed", "Dangling user prompt"),
    ];

    const history = buildSafeGeminiHistoryFromDbRows(rows, 10);
    expect(history).toHaveLength(4);
    expect(history.map((h) => h.role)).toEqual(["user", "model", "user", "model"]);
    expect(history[0]?.parts?.[0]?.text).toBe("Turn 1 user");
    expect(history[1]?.parts?.[0]?.text).toContain("Historical context only");
    expect(history[1]?.parts?.[0]?.text).toContain("Turn 1 assistant");
    expect(history[2]?.parts?.[0]?.text).toBe("Turn 2 user");

    // Verify bounded sliding window trims oldest messages cleanly while keeping user/model pairing
    const capped = buildSafeGeminiHistoryFromDbRows(rows, 2);
    expect(capped).toHaveLength(2);
    expect(capped.map((h) => h.role)).toEqual(["user", "model"]);
    expect(capped[1]?.parts?.[0]?.text).toContain("Turn 2 assistant");
  });

  it("rejects tampered signatures, expired tokens, wrong DB session hashes, and marks production cookies Secure", async () => {
    const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
    const issued = issueSignedSessionToken({
      signingSecret: SECRET,
      nowMs,
      ttlSeconds: 3600,
    });

    expect(verifySignedSessionToken(issued.cookieValue, SECRET, nowMs + 1000)?.sessionId).toBe(
      issued.sessionId
    );
    // Expired
    expect(verifySignedSessionToken(issued.cookieValue, SECRET, nowMs + 3601_000)).toBeNull();
    // Wrong signing secret / forged signature
    expect(verifySignedSessionToken(issued.cookieValue, `${SECRET}_tampered`, nowMs)).toBeNull();

    // Cross-session DB hash mismatch rejected cleanly
    const mockAdmin = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: {
                id: issued.sessionId,
                session_token_hash: "00000000000000000000000000000000_mismatch",
                turn_count: 5,
              },
              error: null,
            })),
          })),
        })),
      })),
    };

    const crossSession = await lookupExistingServerSession({
      rawCookieValue: issued.cookieValue,
      signingSecret: SECRET,
      nowMs,
      adminClient: mockAdmin as never,
    });
    expect(crossSession).toBeNull();

    // Thread IDs normalize safely without creating new session identities
    expect(resolveNormalizedThreadId("thread-2")).toBe("thread-2");
    expect(resolveNormalizedThreadId("bad thread / ../")).toBe("thread-1");

    // Production HTTPS cookie check
    const origNodeEnv = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "production");
    try {
      const opts = getSessionCookieOptions();
      expect(opts.httpOnly).toBe(true);
      expect(opts.sameSite).toBe("lax");
      expect(opts.secure).toBe(true);
    } finally {
      vi.stubEnv("NODE_ENV", origNodeEnv ?? "test");
    }
  });
});
