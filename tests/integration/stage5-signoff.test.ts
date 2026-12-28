import zlib from "node:zlib";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postChat } from "../../src/app/api/ai/chat/route";
import { POST as postExplain } from "../../src/app/api/ai/explain/route";
import { GET as getHistory } from "../../src/app/api/ai/history/route";
import { GET as getExport } from "../../src/app/api/reports/export/route";
import * as aiClientMod from "../../src/lib/ai/client";
import { ToolExecutionDispatcher } from "../../src/lib/ai/dispatcher";
import { buildVerifiedEvidenceFromOutcomes } from "../../src/lib/ai/evidence-builder";
import {
  hashIpAddress,
  hashSessionIdentifier,
} from "../../src/lib/ai/rate-limit";
import { applyPostGenerationFidelityGuard } from "../../src/lib/ai/response-guard";
import {
  MONARCH_AI_SESSION_COOKIE,
  verifySignedSessionToken,
} from "../../src/lib/ai/session";
import {
  getIpHashSalt,
  getSessionSigningSecret,
  hasAiGeminiEnv,
  hasDatabaseUrl,
  hasIpHashSalt,
  hasPublicSupabaseEnv,
  hasSessionSigningSecret,
  hasSupabaseRestKeys,
} from "../../src/lib/config/env";
import { getDashboardOverviewData } from "../../src/lib/dashboard/get-dashboard-overview-data";
import { createPgPool } from "../../src/lib/db/client";
import { getFinancialReportsData } from "../../src/lib/reports/get-reports-data";

const dbEnabled = hasDatabaseUrl();
const publicEnabled = hasPublicSupabaseEnv();
const fullAiServerEnvReady =
  dbEnabled &&
  publicEnabled &&
  hasSupabaseRestKeys() &&
  hasAiGeminiEnv() &&
  hasSessionSigningSecret() &&
  hasIpHashSalt();

function extractCookieToken(setCookieHeader: string | null): string {
  expect(setCookieHeader).toBeTruthy();
  const prefix = `${MONARCH_AI_SESSION_COOKIE}=`;
  const part = (setCookieHeader ?? "")
    .split(",")
    .flatMap((chunk) => chunk.split(";"))
    .map((s) => s.trim())
    .find((s) => s.startsWith(prefix));
  expect(part).toBeTruthy();
  return part!.slice(prefix.length);
}

function unzipSheetEntries(zipBuffer: Buffer): Map<string, string> {
  const entries = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= zipBuffer.length) {
    if (zipBuffer.readUInt32LE(offset) !== 0x04034b50) break;
    const method = zipBuffer.readUInt16LE(offset + 8);
    const compressedSize = zipBuffer.readUInt32LE(offset + 18);
    const nameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zipBuffer.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const payload = zipBuffer.subarray(dataStart, dataStart + compressedSize);
    const xml = (method === 8 ? zlib.inflateRawSync(payload) : payload).toString("utf8");
    entries.set(name, xml);
    offset = dataStart + compressedSize;
  }
  return entries;
}

