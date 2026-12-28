import { describe, expect, it } from "vitest";
import { hasDatabaseUrl, hasSupabaseRestKeys } from "../../src/lib/config/env";
import {
  createPgPool,
  createReadOnlyAnonClient,
  createServiceRoleAdminClient,
} from "../../src/lib/db/client";
import { seedDatabase } from "../../supabase/seed/run-seed";
import { verifyDatabase } from "../../supabase/seed/verify-db";

const dbEnabled = hasDatabaseUrl();
const supabaseRestEnabled = hasSupabaseRestKeys();

describe.runIf(dbEnabled)("MONARCH Live PostgreSQL & RLS Integration Verification", () => {
  it("passes SQL reconciliation assertions, idempotent re-seed, and TypeScript parity", async () => {
    const secondRun = await seedDatabase({ force: false });
    expect(["seeded", "skipped_already_seeded"]).toContain(secondRun.status);

    const verification = await verifyDatabase();
    expect(verification.sqlVsTsMatches).toBe(true);
    expect(verification.rlsMissingTables).toEqual([]);
    expect(verification.rlsTablesEnabled).toBe(23);
    for (const row of verification.sqlAssertions) {
      expect(row.passed, `${row.check_name}: ${row.details}`).toBe(true);
    }
  });

  it("blocks anon role from accessing private AI tables or mutating business tables", async () => {
    const pool = createPgPool();
    const client = await pool.connect();
    try {
      const hasAnon = await client.query<{ exists: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AS exists"
      );
      if (!hasAnon.rows[0]?.exists) {
        return;
      }

      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE anon");

      const publicRead = await client.query("SELECT COUNT(*)::int AS cnt FROM public.orders");
      expect(publicRead.rows[0]?.cnt).toBe(5000);

      const anonRpc = await client.query<{ cnt: string }>(
        "SELECT public.get_sales_orders_count('2026-11-01', '2026-11-30')::text AS cnt"
      );
      expect(anonRpc.rows[0]?.cnt).toBe("269");

      const expectAnonDenied = async (sql: string) => {
        await client.query("SAVEPOINT anon_perm_check");
        await expect(client.query(sql)).rejects.toThrow(/permission denied/i);
        await client.query("ROLLBACK TO SAVEPOINT anon_perm_check");
        await client.query("RELEASE SAVEPOINT anon_perm_check");
      };

      await expectAnonDenied("SELECT * FROM public.ai_sessions");
      await expectAnonDenied("SELECT * FROM public.rate_limit_windows");
      await expectAnonDenied("DELETE FROM public.orders WHERE order_number = 'ORD-2024-00001'");
      await expectAnonDenied(
        "SELECT * FROM public.check_and_increment_rate_limit('ip', 'hash', now(), 15)"
      );
      await expectAnonDenied("SELECT * FROM public.reconcile_monarch_ledger()");

      await client.query("ROLLBACK");

      const procRes = await client.query<{
        proname: string;
        prosecdef: boolean;
        proconfig: string[] | null;
        proacl: string | null;
      }>(
        `SELECT p.proname, p.prosecdef, p.proconfig, p.proacl::text
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND (p.proname LIKE 'fn_%'
                 OR p.proname LIKE 'get_%'
                 OR p.proname = 'check_and_increment_rate_limit'
                 OR p.proname = 'reconcile_monarch_ledger')`
      );

      expect(procRes.rows.length).toBeGreaterThanOrEqual(16);
      for (const fn of procRes.rows) {
        expect(fn.proconfig, `${fn.proname} must pin empty search_path`).toContain(
          'search_path=""'
        );
        expect(
          fn.proacl ?? "",
          `${fn.proname} must not retain PUBLIC (=X/) execute grant`
        ).not.toMatch(/(?:^|[,{])=X\//);
      }

      const rateLimitFn = procRes.rows.find(
        (fn) => fn.proname === "check_and_increment_rate_limit"
      );
      expect(rateLimitFn).toBeDefined();
      expect(rateLimitFn?.prosecdef).toBe(true);
      expect(rateLimitFn?.proacl).toBe("{postgres=X/postgres,service_role=X/postgres}");

      const privRes = await client.query<{
        pub_exec: boolean;
        anon_exec: boolean;
        auth_exec: boolean;
        sr_exec: boolean;
        pg_exec: boolean;
      }>(
        `SELECT has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
                has_function_privilege('postgres', p.oid, 'EXECUTE') AS pg_exec
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'check_and_increment_rate_limit'`
      );
      expect(privRes.rows[0]).toEqual({
        pub_exec: false,
        anon_exec: false,
        auth_exec: false,
        sr_exec: true,
        pg_exec: true,
      });

      await client.query("BEGIN");
      let srCallRow: { allowed: boolean; current_count: number } | undefined;
      try {
        await client.query("SET LOCAL ROLE service_role");
        const srCall = await client.query<{ allowed: boolean; current_count: number }>(
          "SELECT * FROM public.check_and_increment_rate_limit('ip', 'test-empty-search-path', now(), 15)"
        );
        srCallRow = srCall.rows[0];
      } finally {
        await client.query("ROLLBACK");
      }
      expect(srCallRow).toEqual({ allowed: true, current_count: 1 });
    } finally {
      client.release();
      await pool.end();
    }
  });
});

describe.runIf(supabaseRestEnabled)("MONARCH Supabase JS Client RLS Boundary", () => {
  it("allows anon client SELECT on reporting tables and denies private AI tables", async () => {
    const anon = createReadOnlyAnonClient();
    const admin = createServiceRoleAdminClient();

    const metaRes = await anon.from("dataset_metadata").select("*").single();
    expect(metaRes.error).toBeNull();
    expect(metaRes.data?.seed_version).toBe("monarch-v1-24m");

    const privateAnonRes = await anon.from("ai_sessions").select("*").limit(1);
    expect(privateAnonRes.error).not.toBeNull();

    const privateAdminRes = await admin.from("ai_sessions").select("id").limit(1);
    expect(privateAdminRes.error).toBeNull();
  });
});
