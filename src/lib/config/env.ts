import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

function assertServerContext(getterName: string): void {
  if (typeof window !== "undefined") {
    throw new Error(`${getterName} must never execute in browser client code.`);
  }
}

/**
 * Loads .env.local (then .env) once for CLI/Node scripts without overriding
 * variables already injected by the runtime environment.
 */
export function loadRuntimeEnv(): void {
  if (envLoaded) return;
  envLoaded = true;

  const cwd = process.cwd();
  const envLocalPath = path.join(cwd, ".env.local");
  const envPath = path.join(cwd, ".env");

  if (existsSync(envLocalPath)) {
    dotenv.config({ path: envLocalPath, override: false });
  }
  if (existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

const PublicSupabaseEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
});

const AdminSupabaseEnvSchema = PublicSupabaseEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
});

const DatabaseUrlSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required for migrations, seeding, and SQL reconciliation"),
});

const AiSafeguardsEnvSchema = z.object({
  AI_RATE_LIMIT_SESSION_HOURLY: z.coerce.number().int().min(1).max(1000).default(15),
  AI_RATE_LIMIT_SESSION_DAILY: z.coerce.number().int().min(1).max(5000).default(40),
  AI_RATE_LIMIT_IP_HOURLY: z.coerce.number().int().min(1).max(5000).default(60),
  AI_RATE_LIMIT_IP_DAILY: z.coerce.number().int().min(1).max(20000).default(200),
  AI_MAX_TURNS_PER_SESSION: z.coerce.number().int().min(1).max(100).default(20),
  AI_MAX_MESSAGE_CHARS: z.coerce.number().int().min(100).max(4000).default(1200),
});

const AiGeminiEnvSchema = z.object({
  GEMINI_API_KEY: z.string().trim().min(1, "GEMINI_API_KEY is required"),
  GEMINI_MODEL: z.string().trim().min(1, "GEMINI_MODEL is required"),
  GEMINI_FALLBACK_MODEL: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

const SessionSecretSchema = z
  .string()
  .trim()
  .min(32, "SESSION_SIGNING_SECRET must be at least 32 characters long");

const IpHashSaltSchema = z
  .string()
  .trim()
  .min(16, "IP_HASH_SALT must be at least 16 characters long");

export interface AiSafeguardEnvConfig {
  maxMessageChars: number;
  maxTurnsPerSession: number;
  perSessionHourlyLimit: number;
  perSessionDailyLimit: number;
  perIpHourlyLimit: number;
  perIpDailyLimit: number;
}

export function getPublicSupabaseEnv(): z.infer<typeof PublicSupabaseEnvSchema> {
  loadRuntimeEnv();
  return PublicSupabaseEnvSchema.parse(process.env);
}

export function getServerSupabaseAdminEnv(): z.infer<typeof AdminSupabaseEnvSchema> {
  assertServerContext("getServerSupabaseAdminEnv");
  loadRuntimeEnv();
  return AdminSupabaseEnvSchema.parse(process.env);
}

export function getDatabaseUrl(): string {
  assertServerContext("getDatabaseUrl");
  loadRuntimeEnv();
  return DatabaseUrlSchema.parse(process.env).DATABASE_URL;
}

export function hasDatabaseUrl(): boolean {
  assertServerContext("hasDatabaseUrl");
  loadRuntimeEnv();
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function hasPublicSupabaseEnv(): boolean {
  loadRuntimeEnv();
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function hasSupabaseRestKeys(): boolean {
  assertServerContext("hasSupabaseRestKeys");
  loadRuntimeEnv();
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function getAiSafeguardConfig(): AiSafeguardEnvConfig {
  loadRuntimeEnv();
  const parsed = AiSafeguardsEnvSchema.parse({
    AI_RATE_LIMIT_SESSION_HOURLY: process.env.AI_RATE_LIMIT_SESSION_HOURLY || undefined,
    AI_RATE_LIMIT_SESSION_DAILY: process.env.AI_RATE_LIMIT_SESSION_DAILY || undefined,
    AI_RATE_LIMIT_IP_HOURLY: process.env.AI_RATE_LIMIT_IP_HOURLY || undefined,
    AI_RATE_LIMIT_IP_DAILY: process.env.AI_RATE_LIMIT_IP_DAILY || undefined,
    AI_MAX_TURNS_PER_SESSION: process.env.AI_MAX_TURNS_PER_SESSION || undefined,
    AI_MAX_MESSAGE_CHARS: process.env.AI_MAX_MESSAGE_CHARS || undefined,
  });

  return {
    maxMessageChars: parsed.AI_MAX_MESSAGE_CHARS,
    maxTurnsPerSession: parsed.AI_MAX_TURNS_PER_SESSION,
    perSessionHourlyLimit: parsed.AI_RATE_LIMIT_SESSION_HOURLY,
    perSessionDailyLimit: parsed.AI_RATE_LIMIT_SESSION_DAILY,
    perIpHourlyLimit: parsed.AI_RATE_LIMIT_IP_HOURLY,
    perIpDailyLimit: parsed.AI_RATE_LIMIT_IP_DAILY,
  };
}

export function getAiGeminiEnv(): z.infer<typeof AiGeminiEnvSchema> {
  assertServerContext("getAiGeminiEnv");
  loadRuntimeEnv();
  return AiGeminiEnvSchema.parse({
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    GEMINI_FALLBACK_MODEL: process.env.GEMINI_FALLBACK_MODEL,
  });
}

export function getSessionSigningSecret(): string {
  assertServerContext("getSessionSigningSecret");
  loadRuntimeEnv();
  return SessionSecretSchema.parse(process.env.SESSION_SIGNING_SECRET);
}

export function getIpHashSalt(): string {
  assertServerContext("getIpHashSalt");
  loadRuntimeEnv();
  return IpHashSaltSchema.parse(process.env.IP_HASH_SALT);
}

export function hasAiGeminiEnv(): boolean {
  assertServerContext("hasAiGeminiEnv");
  loadRuntimeEnv();
  return Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_MODEL?.trim()
  );
}

export function hasSessionSigningSecret(): boolean {
  assertServerContext("hasSessionSigningSecret");
  loadRuntimeEnv();
  return SessionSecretSchema.safeParse(process.env.SESSION_SIGNING_SECRET).success;
}

export function hasIpHashSalt(): boolean {
  assertServerContext("hasIpHashSalt");
  loadRuntimeEnv();
  return IpHashSaltSchema.safeParse(process.env.IP_HASH_SALT).success;
}

/**
 * Returns ONLY missing server AI environment key names (never secret values)
 * for diagnostics, readiness checks, and env verification scripts.
 */
export function getMissingAiServerEnvKeys(): string[] {
  assertServerContext("getMissingAiServerEnvKeys");
  loadRuntimeEnv();
  const missing: string[] = [];
  if (!process.env.GEMINI_API_KEY?.trim()) missing.push("GEMINI_API_KEY");
  if (!process.env.GEMINI_MODEL?.trim()) missing.push("GEMINI_MODEL");
  if (!SessionSecretSchema.safeParse(process.env.SESSION_SIGNING_SECRET).success) {
    missing.push("SESSION_SIGNING_SECRET");
  }
  if (!IpHashSaltSchema.safeParse(process.env.IP_HASH_SALT).success) {
    missing.push("IP_HASH_SALT");
  }
  return missing;
}
