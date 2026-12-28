import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Pool, types } from "pg";
import WebSocket from "ws";
import {
  getDatabaseUrl,
  getPublicSupabaseEnv,
  getServerSupabaseAdminEnv,
} from "../config/env";

function getSupabaseRealtimeOptions() {
  if (typeof globalThis.WebSocket !== "undefined") {
    return undefined;
  }
  return {
    transport: WebSocket as unknown as typeof globalThis.WebSocket,
  };
}

// OID 1700 is PostgreSQL NUMERIC/DECIMAL. Return exact decimal strings so financial values
// never pass through JavaScript IEEE-754 floating-point Numbers.
const PG_NUMERIC_OID = 1700;
let numericParserRegistered = false;

function registerPgNumericStringParser(): void {
  if (numericParserRegistered) return;
  types.setTypeParser(PG_NUMERIC_OID, (value: string) => value);
  numericParserRegistered = true;
}

function fetchWithBoundedTimeout(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (init?.signal) {
    return fetch(input, init);
  }
  return fetch(input, {
    ...init,
    signal: AbortSignal.timeout(15000),
  });
}

/**
 * Server-side Supabase client initialized with the public anon key against
 * read-only RLS policies on synthetic business & reporting tables.
 */
export function createReadOnlyAnonClient(): SupabaseClient {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getPublicSupabaseEnv();
  return createClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: fetchWithBoundedTimeout,
    },
    realtime: getSupabaseRealtimeOptions(),
  });
}

/**
 * Strictly server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Never import or invoke from browser/client modules.
 */
export function createServiceRoleAdminClient(): SupabaseClient {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = getServerSupabaseAdminEnv();
  return createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: getSupabaseRealtimeOptions(),
  });
}

/**
 * Direct PostgreSQL Pool for transactional migrations, deterministic seeding,
 * and SQL-level financial reconciliation checks.
 */
export function createPgPool(connectionString?: string): Pool {
  registerPgNumericStringParser();
  const conn = connectionString ?? getDatabaseUrl();
  const requiresSsl =
    conn.includes("supabase.co") ||
    conn.includes("pooler.supabase.com") ||
    conn.includes("sslmode=require");

  return new Pool({
    connectionString: conn,
    max: 5,
    ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
  });
}
