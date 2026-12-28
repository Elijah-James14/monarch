import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ThreadIdSchema } from "@/lib/analyst/analyst-contract";
import { getSessionSigningSecret } from "@/lib/config/env";
import { createServiceRoleAdminClient } from "@/lib/db/client";

export const MONARCH_AI_SESSION_COOKIE = "monarch_ai_session";
export const DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MAX_CLOCK_SKEW_SECONDS = 60;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

const TokenPayloadSchema = z.object({
  sid: z.string().uuid(),
  tok: z.string().min(32).max(128),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
});

export interface IssuedSignedSessionToken {
  cookieValue: string;
  sessionId: string;
  tokenHash: string;
  issuedAt: number;
  expiresAt: number;
}

export interface VerifiedSessionToken {
  sessionId: string;
  tokenHash: string;
  issuedAt: number;
  expiresAt: number;
}

export interface ServerAiSessionState {
  sessionId: string;
  sessionTokenHash: string;
  turnCount: number;
  isNewSession: boolean;
  setCookieValue: string | null;
  cookieOptions: ReturnType<typeof getSessionCookieOptions>;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256Base64Url(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data, "utf8").digest("base64url");
}

export function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function getSessionCookieOptions(maxAgeSeconds = DEFAULT_SESSION_TTL_SECONDS) {
  return {
    name: MONARCH_AI_SESSION_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * Normalizes a client UI conversation threadId safely.
 * Note: Thread switches inside one browser visitor session NEVER create or reset
 * the signed session identity or session-level quotas.
 */
export function resolveNormalizedThreadId(rawThreadId?: string | null): string {
  if (!rawThreadId) return "thread-1";
  const parsed = ThreadIdSchema.safeParse(rawThreadId);
  return parsed.success ? parsed.data : "thread-1";
}

/**
 * Mints and HMAC-SHA256-signs an opaque anonymous session token bound to a server
 * UUID and secret random nonce whose SHA-256 hash is persisted in ai_sessions.
 */
export function issueSignedSessionToken(params: {
  signingSecret: string;
  sessionId?: string;
  secretNonceHex?: string;
  nowMs?: number;
  ttlSeconds?: number;
}): IssuedSignedSessionToken {
  if (!params.signingSecret || params.signingSecret.trim().length < 16) {
    throw new Error("A strong SESSION_SIGNING_SECRET is required to sign session cookies.");
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttl = Math.max(60, Math.trunc(params.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS));
  const sessionId = params.sessionId ?? randomUUID();
  const tok = params.secretNonceHex ?? randomBytes(24).toString("hex");
  const iat = nowSec;
  const exp = nowSec + ttl;

  const validated = TokenPayloadSchema.parse({ sid: sessionId, tok, iat, exp });
  const encodedPayload = Buffer.from(JSON.stringify(validated), "utf8").toString(
    "base64url"
  );
  const sig = hmacSha256Base64Url(encodedPayload, params.signingSecret);

  return {
    cookieValue: `${encodedPayload}.${sig}`,
    sessionId: validated.sid,
    tokenHash: sha256Hex(validated.tok),
    issuedAt: validated.iat,
    expiresAt: validated.exp,
  };
}

/**
 * Verifies cookie structure, constant-time HMAC signature, expiry, and schema.
 * Returns null cleanly on malformed, tampered, or expired cookies.
 */
export function verifySignedSessionToken(
  rawCookieValue: string | undefined | null,
  signingSecret: string,
  nowMs?: number
): VerifiedSessionToken | null {
  if (
    typeof rawCookieValue !== "string" ||
    rawCookieValue.length === 0 ||
    rawCookieValue.length > 2048 ||
    !signingSecret
  ) {
    return null;
  }

  const dotIdx = rawCookieValue.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== rawCookieValue.lastIndexOf(".")) {
    return null;
  }

  const encodedPayload = rawCookieValue.slice(0, dotIdx);
  const providedSig = rawCookieValue.slice(dotIdx + 1);
  if (!BASE64URL_RE.test(encodedPayload) || !BASE64URL_RE.test(providedSig)) {
    return null;
  }

  const expectedSig = hmacSha256Base64Url(encodedPayload, signingSecret);
  if (!constantTimeStringEqual(expectedSig, providedSig)) {
    return null;
  }

  let decodedJson: unknown;
  try {
    const rawJson = Buffer.from(encodedPayload, "base64url").toString("utf8");
    decodedJson = JSON.parse(rawJson);
  } catch {
    return null;
  }

  const parsed = TokenPayloadSchema.safeParse(decodedJson);
  if (!parsed.success) {
    return null;
  }

  const { sid, tok, iat, exp } = parsed.data;
  const nowSec = Math.floor((nowMs ?? Date.now()) / 1000);
  if (exp <= iat || exp <= nowSec || iat > nowSec + MAX_CLOCK_SKEW_SECONDS) {
    return null;
  }

  return {
    sessionId: sid,
    tokenHash: sha256Hex(tok),
    issuedAt: iat,
    expiresAt: exp,
  };
}

const DbSessionRowSchema = z.object({
  id: z.string().uuid(),
  session_token_hash: z.string().min(32),
  turn_count: z.number().int().min(0),
});

/**
 * Validates an existing signed cookie against PostgreSQL ai_sessions via service_role
 * without creating a new row when invalid or absent.
 */
export async function lookupExistingServerSession(params: {
  rawCookieValue?: string | null;
  signingSecret?: string;
  adminClient?: SupabaseClient;
  nowMs?: number;
}): Promise<Omit<ServerAiSessionState, "isNewSession" | "setCookieValue" | "cookieOptions"> | null> {
  if (typeof window !== "undefined") {
    throw new Error("lookupExistingServerSession must never execute client-side.");
  }

  const secret = params.signingSecret ?? getSessionSigningSecret();
  const verified = verifySignedSessionToken(params.rawCookieValue, secret, params.nowMs);
  if (!verified) {
    return null;
  }

  const client = params.adminClient ?? createServiceRoleAdminClient();
  const { data, error } = await client
    .from("ai_sessions")
    .select("id, session_token_hash, turn_count")
    .eq("id", verified.sessionId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const parsedRow = DbSessionRowSchema.safeParse(data);
  if (!parsedRow.success) {
    return null;
  }

  if (!constantTimeStringEqual(parsedRow.data.session_token_hash, verified.tokenHash)) {
    return null;
  }

  return {
    sessionId: parsedRow.data.id,
    sessionTokenHash: parsedRow.data.session_token_hash,
    turnCount: parsedRow.data.turn_count,
  };
}

/**
 * Resolves the active verified ai_sessions row for this browser cookie or provisions
 * a brand-new signed anonymous session row via service_role. Never accepts or
 * trusts client-supplied session IDs or thread resets to escape quota tracking.
 */
export async function resolveOrCreateServerSession(params: {
  rawCookieValue?: string | null;
  signingSecret?: string;
  ttlSeconds?: number;
  adminClient?: SupabaseClient;
  nowMs?: number;
}): Promise<ServerAiSessionState> {
  if (typeof window !== "undefined") {
    throw new Error("resolveOrCreateServerSession must never execute client-side.");
  }

  const secret = params.signingSecret ?? getSessionSigningSecret();
  const ttlSeconds = params.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const adminClient = params.adminClient ?? createServiceRoleAdminClient();

  const existing = await lookupExistingServerSession({
    rawCookieValue: params.rawCookieValue,
    signingSecret: secret,
    adminClient,
    nowMs: params.nowMs,
  });

  if (existing) {
    return {
      ...existing,
      isNewSession: false,
      setCookieValue: null,
      cookieOptions: getSessionCookieOptions(ttlSeconds),
    };
  }

  const issued = issueSignedSessionToken({
    signingSecret: secret,
    nowMs: params.nowMs,
    ttlSeconds,
  });

  const { data, error } = await adminClient
    .from("ai_sessions")
    .insert({
      id: issued.sessionId,
      session_token_hash: issued.tokenHash,
      turn_count: 0,
    })
    .select("id, session_token_hash, turn_count")
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to provision anonymous AI session: ${error?.message ?? "no row returned"}`
    );
  }

  const row = DbSessionRowSchema.parse(data);
  return {
    sessionId: row.id,
    sessionTokenHash: row.session_token_hash,
    turnCount: row.turn_count,
    isNewSession: true,
    setCookieValue: issued.cookieValue,
    cookieOptions: getSessionCookieOptions(ttlSeconds),
  };
}
