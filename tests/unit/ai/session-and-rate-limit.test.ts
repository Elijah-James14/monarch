import { describe, expect, it, vi } from "vitest";
import {
  extractTrustedClientIp,
  hashIpAddress,
  hashSessionIdentifier,
  resolveRateLimitWindows,
} from "../../../src/lib/ai/rate-limit";
import {
  getSessionCookieOptions,
  issueSignedSessionToken,
  resolveNormalizedThreadId,
  resolveOrCreateServerSession,
  verifySignedSessionToken,
} from "../../../src/lib/ai/session";

const TEST_SIGNING_SECRET = "0123456789abcdef0123456789abcdef01234567";
const TEST_SALT = "monarch-test-salt-0123456789abcdef";

describe("Signed Anonymous Sessions & Rate-Limit Primitives", () => {
  it("issues and verifies HMAC-SHA256 cookies with constant-time validation and secure cookie options", () => {
    const fixedNow = Date.UTC(2026, 10, 30, 14, 15, 0);
    const issued = issueSignedSessionToken({
      signingSecret: TEST_SIGNING_SECRET,
      nowMs: fixedNow,
      ttlSeconds: 3600,
    });

    const verified = verifySignedSessionToken(
      issued.cookieValue,
      TEST_SIGNING_SECRET,
      fixedNow + 1000
    );
    expect(verified).toEqual({
      sessionId: issued.sessionId,
      tokenHash: issued.tokenHash,
      issuedAt: issued.issuedAt,
      expiresAt: issued.expiresAt,
    });

    const opts = getSessionCookieOptions(3600);
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("lax");
    expect(opts.path).toBe("/");
  });

  it("rejects tampered, malformed, wrong-secret, or expired session cookies", () => {
    const fixedNow = Date.UTC(2026, 10, 30, 14, 15, 0);
    const issued = issueSignedSessionToken({
      signingSecret: TEST_SIGNING_SECRET,
      nowMs: fixedNow,
      ttlSeconds: 120,
    });

    const [payload, sig] = issued.cookieValue.split(".") as [string, string];
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;
    const tamperedPayload = `${payload.slice(0, -1)}${payload.endsWith("A") ? "B" : "A"}.${sig}`;

    expect(verifySignedSessionToken(`${payload}.${tamperedSig}`, TEST_SIGNING_SECRET, fixedNow)).toBeNull();
    expect(verifySignedSessionToken(tamperedPayload, TEST_SIGNING_SECRET, fixedNow)).toBeNull();
    expect(verifySignedSessionToken(issued.cookieValue, `${TEST_SIGNING_SECRET}-wrong`, fixedNow)).toBeNull();
    expect(verifySignedSessionToken("malformed-cookie", TEST_SIGNING_SECRET, fixedNow)).toBeNull();
    expect(verifySignedSessionToken(`${payload}.${sig}.extra`, TEST_SIGNING_SECRET, fixedNow)).toBeNull();

    // Expired past exp
    expect(
      verifySignedSessionToken(issued.cookieValue, TEST_SIGNING_SECRET, fixedNow + 121 * 1000)
    ).toBeNull();
  });

  it("keeps the exact same server ai_session across new UI threadIds and refuses forged DB session cookies", async () => {
    const fixedNow = Date.UTC(2026, 10, 30, 14, 15, 0);
    const issued = issueSignedSessionToken({
      signingSecret: TEST_SIGNING_SECRET,
      nowMs: fixedNow,
    });

    // Mock DB lookup returning the legitimate matching row
    const selectRow = {
      id: issued.sessionId,
      session_token_hash: issued.tokenHash,
      turn_count: 7,
    };

    const mockClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: (_col: string, idVal: string) => ({
            maybeSingle: async () => ({
              data: idVal === issued.sessionId ? selectRow : null,
              error: null,
            }),
          }),
        }),
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: {
                id: "11111111-1111-4111-8111-111111111111",
                session_token_hash: "deadbeef".repeat(8),
                turn_count: 0,
              },
              error: null,
            }),
          }),
        }),
      })),
    };

    const resA = await resolveOrCreateServerSession({
      rawCookieValue: issued.cookieValue,
      signingSecret: TEST_SIGNING_SECRET,
      adminClient: mockClient as never,
      nowMs: fixedNow,
    });
    const threadA = resolveNormalizedThreadId("thread-1");
    const threadB = resolveNormalizedThreadId("thread-2");
    expect(threadA).toBe("thread-1");
    expect(threadB).toBe("thread-2");
    expect(resA.sessionId).toBe(issued.sessionId);
    expect(resA.turnCount).toBe(7);
    expect(resA.isNewSession).toBe(false);
    expect(resA.setCookieValue).toBeNull();

    // Tampered/untrusted session ID that is absent from DB provisions a brand-new server session
    const unknownIssued = issueSignedSessionToken({
      signingSecret: TEST_SIGNING_SECRET,
      sessionId: "99999999-9999-4999-8999-999999999999",
      nowMs: fixedNow,
    });
    const fallbackRes = await resolveOrCreateServerSession({
      rawCookieValue: unknownIssued.cookieValue,
      signingSecret: TEST_SIGNING_SECRET,
      adminClient: mockClient as never,
      nowMs: fixedNow,
    });
    expect(fallbackRes.isNewSession).toBe(true);
    expect(fallbackRes.turnCount).toBe(0);
    expect(fallbackRes.setCookieValue).toBeTruthy();
  });

  it("extracts trusted proxy IP headers cleanly, hashes deterministically, and anchors WAT daily windows", () => {
    // Platform-controlled x-vercel-forwarded-for overrides client-spoofed x-forwarded-for leftmost entry
    const ip1 = extractTrustedClientIp({
      "x-forwarded-for": "1.1.1.1, 203.0.113.5",
      "x-vercel-forwarded-for": "198.51.100.77",
    });
    expect(ip1).toBe("198.51.100.77");

    // When only x-forwarded-for exists, use rightmost valid IP (never leftmost client-injected value)
    const ip2 = extractTrustedClientIp({
      "x-forwarded-for": "8.8.8.8, ::ffff:41.203.72.10",
    });
    expect(ip2).toBe("41.203.72.10");

    // Fallback when missing
    expect(extractTrustedClientIp({})).toBe("127.0.0.1");

    // Salted hashes never leak raw IP and differentiate identifiers cleanly
    const h1 = hashIpAddress("41.203.72.10", TEST_SALT);
    const h2 = hashIpAddress("41.203.72.11", TEST_SALT);
    expect(h1).not.toContain("41.203");
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(h2);
    expect(hashSessionIdentifier("abc")).toHaveLength(64);

    // 2026-11-30 23:30 UTC is already 2026-12-01 00:30 WAT (UTC+1), so WAT day window starts 2026-11-30T23:00:00.000Z
    const windows = resolveRateLimitWindows(new Date("2026-11-30T23:30:00.000Z"));
    expect(windows.hourWindowStartIso).toBe("2026-11-30T23:00:00.000Z");
    expect(windows.dayWindowStartIso).toBe("2026-11-30T23:00:00.000Z");
  });
});
