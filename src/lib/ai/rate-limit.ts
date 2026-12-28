import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  getAiSafeguardConfig,
  getIpHashSalt,
  type AiSafeguardEnvConfig,
} from "@/lib/config/env";
import { createServiceRoleAdminClient } from "@/lib/db/client";

const VALID_IP_CANDIDATE_RE = /^[a-fA-F0-9:.]{3,45}$/;
const WAT_OFFSET_MS = 60 * 60 * 1000;

export type HeaderLookupSource =
  | Headers
  | Record<string, string | string[] | undefined>;

export type BlockedRateLimitScope =
  | "session_hourly"
  | "session_daily"
  | "ip_hourly"
  | "ip_daily"
  | "session_turn_limit";

export interface AtomicRateLimitResult {
  allowed: boolean;
  blockedScope: BlockedRateLimitScope | null;
  retryAfterSeconds: number;
  counts: {
    sessionHourly: number;
    sessionDaily: number;
    ipHourly: number;
    ipDaily: number;
  };
}

function readHeaderValue(
  source: HeaderLookupSource,
  headerName: string
): string | null {
  if (source instanceof Headers) {
    return source.get(headerName);
  }
  const lowerTarget = headerName.toLowerCase();
  for (const [k, v] of Object.entries(source)) {
    if (k.toLowerCase() !== lowerTarget) continue;
    const raw = Array.isArray(v) ? v[0] : v;
    return typeof raw === "string" ? raw : null;
  }
  return null;
}

function normalizeIpCandidate(raw: string): string | null {
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Strip IPv6 bracket wrapper and optional :port if present
  if (cleaned.startsWith("[")) {
    const closeIdx = cleaned.indexOf("]");
    if (closeIdx > 1) {
      cleaned = cleaned.slice(1, closeIdx);
    }
  } else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(cleaned)) {
    cleaned = cleaned.slice(0, cleaned.lastIndexOf(":"));
  }

  if (cleaned.toLowerCase().startsWith("::ffff:")) {
    cleaned = cleaned.slice(7);
  }

  // Drop IPv6 zone identifier if any
  const zoneIdx = cleaned.indexOf("%");
  if (zoneIdx > 0) {
    cleaned = cleaned.slice(0, zoneIdx);
  }

  return VALID_IP_CANDIDATE_RE.test(cleaned) ? cleaned.toLowerCase() : null;
}

function pickRightmostValidIp(headerVal: string | null): string | null {
  if (!headerVal) return null;
  const parts = headerVal.split(",");
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const normalized = normalizeIpCandidate(parts[i] ?? "");
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Extracts client IP strictly from platform-controlled proxy headers before falling
 * back to rightmost x-forwarded-for (never trusting client-spoofed leftmost entries).
 */
export function extractTrustedClientIp(headers: HeaderLookupSource): string {
  const vercelForwarded = pickRightmostValidIp(
    readHeaderValue(headers, "x-vercel-forwarded-for")
  );
  if (vercelForwarded) return vercelForwarded;

  const realIp = normalizeIpCandidate(readHeaderValue(headers, "x-real-ip") ?? "");
  if (realIp) return realIp;

  const forwardedRightmost = pickRightmostValidIp(
    readHeaderValue(headers, "x-forwarded-for")
  );
  if (forwardedRightmost) return forwardedRightmost;

  return "127.0.0.1";
}

export function hashIpAddress(ip: string, salt: string): string {
  if (!salt || salt.trim().length < 16) {
    throw new Error("A strong IP_HASH_SALT is required before hashing client IPs.");
  }
  const normalized = normalizeIpCandidate(ip) ?? "unknown";
  return createHash("sha256")
    .update(`monarch-ip:${salt}:${normalized}`, "utf8")
    .digest("hex");
}

export function hashSessionIdentifier(sessionId: string): string {
  return createHash("sha256")
    .update(`monarch-sess:${sessionId}`, "utf8")
    .digest("hex");
}

/**
 * Computes deterministic UTC-hour and Africa/Lagos (WAT) calendar-day window starts.
 */
export function resolveRateLimitWindows(now: Date = new Date()): {
  hourWindowStartIso: string;
  dayWindowStartIso: string;
  nowIso: string;
} {
  const nowMs = now.getTime();
  const hourStartMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    now.getUTCHours(),
    0,
    0,
    0
  );

  // Determine current calendar date in Africa/Lagos (UTC+1), then convert WAT midnight back to UTC
  const watShifted = new Date(nowMs + WAT_OFFSET_MS);
  const watMidnightAsUtcMs = Date.UTC(
    watShifted.getUTCFullYear(),
    watShifted.getUTCMonth(),
    watShifted.getUTCDate(),
    0,
    0,
    0,
    0
  );
  const dayStartMs = watMidnightAsUtcMs - WAT_OFFSET_MS;

  return {
    hourWindowStartIso: new Date(hourStartMs).toISOString(),
    dayWindowStartIso: new Date(dayStartMs).toISOString(),
    nowIso: now.toISOString(),
  };
}

