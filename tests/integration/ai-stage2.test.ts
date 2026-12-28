import { describe, expect, it } from "vitest";
import { hasDatabaseUrl, hasPublicSupabaseEnv, hasSupabaseRestKeys } from "../../src/lib/config/env";
import {
  createPgPool,
  createServiceRoleAdminClient,
} from "../../src/lib/db/client";
import { ToolExecutionDispatcher } from "../../src/lib/ai/dispatcher";
import {
  enforceAtomicAiRateLimits,
  hashIpAddress,
  hashSessionIdentifier,
} from "../../src/lib/ai/rate-limit";
import {
  issueSignedSessionToken,
  resolveOrCreateServerSession,
} from "../../src/lib/ai/session";
import { AUTHORIZED_TOOL_NAMES } from "../../src/lib/ai/tool-schemas";
import { getProfitAndLossReport } from "../../src/lib/finance/pnl";

const dbEnabled = hasDatabaseUrl();
const supabaseRestEnabled = hasSupabaseRestKeys();
const publicEnabled = hasPublicSupabaseEnv();

describe.runIf(dbEnabled)("Milestone 4 Stage 2 — Atomic Rate Limiter PostgreSQL Security & Concurrency", () => {
  it("pins empty search_path, restricts execution strictly to service_role/postgres, rejects without partial burn, and prevents concurrent races", async () => {
    const pool = createPgPool();
    const client = await pool.connect();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const sessHash = `stage2_sess_${suffix}`;
    const ipHash = `stage2_ip_${suffix}`;
    const sessConcurrentHash = `stage2_conc_sess_${suffix}`;
    const ipConcurrentHash = `stage2_conc_ip_${suffix}`;
    const hourStart = "2026-11-30T23:00:00.000Z";
    const dayStart = "2026-11-30T23:00:00.000Z"; // Matches UTC+1 WAT midnight boundary to prove zero PK collision
    const nowIso = "2026-11-30T23:15:00.000Z";

    try {
      // 1. Verify function metadata, empty search_path, and strict role grants
      const privRes = await client.query<{
        prosecdef: boolean;
        proconfig: string[] | null;
        pub_exec: boolean;
        anon_exec: boolean;
        auth_exec: boolean;
        sr_exec: boolean;
        pg_exec: boolean;
      }>(
        `SELECT p.prosecdef,
                p.proconfig,
                has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
                has_function_privilege('postgres', p.oid, 'EXECUTE') AS pg_exec
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname = 'check_and_increment_all_rate_limits'`
      );

      expect(privRes.rows).toHaveLength(1);
      expect(privRes.rows[0]).toEqual({
        prosecdef: true,
        proconfig: ['search_path=""'],
        pub_exec: false,
        anon_exec: false,
        auth_exec: false,
        sr_exec: true,
        pg_exec: true,
      });

      // Verify anon cannot call the RPC directly
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE anon");
      await expect(
        client.query(
          "SELECT * FROM public.check_and_increment_all_rate_limits($1, $2, $3::timestamptz, $4::timestamptz, 15, 40, 60, 200, $5::timestamptz)",
          [sessHash, ipHash, hourStart, dayStart, nowIso]
        )
      ).rejects.toThrow(/permission denied/i);
      await client.query("ROLLBACK");

      // 2. Test committed atomic increment + zero partial burn when IP hourly rejects
      const first = await client.query<{
        allowed: boolean;
        blocked_scope: string | null;
        session_hourly_count: number;
        session_daily_count: number;
        ip_hourly_count: number;
        ip_daily_count: number;
      }>(
        "SELECT * FROM public.check_and_increment_all_rate_limits($1, $2, $3::timestamptz, $4::timestamptz, 10, 20, 1, 5, $5::timestamptz)",
        [sessHash, ipHash, hourStart, dayStart, nowIso]
      );
      expect(first.rows[0]).toMatchObject({
        allowed: true,
        blocked_scope: null,
        session_hourly_count: 1,
        session_daily_count: 1,
        ip_hourly_count: 1,
        ip_daily_count: 1,
      });

      // Second call hits ip_hourly_max = 1 -> MUST reject and MUST NOT increment session_hourly, session_daily, or ip_daily
      const second = await client.query<{
        allowed: boolean;
        blocked_scope: string | null;
        retry_after_seconds: number;
        session_hourly_count: number;
        session_daily_count: number;
        ip_hourly_count: number;
        ip_daily_count: number;
      }>(
        "SELECT * FROM public.check_and_increment_all_rate_limits($1, $2, $3::timestamptz, $4::timestamptz, 10, 20, 1, 5, $5::timestamptz)",
        [sessHash, ipHash, hourStart, dayStart, nowIso]
      );
      expect(second.rows[0]).toMatchObject({
        allowed: false,
        blocked_scope: "ip_hourly",
        session_hourly_count: 1,
        session_daily_count: 1,
        ip_hourly_count: 1,
        ip_daily_count: 1,
      });
      expect(second.rows[0]!.retry_after_seconds).toBe(2700);

      // Double-check persisted table counts directly
      const persisted = await client.query<{ identifier_hash: string; request_count: number }>(
        `SELECT identifier_hash, request_count
           FROM public.rate_limit_windows
          WHERE identifier_hash IN ($1, $2, $3, $4)
          ORDER BY identifier_hash ASC`,
        [`hr:${sessHash}`, `day:${sessHash}`, `hr:${ipHash}`, `day:${ipHash}`]
      );
      expect(persisted.rows).toHaveLength(4);
      for (const r of persisted.rows) {
        expect(r.request_count).toBe(1);
      }

      // 3. Test 6 concurrent transactions against session_hourly_max = 3 -> exactly 3 allowed, 3 rejected
      const concurrentResults = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const c = await pool.connect();
          try {
            const res = await c.query<{ allowed: boolean; blocked_scope: string | null }>(
              "SELECT allowed, blocked_scope FROM public.check_and_increment_all_rate_limits($1, $2, $3::timestamptz, $4::timestamptz, 3, 20, 20, 50, $5::timestamptz)",
              [sessConcurrentHash, ipConcurrentHash, hourStart, dayStart, nowIso]
            );
            return res.rows[0]!;
          } finally {
            c.release();
          }
        })
      );

      expect(concurrentResults.filter((r) => r.allowed)).toHaveLength(3);
      expect(
        concurrentResults.filter((r) => !r.allowed && r.blocked_scope === "session_hourly")
      ).toHaveLength(3);
    } finally {
      // Clean up synthetic test rate-limit rows completely
      await client.query(
        `DELETE FROM public.rate_limit_windows
          WHERE identifier_hash IN ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          `hr:${sessHash}`,
          `day:${sessHash}`,
          `hr:${ipHash}`,
          `day:${ipHash}`,
          `hr:${sessConcurrentHash}`,
          `day:${sessConcurrentHash}`,
          `hr:${ipConcurrentHash}`,
          `day:${ipConcurrentHash}`,
        ]
      );
      client.release();
      await pool.end();
    }
  });
});

describe.runIf(supabaseRestEnabled && dbEnabled)("Milestone 4 Stage 2 — Live Service Role Session, Rate Limit Wrapper & Tool Parity", () => {
  it("provisions ai_sessions via service_role, keeps session across threads, enforces turn limits, and reconciles live P&L tool output", async () => {
    const admin = createServiceRoleAdminClient();
    const secret = "stage2-integration-secret-0123456789abcdef";
    const ipSalt = "stage2-integration-salt-0123456789abcdef";

    let createdSessionId: string | null = null;
    const uniqueIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;

    try {
      const first = await resolveOrCreateServerSession({
        signingSecret: secret,
        adminClient: admin,
      });
      createdSessionId = first.sessionId;
      expect(first.isNewSession).toBe(true);
      expect(first.turnCount).toBe(0);
      expect(first.setCookieValue).toBeTruthy();

      // Reusing cookie keeps exact same ai_session (no quota escape)
      const second = await resolveOrCreateServerSession({
        rawCookieValue: first.setCookieValue,
        signingSecret: secret,
        adminClient: admin,
      });
      expect(second.isNewSession).toBe(false);
      expect(second.sessionId).toBe(first.sessionId);

      // Tampering cookie payload provisions a separate session rather than reusing victim ID
      const forged = issueSignedSessionToken({
        signingSecret: `${secret}-different`,
        sessionId: first.sessionId,
      });
      const rejected = await resolveOrCreateServerSession({
        rawCookieValue: forged.cookieValue,
        signingSecret: secret,
        adminClient: admin,
      });
      expect(rejected.isNewSession).toBe(true);
      expect(rejected.sessionId).not.toBe(first.sessionId);

      await admin.from("ai_sessions").delete().eq("id", rejected.sessionId);

      // Turn limit check rejects cleanly BEFORE touching rate_limit_windows
      const turnBlocked = await enforceAtomicAiRateLimits({
        sessionId: first.sessionId,
        turnCount: 20,
        clientIp: uniqueIp,
        ipHashSalt: ipSalt,
        adminClient: admin,
      });
      expect(turnBlocked.allowed).toBe(false);
      expect(turnBlocked.blockedScope).toBe("session_turn_limit");

      // Normal turn allowed via Supabase RPC using service_role
      const okRate = await enforceAtomicAiRateLimits({
        sessionId: first.sessionId,
        turnCount: 0,
        clientIp: uniqueIp,
        ipHashSalt: ipSalt,
        adminClient: admin,
      });
      expect(okRate.allowed).toBe(true);
      expect(okRate.counts.sessionHourly).toBe(1);
      expect(okRate.counts.ipDaily).toBe(1);
    } finally {
      if (createdSessionId) {
        await admin.from("ai_sessions").delete().eq("id", createdSessionId);
      }
      const sessHash = createdSessionId ? hashSessionIdentifier(createdSessionId) : null;
      const ipHash = hashIpAddress(uniqueIp, ipSalt);
      const pool = createPgPool();
      try {
        await pool.query(
          `DELETE FROM public.rate_limit_windows
            WHERE identifier_hash = ANY($1::text[])`,
          [
            [
              ...(sessHash ? [`hr:${sessHash}`, `day:${sessHash}`] : []),
              `hr:${ipHash}`,
              `day:${ipHash}`,
            ],
          ]
        );
      } finally {
        await pool.end();
      }
    }
  });

  it.runIf(publicEnabled)("executes all 10 live read-only BI tools cleanly through ToolExecutionDispatcher and matches Milestone 2 P&L", async () => {
    const dispatcher = new ToolExecutionDispatcher();

    const r1 = await dispatcher.executeRound([
      { name: "get_dataset_context", args: {} },
      { name: "get_business_overview", args: { preset: "latest_month" } },
      { name: "get_profit_and_loss", args: { preset: "latest_month", include_period_columns: true } },
      {
        name: "compare_reporting_periods",
        args: {
          mode: "arbitrary_windows",
          primary_start_date: "2026-11-01",
          primary_end_date: "2026-11-30",
          baseline_start_date: "2026-10-01",
          baseline_end_date: "2026-10-31",
        },
      },
    ]);
    expect(r1.every((o) => o.succeeded)).toBe(true);

    const r2 = await dispatcher.executeRound([
      { name: "get_sales_analytics", args: { preset: "latest_month", state_limit: 5 } },
      { name: "get_product_profitability", args: { preset: "latest_month", grain: "product", limit: 5 } },
      { name: "get_inventory_health", args: { preset: "latest_month", limit: 5 } },
      { name: "get_marketing_performance", args: { preset: "latest_month" } },
    ]);
    expect(r2.every((o) => o.succeeded)).toBe(true);

    const r3 = await dispatcher.executeRound([
      {
        name: "get_campaign_contribution",
        args: { preset: "latest_month", performance_filter: "underperforming", limit: 5 },
      },
      { name: "get_risk_signals", args: { preset: "latest_month" } },
    ]);
    expect(r3.every((o) => o.succeeded)).toBe(false); // Budget cap of 8 hit cleanly on 9th/10th calls!
    expect(r3.every((o) => o.errorCode === "TOOL_BUDGET_EXCEEDED")).toBe(true);

    // Execute remaining 2 tools on a fresh turn dispatcher & compare P&L to exact kobo
    const d2 = new ToolExecutionDispatcher();
    const tailRes = await d2.executeRound([
      {
        name: "get_campaign_contribution",
        args: { preset: "latest_month", performance_filter: "underperforming", limit: 5 },
      },
      { name: "get_risk_signals", args: { preset: "latest_month" } },
    ]);
    expect(tailRes.every((o) => o.succeeded)).toBe(true);

    const directPnl = await getProfitAndLossReport({
      preset: "latest_month",
      granularity: "monthly",
      compareMode: "pop",
    });
    const pnlToolPayload = r1[2]?.resultPayload as {
      summary: {
        netMerchandiseSales: string;
        operatingProfitEbit: string;
        netProfitAfterTax: string;
      };
    };
    expect(pnlToolPayload.summary.netMerchandiseSales).toBe(
      directPnl.summary.netMerchandiseSales
    );
    expect(pnlToolPayload.summary.operatingProfitEbit).toBe(
      directPnl.summary.operatingProfitEbit
    );
    expect(pnlToolPayload.summary.netProfitAfterTax).toBe(directPnl.summary.netProfitAfterTax);
    expect(AUTHORIZED_TOOL_NAMES).toHaveLength(10);
  });
});