describe("Milestone 4 Stage 5 — Cross-Surface Financial Parity & Live Quota Sign-Off", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.runIf(publicEnabled)(
    "reconciles Dashboard, Reports P&L, CSV/XLSX exports, all BI tools, and verifiedEvidence to exact kobo across latest_month and multi-regime 24M",
    async () => {
      for (const preset of ["latest_month", "all_24_months"] as const) {
        const compare = preset === "latest_month" ? "pop" : "none";

        const [dash, rep, csvRes, xlsxRes] = await Promise.all([
          getDashboardOverviewData({ preset, compare }),
          getFinancialReportsData({ preset, compare }),
          getExport(
            new NextRequest(
              `http://localhost/api/reports/export?format=csv&preset=${preset}&compare=${compare}`
            )
          ),
          getExport(
            new NextRequest(
              `http://localhost/api/reports/export?format=xlsx&preset=${preset}&compare=${compare}`
            )
          ),
        ]);

        expect(dash.status).toBe("ready");
        expect(rep.status).toBe("ready");
        if (dash.status !== "ready" || rep.status !== "ready") return;

        expect(csvRes.status).toBe(200);
        expect(xlsxRes.status).toBe(200);
        const csvText = await csvRes.text();
        const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
        const xlsxEntries = unzipSheetEntries(xlsxBuf);
        const sheet1Xml = xlsxEntries.get("xl/worksheets/sheet1.xml") ?? "";
        const sheet4Xml = xlsxEntries.get("xl/worksheets/sheet4.xml") ?? "";

        const dispatcher = new ToolExecutionDispatcher();
        const round1 = await dispatcher.executeRound([
          {
            name: "get_profit_and_loss",
            args: { preset, compare_mode: compare, include_period_columns: true },
          },
          {
            name: "get_business_overview",
            args: { preset, compare_mode: compare },
          },
          {
            name: "get_sales_analytics",
            args: { preset, compare_mode: compare },
          },
          {
            name: "get_inventory_health",
            args: { preset },
          },
        ]);
        expect(round1.every((o) => o.succeeded)).toBe(true);

        const pnlTool = round1[0]!.resultPayload as {
          summary: typeof rep.report.summary;
        };
        const ovTool = round1[1]!.resultPayload as {
          kpis: typeof dash.overview.kpis;
        };
        const invTool = round1[3]!.resultPayload as {
          valuationTotals: { totalInventoryValuation: string };
        };

        const r = rep.report.summary;
        const dKpi = dash.overview.kpis;
        const t = pnlTool.summary;

        // 1. Exact kobo parity across Dashboard KPI, Reports P&L, and BI Tools
        expect(t.grossMerchandiseSales).toBe(r.grossMerchandiseSales);
        expect(t.netMerchandiseSales).toBe(r.netMerchandiseSales);
        expect(dKpi.netMerchandiseSales.current).toBe(r.netMerchandiseSales);
        expect(ovTool.kpis.netMerchandiseSales.current).toBe(r.netMerchandiseSales);

        expect(t.merchandiseGrossProfit).toBe(r.merchandiseGrossProfit);
        expect(dKpi.merchandiseGrossProfit.current).toBe(r.merchandiseGrossProfit);

        expect(t.deliveryFeeIncome).toBe(r.deliveryFeeIncome);
        expect(t.operatingExpenses.totalOperatingExpenses).toBe(
          r.operatingExpenses.totalOperatingExpenses
        );
        expect(t.operatingProfitEbit).toBe(r.operatingProfitEbit);
        expect(dKpi.operatingProfitEbit.current).toBe(r.operatingProfitEbit);

        expect(t.profitBeforeTax).toBe(r.profitBeforeTax);
        expect(t.illustrativeTaxProvisions).toBe(r.illustrativeTaxProvisions);
        expect(t.netProfitAfterTax).toBe(r.netProfitAfterTax);
        expect(dKpi.netProfitAfterTax.current).toBe(r.netProfitAfterTax);
        expect(invTool.valuationTotals.totalInventoryValuation).toBe(
          dKpi.inventoryAssetValuation.current
        );

        // 2. Exact CSV & XLSX export parity against P&L summary & VAT memo
        expect(csvText).toContain(r.netMerchandiseSales);
        expect(csvText).toContain(r.operatingProfitEbit);
        expect(csvText).toContain(r.netProfitAfterTax);
        expect(csvText).toContain(r.vatReconciliationMemo.illustrativeNetVatPosition);

        expect(sheet1Xml).toContain(`<v>${r.netMerchandiseSales}</v>`);
        expect(sheet1Xml).toContain(`<v>${r.operatingProfitEbit}</v>`);
        expect(sheet1Xml).toContain(`<v>${r.netProfitAfterTax}</v>`);
        expect(sheet4Xml).toContain(
          `<v>${r.vatReconciliationMemo.illustrativeNetVatPosition}</v>`
        );

        if (preset === "all_24_months") {
          const regimes = t.taxBreakdownByRegime.map((s) => s.regimeCode);
          expect(regimes).toEqual(["PRE_2026_CITA_VATA", "NTA_2025"]);
        }

        // 3. Deterministic Evidence & Fidelity Guard parity
        const evidence = buildVerifiedEvidenceFromOutcomes(round1, "profitability");
        expect(evidence?.metrics[0]?.value).toBe(r.netMerchandiseSales);
        expect(evidence?.metrics[3]?.value).toBe(r.netProfitAfterTax);

        const guard = applyPostGenerationFidelityGuard({
          outcomes: round1,
          verifiedEvidence: evidence,
          narrative: {
            responseTier: "concise",
            directAnswer: `Net Merchandise Sales totaled ₦${r.netMerchandiseSales} and Illustrative NPAT reached ₦${r.netProfitAfterTax}.`,
            executiveSummary: null,
            periodComparisonSummary: null,
            interpretation: `Operating Profit (EBIT) was ₦${r.operatingProfitEbit}.`,
            possibleExplanations: [],
            recommendations: [
              { label: "Open Reports", href: "/reports", reason: "Verify ledger." },
            ],
            uncertaintiesAndLimitations: [],
            primaryVisualTopic: "profitability",
          },
        });
        expect(guard.fidelity.passed).toBe(true);
        expect(guard.fidelity.unverifiedClaims).toEqual([]);
      }
    },
    60_000
  );

  it.runIf(fullAiServerEnvReady)(
    "enforces live /api/ai/explain cache-before-synthesis-quota invariant, cross-session isolation, and shared /chat+/explain 429 limits on real PostgreSQL",
    async () => {
      const pool = createPgPool();
      const signingSecret = getSessionSigningSecret();
      const ipSalt = getIpHashSalt();
      const testIpA = `198.51.100.${Math.floor(Math.random() * 180) + 20}`;
      const testIpB = `203.0.113.${Math.floor(Math.random() * 180) + 20}`;

      vi.stubEnv("AI_RATE_LIMIT_SESSION_HOURLY", "3");
      vi.stubEnv("AI_RATE_LIMIT_SESSION_DAILY", "20");
      vi.stubEnv("AI_RATE_LIMIT_IP_HOURLY", "30");
      vi.stubEnv("AI_RATE_LIMIT_IP_DAILY", "50");

      let modelInvocations = 0;
      vi.spyOn(aiClientMod, "createServerGeminiInvoker").mockImplementation(() => ({
        primaryModel: "mock-primary-stage5",
        fallbackModel: "mock-fallback-stage5",
        invoke: async (params) => {
          modelInvocations += 1;
          const hasFnResponse = params.contents.some((c) =>
            c.parts?.some((p) => "functionResponse" in p && Boolean(p.functionResponse))
          );
          if (!hasFnResponse) {
            return {
              functionCalls: [
                {
                  id: `s5-${modelInvocations}`,
                  name: "get_profit_and_loss",
                  args: { preset: "latest_month" },
                },
              ],
            };
          }
          return {
            text: JSON.stringify({
              responseTier: "concise",
              directAnswer:
                "November 2026 Net Merchandise Sales reached ₦21,870,380.42 with EBIT of ₦811,204.08 and Illustrative NPAT of ₦494,853.54.",
              executiveSummary: null,
              periodComparisonSummary: null,
              interpretation: "Grounded in live PostgreSQL P&L summary.",
              possibleExplanations: [],
              recommendations: [
                {
                  label: "Open Operating P&L",
                  href: "/reports",
                  reason: "Inspect tax slices.",
                },
              ],
              uncertaintiesAndLimitations: [
                "Tax provisions are illustrative management estimates.",
              ],
              primaryVisualTopic: "profitability",
            }),
          };
        },
      }));

      const createdSessionIds: string[] = [];

      try {
        // 1. First uncached /api/ai/explain creates Session A and burns synthesis quota count 1/3
        const exp1Res = await postExplain(
          new NextRequest("http://localhost/api/ai/explain", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
            },
            body: JSON.stringify({
              message: "Explain Net Merchandise Sales",
              contextType: "explain_metric",
              explainTarget: { topic: "profitability", metricKey: "net_merchandise_sales" },
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(exp1Res.status).toBe(200);
        const exp1Json = await exp1Res.json();
        expect(exp1Json.status).toBe("completed");
        expect(exp1Json.cached).toBe(false);
        expect(exp1Json.sessionTurnCount).toBe(1);

        const cookieA = extractCookieToken(exp1Res.headers.get("set-cookie"));
        const sessionAId = verifySignedSessionToken(cookieA, signingSecret)?.sessionId;
        expect(sessionAId).toBeTruthy();
        createdSessionIds.push(sessionAId!);
        const sessAHash = hashSessionIdentifier(sessionAId!);

        // Confirm synthesis hourly bucket = 1 in live rate_limit_windows
        const rlAfterExp1 = await pool.query<{ request_count: number }>(
          "SELECT request_count FROM public.rate_limit_windows WHERE scope_type = 'session' AND identifier_hash = $1",
          [`hr:${sessAHash}`]
        );
        expect(rlAfterExp1.rows[0]?.request_count).toBe(1);

        // 2. Reload check: repeat identical /api/ai/explain returns CACHED (200) without invoking Gemini or burning hr: quota!
        const invocationsBeforeCacheHit = modelInvocations;
        const expCachedRes = await postExplain(
          new NextRequest("http://localhost/api/ai/explain", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
              cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}`,
            },
            body: JSON.stringify({
              message: "Explain Net Merchandise Sales",
              contextType: "explain_metric",
              explainTarget: { topic: "profitability", metricKey: "net_merchandise_sales" },
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(expCachedRes.status).toBe(200);
        const expCachedJson = await expCachedRes.json();
        expect(expCachedJson.cached).toBe(true);
        expect(expCachedJson.sessionTurnCount).toBe(1);
        expect(modelInvocations).toBe(invocationsBeforeCacheHit);

        const rlAfterCacheHit = await pool.query<{ identifier_hash: string; request_count: number }>(
          "SELECT identifier_hash, request_count FROM public.rate_limit_windows WHERE scope_type = 'session' AND identifier_hash IN ($1, $2)",
          [`hr:${sessAHash}`, `explain_cache_hr:${sessAHash}`]
        );
        const hrCount = rlAfterCacheHit.rows.find((r) => r.identifier_hash === `hr:${sessAHash}`)?.request_count;
        const cacheGuardCount = rlAfterCacheHit.rows.find(
          (r) => r.identifier_hash === `explain_cache_hr:${sessAHash}`
        )?.request_count;
        expect(hrCount).toBe(1); // Unchanged!
        expect(cacheGuardCount).toBe(1); // Cache-read DB guard incremented!

        // 3. Session B MUST NOT receive Session A's cached explanation
        const sessBRes = await postExplain(
          new NextRequest("http://localhost/api/ai/explain", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpB,
            },
            body: JSON.stringify({
              message: "Explain Net Merchandise Sales",
              contextType: "explain_metric",
              explainTarget: { topic: "profitability", metricKey: "net_merchandise_sales" },
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(sessBRes.status).toBe(200);
        const sessBJson = await sessBRes.json();
        expect(sessBJson.cached).toBe(false);
        const cookieB = extractCookieToken(sessBRes.headers.get("set-cookie"));
        const sessionBId = verifySignedSessionToken(cookieB, signingSecret)?.sessionId;
        if (sessionBId) createdSessionIds.push(sessionBId);

        // 4. Exhaust remaining hourly synthesis quota (2/3 and 3/3) across thread-1 and thread-2
        const chat1 = await postChat(
          new NextRequest("http://localhost/api/ai/chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
              cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}`,
            },
            body: JSON.stringify({
              message: "Thread 1 revenue check",
              contextType: "analyst_chat",
              threadId: "thread-1",
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(chat1.status).toBe(200);

        const chat2 = await postChat(
          new NextRequest("http://localhost/api/ai/chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
              cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}`,
            },
            body: JSON.stringify({
              message: "Thread 2 profit check",
              contextType: "analyst_chat",
              threadId: "thread-2",
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(chat2.status).toBe(200);

        // 5. 4th uncached request MUST reject with HTTP 429 + Retry-After and zero DB message leakage
        const blockedRes = await postChat(
          new NextRequest("http://localhost/api/ai/chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
              cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}`,
            },
            body: JSON.stringify({
              message: "Exceed quota on thread 2",
              contextType: "analyst_chat",
              threadId: "thread-2",
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(blockedRes.status).toBe(429);
        expect(Number(blockedRes.headers.get("retry-after"))).toBeGreaterThan(0);
        const blockedJson = await blockedRes.json();
        expect(blockedJson.status).toBe("rate_limited");
        expect(blockedJson.sessionTurnCount).toBe(3);

        // 6. Previously cached Explain STILL works cleanly while synthesis quota is exhausted (Decision 1)
        const cachedWhileBlocked = await postExplain(
          new NextRequest("http://localhost/api/ai/explain", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-vercel-forwarded-for": testIpA,
              cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}`,
            },
            body: JSON.stringify({
              message: "Explain Net Merchandise Sales",
              contextType: "explain_metric",
              explainTarget: { topic: "profitability", metricKey: "net_merchandise_sales" },
              period: { preset: "latest_month", compareMode: "pop" },
            }),
          })
        );
        expect(cachedWhileBlocked.status).toBe(200);
        expect((await cachedWhileBlocked.json()).cached).toBe(true);

        // 7. GET /api/ai/history returns ONLY the 2 completed analyst_chat threads (never explain_metric or rejected 429 turns)
        const histRes = await getHistory(
          new NextRequest("http://localhost/api/ai/history", {
            method: "GET",
            headers: { cookie: `${MONARCH_AI_SESSION_COOKIE}=${cookieA}` },
          })
        );
        expect(histRes.status).toBe(200);
        const histJson = await histRes.json();
        expect(histJson.status).toBe("ready");
        expect(histJson.sessionActive).toBe(true);
        expect(histJson.serverTurnCount).toBe(3);
        expect(histJson.threads.map((t: { id: string }) => t.id).sort()).toEqual([
          "thread-1",
          "thread-2",
        ]);
      } finally {
        if (createdSessionIds.length > 0) {
          await pool.query("DELETE FROM public.ai_sessions WHERE id = ANY($1::uuid[])", [
            createdSessionIds,
          ]);
        }
        const hashesToDelete = [
          ...createdSessionIds.flatMap((sid) => {
            const h = hashSessionIdentifier(sid);
            return [`hr:${h}`, `day:${h}`, `explain_cache_hr:${h}`];
          }),
          `hr:${hashIpAddress(testIpA, ipSalt)}`,
          `day:${hashIpAddress(testIpA, ipSalt)}`,
          `explain_cache_ip_hr:${hashIpAddress(testIpA, ipSalt)}`,
          `hr:${hashIpAddress(testIpB, ipSalt)}`,
          `day:${hashIpAddress(testIpB, ipSalt)}`,
          `explain_cache_ip_hr:${hashIpAddress(testIpB, ipSalt)}`,
        ];
        await pool.query(
          "DELETE FROM public.rate_limit_windows WHERE identifier_hash = ANY($1::text[])",
          [hashesToDelete]
        );
        await pool.end();
      }
    },
    60_000
  );
});