export const EXPLAIN_CACHE_HOURLY_SESSION_LIMIT = 120;
export const EXPLAIN_CACHE_HOURLY_IP_LIMIT = 240;

const AtomicRpcRowSchema = z.object({
  allowed: z.boolean(),
  blocked_scope: z
    .enum(["session_hourly", "session_daily", "ip_hourly", "ip_daily", "invalid_limit"])
    .nullable(),
  retry_after_seconds: z.number().int(),
  session_hourly_count: z.number().int(),
  session_daily_count: z.number().int(),
  ip_hourly_count: z.number().int(),
  ip_daily_count: z.number().int(),
});

const SingleWindowLimitRowSchema = z.object({
  allowed: z.boolean(),
  current_count: z.number().int(),
});

export interface ExplainCacheGuardResult {
  allowed: boolean;
  blockedScope: "explain_cache_session_hourly" | "explain_cache_ip_hourly" | null;
  retryAfterSeconds: number;
}

/**
 * Enforces session turn limit + atomic 4-window PostgreSQL sliding-bucket quotas
 * in a single transactional RPC call (`check_and_increment_all_rate_limits`),
 * ensuring zero partial counter burns when any limit rejects.
 */
export async function enforceAtomicAiRateLimits(params: {
  sessionId: string;
  turnCount: number;
  clientIp: string;
  safeguards?: Partial<AiSafeguardEnvConfig>;
  ipHashSalt?: string;
  now?: Date;
  adminClient?: SupabaseClient;
}): Promise<AtomicRateLimitResult> {
  if (typeof window !== "undefined") {
    throw new Error("enforceAtomicAiRateLimits must never execute client-side.");
  }

  const defaults = getAiSafeguardConfig();
  const cfg: AiSafeguardEnvConfig = {
    maxMessageChars: params.safeguards?.maxMessageChars ?? defaults.maxMessageChars,
    maxTurnsPerSession:
      params.safeguards?.maxTurnsPerSession ?? defaults.maxTurnsPerSession,
    perSessionHourlyLimit:
      params.safeguards?.perSessionHourlyLimit ?? defaults.perSessionHourlyLimit,
    perSessionDailyLimit:
      params.safeguards?.perSessionDailyLimit ?? defaults.perSessionDailyLimit,
    perIpHourlyLimit: params.safeguards?.perIpHourlyLimit ?? defaults.perIpHourlyLimit,
    perIpDailyLimit: params.safeguards?.perIpDailyLimit ?? defaults.perIpDailyLimit,
  };

  // Enforce per-session turn limit BEFORE incrementing any rate-limit buckets
  if (params.turnCount >= cfg.maxTurnsPerSession) {
    return {
      allowed: false,
      blockedScope: "session_turn_limit",
      retryAfterSeconds: 0,
      counts: {
        sessionHourly: 0,
        sessionDaily: 0,
        ipHourly: 0,
        ipDaily: 0,
      },
    };
  }

  const salt = params.ipHashSalt ?? getIpHashSalt();
  const sessionHash = hashSessionIdentifier(params.sessionId);
  const ipHash = hashIpAddress(params.clientIp, salt);
  const windows = resolveRateLimitWindows(params.now);
  const adminClient = params.adminClient ?? createServiceRoleAdminClient();

  const { data, error } = await adminClient.rpc("check_and_increment_all_rate_limits", {
    p_session_hash: sessionHash,
    p_ip_hash: ipHash,
    p_hour_window_start: windows.hourWindowStartIso,
    p_day_window_start: windows.dayWindowStartIso,
    p_session_hourly_max: cfg.perSessionHourlyLimit,
    p_session_daily_max: cfg.perSessionDailyLimit,
    p_ip_hourly_max: cfg.perIpHourlyLimit,
    p_ip_daily_max: cfg.perIpDailyLimit,
    p_now: windows.nowIso,
  });

  if (error) {
    throw new Error(`Atomic rate-limit RPC failed: ${error.message}`);
  }

  const firstRow = Array.isArray(data) ? data[0] : data;
  const parsed = AtomicRpcRowSchema.parse(firstRow);

  const blockedScope: BlockedRateLimitScope | null =
    parsed.blocked_scope === "invalid_limit" ? "session_hourly" : parsed.blocked_scope;

  return {
    allowed: parsed.allowed,
    blockedScope,
    retryAfterSeconds: parsed.retry_after_seconds,
    counts: {
      sessionHourly: parsed.session_hourly_count,
      sessionDaily: parsed.session_daily_count,
      ipHourly: parsed.ip_hourly_count,
      ipDaily: parsed.ip_daily_count,
    },
  };
}

