import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getHistory } from "../../src/app/api/ai/history/route";
import {
  hasAiGeminiEnv,
  hasDatabaseUrl,
  hasPublicSupabaseEnv,
  hasSessionSigningSecret,
  hasSupabaseRestKeys,
} from "../../src/lib/config/env";
import { createPgPool, createServiceRoleAdminClient } from "../../src/lib/db/client";
import {
  loadPersistedWorkspaceThreads,
  loadTrustedGeminiHistory,
  persistCompletedAiTurn,
} from "../../src/lib/ai/conversation-store";
import { orchestrateAnalystTurn } from "../../src/lib/ai/orchestrator";
import {
  enforceAtomicAiRateLimits,
  hashIpAddress,
  hashSessionIdentifier,
} from "../../src/lib/ai/rate-limit";
import {
  MONARCH_AI_SESSION_COOKIE,
  resolveOrCreateServerSession,
} from "../../src/lib/ai/session";
import { fetchDatasetContext } from "../../src/lib/db/queries/reporting";
import { getProfitAndLossReport } from "../../src/lib/finance/pnl";

const dbEnabled = hasDatabaseUrl();
const restEnabled = hasSupabaseRestKeys() && hasPublicSupabaseEnv();

describe.runIf(dbEnabled && restEnabled)(
  "Milestone 4 Stage 3 — Atomic Persistence, Cross-Session Thread Isolation & Quota Enforcement",
  () => {
    it("enforces security grants on persist_ai_conversation_turn, persists turns + tool calls atomically, deduplicates retries, and isolates threads across sessions", async () => {
      const pool = createPgPool();
      const admin = createServiceRoleAdminClient();
      const pgClient = await pool.connect();

      const secret = "stage3-integration-secret-0123456789abcdef";
      const ipSalt = "stage3-integration-salt-0123456789abcdef";
      const testIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;

      let sessionAId: string | null = null;
      let sessionBId: string | null = null;

      try {
        // 1. Verify PostgreSQL security posture on migration 0016 RPC
        const procCheck = await pgClient.query<{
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
              AND p.proname = 'persist_ai_conversation_turn'`
        );

        expect(procCheck.rows).toHaveLength(1);
        expect(procCheck.rows[0]).toEqual({
          prosecdef: true,
          proconfig: ['search_path=""'],
          pub_exec: false,
          anon_exec: false,
          auth_exec: false,
          sr_exec: true,
          pg_exec: true,
        });

        // 2. Provision Session A and Session B anonymously via service_role
        const sessionA = await resolveOrCreateServerSession({
          signingSecret: secret,
          adminClient: admin,
        });
        sessionAId = sessionA.sessionId;

        const sessionB = await resolveOrCreateServerSession({
          signingSecret: secret,
          adminClient: admin,
        });
        sessionBId = sessionB.sessionId;

        const context = await fetchDatasetContext();
        const directPnl = await getProfitAndLossReport({
          preset: "latest_month",
          granularity: "monthly",
          compareMode: "pop",
          context,
        });

        // Mock Gemini requesting real P&L tool against live PostgreSQL
        let step = 0;
        const mockedInvoke = async () => {
          step += 1;
          if (step === 1) {
            return {
              functionCalls: [
                { id: "call-1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
              ],
            };
          }
          return {
            text: JSON.stringify({
              responseTier: "concise",
              directAnswer: `In November 2026, Net Merchandise Sales reached ₦${directPnl.summary.netMerchandiseSales} and illustrative NPAT reached ₦${directPnl.summary.netProfitAfterTax}.`,
              executiveSummary: null,
              periodComparisonSummary: null,
              interpretation: "Backed directly by deterministic PostgreSQL P&L calculations.",
              possibleExplanations: [],
              recommendations: [
                {
                  label: "Open Operating P&L",
                  href: "/reports",
                  reason: "Inspect full statement breakdown.",
                },
              ],
              uncertaintiesAndLimitations: [
                "Tax figures are illustrative estimated management provisions only.",
              ],
              primaryVisualTopic: "profitability",
            }),
          };
        };

        const orch = await orchestrateAnalystTurn({
          request: {
            message: "How much profit did we make last month?",
            contextType: "analyst_chat",
            threadId: "thread-1",
            period: { preset: "latest_month", compareMode: "pop" },
          },
          threadId: "thread-1",
          datasetContext: context,
          trustedHistory: [],
          modelConfig: {
            primaryModel: "mock-gemini",
            invoke: mockedInvoke,
          },
        });

        expect(orch.response.status).toBe("completed");
        expect(orch.response.verifiedEvidence?.metrics[0]?.value).toBe(
          directPnl.summary.netMerchandiseSales
        );

        // 3. Persist Turn 1 atomically in Session A, thread-1 with idempotencyKey
        const p1 = await persistCompletedAiTurn({
          sessionId: sessionAId,
          threadId: "thread-1",
          contextType: "analyst_chat",
          userMessage: "How much profit did we make last month?",
          periodWindow: orch.periodWindow,
          periodInput: {
            preset: "latest_month",
            granularity: "monthly",
            compareMode: "pop",
          },
          response: orch.response,
          outcomes: orch.outcomes,
          maxTurnsPerSession: 20,
          idempotencyKey: "stage3_idem_key_001",
          adminClient: admin,
        });
        expect(p1.deduplicated).toBe(false);
        expect(p1.turnCount).toBe(1);

        // Replay identical idempotencyKey -> MUST NOT create duplicate messages or bump turnCount
        const p1Replay = await persistCompletedAiTurn({
          sessionId: sessionAId,
          threadId: "thread-1",
          contextType: "analyst_chat",
          userMessage: "How much profit did we make last month?",
          periodWindow: orch.periodWindow,
          periodInput: {
            preset: "latest_month",
            granularity: "monthly",
            compareMode: "pop",
          },
          response: orch.response,
          outcomes: orch.outcomes,
          maxTurnsPerSession: 20,
          idempotencyKey: "stage3_idem_key_001",
          adminClient: admin,
        });
        expect(p1Replay.deduplicated).toBe(true);
        expect(p1Replay.turnCount).toBe(1);
        expect(p1Replay.assistantMessageId).toBe(p1.assistantMessageId);

        // Persist Turn 2 under thread-2 in SAME Session A -> turnCount increments to 2
        const p2 = await persistCompletedAiTurn({
          sessionId: sessionAId,
          threadId: "thread-2",
          contextType: "analyst_chat",
          userMessage: "Follow up on new thread",
          periodWindow: orch.periodWindow,
          periodInput: {
            preset: "latest_month",
            granularity: "monthly",
            compareMode: "pop",
          },
          response: orch.response,
          outcomes: orch.outcomes,
          maxTurnsPerSession: 20,
          idempotencyKey: "stage3_idem_key_002",
          adminClient: admin,
        });
        expect(p2.deduplicated).toBe(false);
        expect(p2.turnCount).toBe(2);

        // 4. Verify Session B NEVER sees Session A's thread-1 history
        const sessionBHistory = await loadTrustedGeminiHistory({
          sessionId: sessionBId,
          threadId: "thread-1",
          contextType: "analyst_chat",
          adminClient: admin,
        });
        expect(sessionBHistory).toEqual([]);

        // Verify Session A thread-1 ONLY loads thread-1 (not thread-2), in strict user->model order
        const sessionAThread1 = await loadTrustedGeminiHistory({
          sessionId: sessionAId,
          threadId: "thread-1",
          contextType: "analyst_chat",
          adminClient: admin,
        });
        expect(sessionAThread1).toHaveLength(2);
        expect(sessionAThread1[0]?.role).toBe("user");
        expect(sessionAThread1[1]?.role).toBe("model");

        // Verify SSR workspace rehydration restores both threads + DB ai_tool_calls provenance
        const workspaceHydrated = await loadPersistedWorkspaceThreads({
          sessionId: sessionAId,
          serverTurnCount: 2,
          adminClient: admin,
        });
        expect(workspaceHydrated.serverTurnCount).toBe(2);
        expect(workspaceHydrated.threads).toHaveLength(2);
        expect(
          workspaceHydrated.threads
            .find((t) => t.id === "thread-1")
            ?.turns[0]?.liveResponse.toolCalls[0]?.toolName
        ).toBe("get_profit_and_loss");

        // Verify rate limiter enforces cumulative session turnCount across threads
        const quotaAfterSwitch = await enforceAtomicAiRateLimits({
          sessionId: sessionAId,
          turnCount: p2.turnCount,
          clientIp: testIp,
          ipHashSalt: ipSalt,
          safeguards: { maxTurnsPerSession: 2 },
          adminClient: admin,
        });
        expect(quotaAfterSwitch.allowed).toBe(false);
        expect(quotaAfterSwitch.blockedScope).toBe("session_turn_limit");
      } finally {
        if (sessionAId) {
          await admin.from("ai_sessions").delete().eq("id", sessionAId);
        }
        if (sessionBId) {
          await admin.from("ai_sessions").delete().eq("id", sessionBId);
        }
        const hashes = [
          ...(sessionAId
            ? [`hr:${hashSessionIdentifier(sessionAId)}`, `day:${hashSessionIdentifier(sessionAId)}`]
            : []),
          ...(sessionBId
            ? [`hr:${hashSessionIdentifier(sessionBId)}`, `day:${hashSessionIdentifier(sessionBId)}`]
            : []),
          `hr:${hashIpAddress(testIp, ipSalt)}`,
          `day:${hashIpAddress(testIp, ipSalt)}`,
        ];
        await pgClient.query(
          "DELETE FROM public.rate_limit_windows WHERE identifier_hash = ANY($1::text[])",
          [hashes]
        );
        pgClient.release();
        await pool.end();
      }
    });

    it("enforces GET /api/ai/history empty-without-session DB invariant and isolates explain_metric vs analyst_chat threads on live PostgreSQL", async () => {
      const pool = createPgPool();
      const admin = createServiceRoleAdminClient();
      const pgClient = await pool.connect();
      let liveSessionId: string | null = null;

      try {
        const beforeRes = await pgClient.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.ai_sessions"
        );
        const beforeCount = Number(beforeRes.rows[0]?.cnt ?? "0");

        const emptyRes = await getHistory(
          new NextRequest("http://localhost/api/ai/history", { method: "GET" })
        );
        expect(emptyRes.status).toBe(200);
        expect(await emptyRes.json()).toEqual({
          status: "empty",
          sessionActive: false,
          threads: [],
          serverTurnCount: 0,
        });

        const afterRes = await pgClient.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.ai_sessions"
        );
        expect(Number(afterRes.rows[0]?.cnt ?? "0")).toBe(beforeCount);

        if (hasSessionSigningSecret()) {
          const created = await resolveOrCreateServerSession({ adminClient: admin });
          liveSessionId = created.sessionId;
          const context = await fetchDatasetContext();
          const directPnl = await getProfitAndLossReport({
            preset: "latest_month",
            granularity: "monthly",
            compareMode: "pop",
            context,
          });
          const orch = await orchestrateAnalystTurn({
            request: {
              message: "Explain Net Merchandise Sales",
              contextType: "explain_metric",
              explainTarget: { topic: "profitability", metricKey: "net_merchandise_sales" },
              period: { preset: "latest_month", compareMode: "pop" },
            },
            threadId: "explain_net_merchandise_sales",
            datasetContext: context,
            trustedHistory: [],
            modelConfig: {
              primaryModel: "mock-gemini",
              invoke: async (p) => {
                if (p.contents.length === 1) {
                  return {
                    functionCalls: [
                      { id: "c1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
                    ],
                  };
                }
                return {
                  text: JSON.stringify({
                    responseTier: "concise",
                    directAnswer: `Net Merchandise Sales reached ₦${directPnl.summary.netMerchandiseSales}.`,
                    executiveSummary: null,
                    periodComparisonSummary: null,
                    interpretation: "Verified directly via P&L ledger.",
                    possibleExplanations: [],
                    recommendations: [],
                    uncertaintiesAndLimitations: [
                      "Illustrative tax provisions only.",
                    ],
                    primaryVisualTopic: "profitability",
                  }),
                };
              },
            },
          });
          expect(orch.response.status).toBe("completed");

          // Persist an explain_metric turn -> must NOT leak into /api/ai/history analyst threads
          await persistCompletedAiTurn({
            sessionId: liveSessionId,
            threadId: "explain_net_merchandise_sales",
            contextType: "explain_metric",
            userMessage: "Explain Net Merchandise Sales",
            periodWindow: orch.periodWindow,
            periodInput: { preset: "latest_month", granularity: "monthly", compareMode: "pop" },
            response: orch.response,
            outcomes: orch.outcomes,
            maxTurnsPerSession: 20,
            idempotencyKey: "stage4_explain_hist_01",
            explainSignature: "sig_stage4_explain_hist_01",
            adminClient: admin,
          });

          const historyWithExplainOnly = await getHistory(
            new NextRequest("http://localhost/api/ai/history", {
              method: "GET",
              headers: {
                cookie: `${MONARCH_AI_SESSION_COOKIE}=${created.setCookieValue}`,
              },
            })
          );
          expect(historyWithExplainOnly.status).toBe(200);
          expect(await historyWithExplainOnly.json()).toEqual({
            status: "empty",
            sessionActive: true,
            threads: [],
            serverTurnCount: 1,
          });
        }
      } finally {
        if (liveSessionId) {
          await admin.from("ai_sessions").delete().eq("id", liveSessionId);
        }
        pgClient.release();
        await pool.end();
      }
    });

    it.runIf(
      process.env.RUN_LIVE_GEMINI_TEST === "true" && hasAiGeminiEnv()
    )("executes an end-to-end live Google Gemini API tool-calling turn when explicitly enabled", async () => {
      const context = await fetchDatasetContext();
      const res = await orchestrateAnalystTurn({
        request: {
          message: "What was Net Merchandise Sales in November 2026?",
          contextType: "analyst_chat",
          period: { preset: "latest_month", compareMode: "pop" },
        },
        threadId: "live-smoke",
        datasetContext: context,
        trustedHistory: [],
      });

      expect(res.response.status).toBe("completed");
      expect(res.response.toolCalls.length).toBeGreaterThanOrEqual(1);
      expect(res.response.verifiedEvidence).not.toBeNull();
    });
  }
);
