const SENSITIVE_KEY_RE =
  /^(api_?key|secret|password|token|authorization|session_token_hash|database_url|service_role|ip_hash_salt|session_signing_secret|cookie)$/i;

const ENV_SECRET_NAMES = [
  "GEMINI_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SESSION_SIGNING_SECRET",
  "IP_HASH_SALT",
  "DATABASE_URL",
] as const;

/**
 * Scrubs PostgreSQL credentials, Supabase secret keys, Gemini API keys,
 * JWT tokens, session cookies, and configured server env secrets from text
 * before writing logs or storing payloads.
 */
export function redactSensitiveText(input: string): string {
  if (!input) return input;

  let out = input
    .replace(/:\/\/([^:@\s]+):([^@\s]+)@/g, "://$1:***@")
    .replace(/\b(sb_secret_|AIza)[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED_JWT]"
    )
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, "Bearer [REDACTED]")
    .replace(/monarch_ai_session=[^;\s,"']+/gi, "monarch_ai_session=[REDACTED]");

  if (typeof process !== "undefined" && process.env) {
    for (const key of ENV_SECRET_NAMES) {
      const secretVal = process.env[key]?.trim();
      if (secretVal && secretVal.length >= 8 && out.includes(secretVal)) {
        out = out.split(secretVal).join("[REDACTED]");
      }
    }
  }

  return out;
}

/**
 * Recursively sanitizes JSON-serializable payloads for safe PostgreSQL persistence.
 */
export function sanitizeJsonForStorage(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED_DEPTH]";
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return redactSensitiveText(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 60).map((item) => sanitizeJsonForStorage(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else if (v !== undefined) {
        out[k] = sanitizeJsonForStorage(v, depth + 1);
      }
    }
    return out;
  }
  return redactSensitiveText(String(value));
}