/**
 * Protects PostgreSQL from excessive `/api/ai/explain` cache polling without
 * consuming the stricter Gemini synthesis quotas (`15/hr` session, `60/hr` IP).
 */
export async function enforceExplainCacheReadGuard(params: {
  sessionId: string;
  clientIp: string;
  sessionHourlyMax?: number;
  ipHourlyMax?: number;
  ipHashSalt?: string;
  now?: Date;
  adminClient?: SupabaseClient;
}): Promise<ExplainCacheGuardResult> {
  if (typeof window !== "undefined") {
    throw new Error("enforceExplainCacheReadGuard must never execute client-side.");
  }

  const nowDate = params.now ?? new Date();
  const windows = resolveRateLimitWindows(nowDate);
  const hourEndMs = new Date(windows.hourWindowStartIso).getTime() + 60 * 60 * 1000;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((hourEndMs - nowDate.getTime()) / 1000)
  );

  const salt = params.ipHashSalt ?? getIpHashSalt();
  const sessionCacheHash = `explain_cache_hr:${hashSessionIdentifier(params.sessionId)}`;
  const ipCacheHash = `explain_cache_ip_hr:${hashIpAddress(params.clientIp, salt)}`;
  const adminClient = params.adminClient ?? createServiceRoleAdminClient();

  const { data: sessData, error: sessErr } = await adminClient.rpc(
    "check_and_increment_rate_limit",
    {
      p_scope_type: "session",
      p_identifier_hash: sessionCacheHash,
      p_window_start: windows.hourWindowStartIso,
      p_max_requests:
        params.sessionHourlyMax ?? EXPLAIN_CACHE_HOURLY_SESSION_LIMIT,
    }
  );
  if (sessErr) {
    throw new Error(`Explain cache session guard RPC failed: ${sessErr.message}`);
  }
  const sessRow = SingleWindowLimitRowSchema.parse(
    Array.isArray(sessData) ? sessData[0] : sessData
  );
  if (!sessRow.allowed) {
    return {
      allowed: false,
      blockedScope: "explain_cache_session_hourly",
      retryAfterSeconds,
    };
  }

  const { data: ipData, error: ipErr } = await adminClient.rpc(
    "check_and_increment_rate_limit",
    {
      p_scope_type: "ip",
      p_identifier_hash: ipCacheHash,
      p_window_start: windows.hourWindowStartIso,
      p_max_requests: params.ipHourlyMax ?? EXPLAIN_CACHE_HOURLY_IP_LIMIT,
    }
  );
  if (ipErr) {
    throw new Error(`Explain cache IP guard RPC failed: ${ipErr.message}`);
  }
  const ipRow = SingleWindowLimitRowSchema.parse(
    Array.isArray(ipData) ? ipData[0] : ipData
  );
  if (!ipRow.allowed) {
    return {
      allowed: false,
      blockedScope: "explain_cache_ip_hourly",
      retryAfterSeconds,
    };
  }

  return {
    allowed: true,
    blockedScope: null,
    retryAfterSeconds: 0,
  };
}
