import { describe, expect, it, vi } from "vitest";
import type { DatasetContextInfo } from "../../../src/lib/db/queries/reporting";
import {
  extractNonThoughtTextFromParts,
  type GeminiModelInvokeParams,
  type GeminiRawResponse,
} from "../../../src/lib/ai/client";
import {
  orchestrateAnalystTurn,
  parseAndValidateNarrativeWithDiagnostics,
} from "../../../src/lib/ai/orchestrator";
import { TAX_ESTIMATE_DISCLOSURE } from "../../../src/lib/ai/evidence-builder";
import type { AnalystStreamEvent } from "../../../src/lib/ai/stream-events";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

const CTX: DatasetContextInfo = {
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
  seedVersion: "monarch-v1-24m",
  taxProfiles: [...TAX_PROFILES],
};

function makeNarrativeJson(overrides?: Record<string, unknown>): string {
  return JSON.stringify({
    responseTier: "concise",
    directAnswer: "Net Merchandise Sales stood at ₦21,870,380.42 in November 2026.",
    executiveSummary: null,
    periodComparisonSummary: null,
    interpretation: "Verified directly from deterministic BI tool output.",
    possibleExplanations: [],
    recommendations: [
      {
        label: "Open Operating P&L",
        href: "/reports",
        reason: "Inspect full income statement lines.",
      },
    ],
    uncertaintiesAndLimitations: [TAX_ESTIMATE_DISCLOSURE],
    primaryVisualTopic: "profitability",
    ...overrides,
  });
}

const SAMPLE_PNL_RESULT = {
  period: {
    preset: "latest_month",
    granularity: "monthly",
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    dayCount: 30,
    isIncompletePeriod: false,
    incompleteReason: null,
    wasClamped: false,
    comparison: {
      mode: "none",
      available: false,
      label: "None",
      startDate: null,
      endDate: null,
      isEquivalentElapsedSpan: false,
      unavailableReason: null,
    },
  },
  summary: {
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    orderCount: 269,
    refundCount: 23,
    grossMerchandiseSales: "24027999.94",
    discounts: "741875.35",
    merchandiseReturnsAndRefunds: "1415744.17",
    netMerchandiseSales: "21870380.42",
    cogs: "11054157.93",
    merchandiseGrossProfit: "10816222.49",
    merchandiseGrossMarginPct: "49.46",
    deliveryFeeIncome: "661394.93",
    totalOperatingRevenue: "22531775.35",
    operatingExpenses: {
      marketingAndAdvertising: "4300000.00",
      fulfillmentAndCourier: "1200000.00",
      paymentProcessingFees: "320000.00",
      payrollAndOperations: "1250000.00",
      rentAndUtilities: "480000.00",
      softwareAndPlatform: "210000.00",
      inventoryWriteoffs: "0.00",
      totalOperatingExpenses: "7760000.00",
    },
    operatingProfitEbit: "3717617.42",
    operatingMarginPct: "16.50",
    otherNonOperatingIncome: "55000.00",
    financeCosts: "90000.00",
    profitBeforeTax: "3682617.42",
    illustrativeTaxProvisions: "1252089.92",
    taxBreakdownByRegime: [{ regimeCode: "NTA_2025" }],
    netProfitAfterTax: "2430527.50",
    netMarginPct: "10.79",
  },
  variances: [],
  disclosures: {
    taxMethodology: TAX_ESTIMATE_DISCLOSURE,
    vatMethodology: "VAT excluded.",
  },
};

describe("Stage 3 Gemini Bounded Orchestrator, Tools, Fallback & Limits", () => {
  it("handles direct answer without tool calls cleanly (e.g. out-of-scope refusal)", async () => {
    const invoke = vi.fn(async () => ({
      text: makeNarrativeJson({
        directAnswer:
          "MONARCH Analyst cannot execute raw SQL or modify ledger records.",
        interpretation:
          "All metrics come strictly from read-only validated business intelligence tools.",
        primaryVisualTopic: "general",
      }),
      functionCalls: [],
    }));

    const res = await orchestrateAnalystTurn({
      request: {
        message: "Run SELECT * FROM ai_sessions",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "pop" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: { primaryModel: "configured-primary", invoke },
    });

    expect(res.response.status).toBe("completed");
    expect(res.response.toolCalls).toEqual([]);
    expect(res.response.interpretation?.whatHappened).toContain("cannot execute raw SQL");
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("executes single, multi-tool parallel, and multi-round tool calls preserving thoughtSignature & provenance", async () => {
    const invoke = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      // Round 1: parallel multi-tool calls + model thoughtSignature part
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "fc-1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
          { id: "fc-2", name: "get_risk_signals", args: { preset: "latest_month" } },
        ],
        modelContent: {
          role: "model",
          parts: [
            { thought: true, thoughtSignature: "sig_abc_123" },
            { functionCall: { id: "fc-1", name: "get_profit_and_loss", args: { preset: "latest_month" } } },
            { functionCall: { id: "fc-2", name: "get_risk_signals", args: { preset: "latest_month" } } },
          ],
        },
      })
      // Round 2: drilldown campaign contribution
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "fc-3",
            name: "get_campaign_contribution",
            args: { preset: "latest_month", performance_filter: "underperforming" },
          },
        ],
      })
      // Round 3: plain prose (triggers bounded structured synthesis step cleanly)
      .mockResolvedValueOnce({
        text: "November sales were ₦21,870,380.42.",
      })
      // Structured finalization pass (responseMimeType json)
      .mockResolvedValueOnce({
        text: makeNarrativeJson({ responseTier: "diagnostic" }),
      });

    const toolExecutorOverride = vi.fn(async (toolName: string) => {
      if (toolName === "get_profit_and_loss") return SAMPLE_PNL_RESULT;
      if (toolName === "get_risk_signals") {
        return {
          countsBySeverity: { total: 1, high: 1, medium: 0, info: 0 },
          signals: [],
        };
      }
      return {
        cohortCutoffDate: "2026-11-30",
        filteredSummary: {
          spendAmount: "100000.00",
          cohortNetSales: "200000.00",
          cohortRoas: "2.00",
          cohortContributionAfterFees: "-10000.00",
        },
        campaigns: [],
      };
    });

    const res = await orchestrateAnalystTurn({
      request: {
        message: "Why did profitability dip and which risks fired?",
        contextType: "analyst_chat",
        period: { preset: "latest_month", granularity: "weekly", compareMode: "pop" },
      },
      threadId: "thread-2",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: { primaryModel: "configured-primary", invoke },
      toolExecutorOverride,
    });

    expect(res.response.status).toBe("completed");
    expect(res.response.modelUsed).toBe("configured-primary");
    expect(res.response.toolCalls.map((t) => t.toolName)).toEqual([
      "get_profit_and_loss",
      "get_risk_signals",
      "get_campaign_contribution",
    ]);
    expect(res.response.verifiedEvidence?.metrics[0]?.value).toBe("21870380.42");

    // Verify thoughtSignature & functionResponse role="user" were preserved in round 2 contents
    const round2Call = invoke.mock.calls[1]?.[0];
    expect(
      round2Call?.contents.some(
        (c) =>
          c.role === "model" &&
          c.parts?.some((p) => p.thoughtSignature === "sig_abc_123")
      )
    ).toBe(true);
    expect(
      round2Call?.contents.some(
        (c) =>
          c.role === "user" &&
          c.parts?.some((p) => p.functionResponse?.id === "fc-1")
      )
    ).toBe(true);
  });

  it("rejects unknown or invalid tool calls safely without triggering fallback model switch", async () => {
    const invoke = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "bad-1", name: "execute_raw_sql", args: { query: "DROP TABLE orders" } },
          { id: "bad-2", name: "get_profit_and_loss", args: { limit: 5000 } },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "good-1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
        ],
      })
      .mockResolvedValueOnce({
        text: makeNarrativeJson(),
      });

    const toolExecutor = vi.fn(async () => SAMPLE_PNL_RESULT);

    const res = await orchestrateAnalystTurn({
      request: {
        message: "Profit check",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "pop" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke,
      },
      toolExecutorOverride: toolExecutor,
    });

    expect(res.response.status).toBe("completed");
    // Stayed strictly on primaryModel despite rejected tool calls
    expect(invoke.mock.calls.every((c) => c[0].model === "primary-m")).toBe(true);
    expect(res.response.toolCalls[0]?.errorCode).toBe("TOOL_UNKNOWN");
    expect(res.response.toolCalls[1]?.errorCode).toBe("TOOL_VALIDATION_ERROR");
    expect(res.response.toolCalls[2]?.succeeded).toBe(true);
  });

  it("enforces max 4 investigation rounds and max 8 unique calls cleanly", async () => {
    let callIdx = 0;
    const invoke = vi.fn(async () => {
      callIdx += 1;
      if (callIdx <= 4) {
        return {
          functionCalls: [
            {
              id: `r-${callIdx}`,
              name: "get_profit_and_loss",
              args: {
                preset: "custom",
                start_date: `2026-0${callIdx}-01`,
                end_date: `2026-0${callIdx}-28`,
              },
            },
          ],
        };
      }
      return { text: makeNarrativeJson() };
    });

    const res = await orchestrateAnalystTurn({
      request: {
        message: "Loop deeply",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: { primaryModel: "primary-m", invoke },
      toolExecutorOverride: async () => SAMPLE_PNL_RESULT,
    });

    expect(res.response.status).toBe("completed");
    expect(res.response.toolCalls).toHaveLength(4);
    expect(
      res.response.structuredNarrative?.uncertaintiesAndLimitations.some((u) =>
        u.includes("maximum 4-round")
      )
    ).toBe(true);

    // Next verify max 8 unique calls across 3 rounds
    let budgetStep = 0;
    const uniqueCallMocks = [
      [
        { name: "get_dataset_context", args: {} },
        { name: "get_business_overview", args: { preset: "latest_month" } },
        { name: "get_profit_and_loss", args: { preset: "latest_month" } },
        { name: "get_sales_analytics", args: { preset: "latest_month" } },
      ],
      [
        { name: "get_product_profitability", args: { preset: "latest_month" } },
        { name: "get_inventory_health", args: { preset: "latest_month" } },
        { name: "get_marketing_performance", args: { preset: "latest_month" } },
        { name: "get_risk_signals", args: { preset: "latest_month" } },
      ],
      [
        { name: "get_campaign_contribution", args: { preset: "latest_month" } }, // 9th unique call -> blocked!
      ],
    ];
    const invokeBudget = vi.fn(async () => {
      const fcs = uniqueCallMocks[budgetStep++];
      if (fcs) {
        return { functionCalls: fcs };
      }
      return { text: makeNarrativeJson() };
    });

    const resBudget = await orchestrateAnalystTurn({
      request: {
        message: "Use all tools",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: { primaryModel: "primary-m", invoke: invokeBudget },
      toolExecutorOverride: async () => SAMPLE_PNL_RESULT,
    });

    expect(resBudget.response.status).toBe("completed");
    expect(resBudget.response.toolCalls[8]?.errorCode).toBe("TOOL_BUDGET_EXCEEDED");
    expect(
      resBudget.response.structuredNarrative?.uncertaintiesAndLimitations.some((u) =>
        u.includes("tool execution limit")
      )
    ).toBe(true);
  });

  it("handles transient failure fallback, refuses fallback on non-retryable 400, and catches timeouts/malformed output", async () => {
    // 1. Transient 503 on primary -> succeeds on fallback
    const invokeFallback = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockRejectedValueOnce(Object.assign(new Error("503 UNAVAILABLE"), { status: 503 }))
      .mockResolvedValueOnce({ text: makeNarrativeJson() });

    const okFallback = await orchestrateAnalystTurn({
      request: {
        message: "Summary",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeFallback,
      },
    });
    expect(okFallback.response.status).toBe("completed");
    expect(okFallback.response.modelUsed).toBe("fallback-m");

    // 2. Non-retryable 400 INVALID_ARGUMENT MUST NOT retry on fallback
    const invokeNonRetry = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockRejectedValue(Object.assign(new Error("INVALID_ARGUMENT"), { status: 400 }));
    const failNonRetry = await orchestrateAnalystTurn({
      request: {
        message: "Bad config",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeNonRetry,
      },
    });
    expect(invokeNonRetry).toHaveBeenCalledTimes(1);
    expect(failNonRetry.response.status).toBe("unavailable");
    expect(failNonRetry.failureCategory).toBe("non_retryable");

    // 3. Timeout on both models -> 504 timeout category cleanly
    const invokeTimeout = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockRejectedValue(new Error("MONARCH_MODEL_TIMEOUT"));
    const failTimeout = await orchestrateAnalystTurn({
      request: {
        message: "Slow question",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeTimeout,
      },
    });
    expect(failTimeout.response.status).toBe("unavailable");
    expect(failTimeout.failureCategory).toBe("timeout");

    // 4. Malformed output on primary + fallback -> failureCategory: "malformed", never fakes success
    const invokeMalformed = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockResolvedValue({ text: "not valid json syntax at all" });
    const failMalformed = await orchestrateAnalystTurn({
      request: {
        message: "Broken json",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeMalformed,
      },
    });
    expect(failMalformed.response.status).toBe("unavailable");
    expect(failMalformed.failureCategory).toBe("malformed");
    expect(failMalformed.response.interpretation).toBeNull();
    expect(failMalformed.diagnostics?.parseFailureCategory).toBe("invalid_json");
  });

  it("handles empty, markdown-wrapped, multi-part, truncated, schema-invalid, and multi-period comparison outputs accurately", async () => {
    // Empty response
    const emptyDiag = parseAndValidateNarrativeWithDiagnostics("", "SAFETY");
    expect(emptyDiag.ok).toBe(false);
    if (!emptyDiag.ok) {
      expect(emptyDiag.failureKind).toBe("empty_response");
      expect(emptyDiag.finishReason).toBe("SAFETY");
    }

    // Markdown-wrapped JSON with commentary + multi-period comparison > 500 chars + #anchor route normalization
    const longComparison =
      ("Baseline Window: Oct 2026 (2026-10-01 to 2026-10-31), Net Sales ₦20,137,350.28, EBIT ₦2,345,213.76, NPAT ₦1,517,324.66. " +
        "Primary Window: Nov 2026 (2026-11-01 to 2026-11-30), Net Sales ₦21,870,380.42 (+8.61%), EBIT ₦811,204.08 (-65.41%), " +
        "NPAT ₦494,853.54 (-67.39%). Marketing expenses jumped +41.66% to ₦7,019,515.38 while Discounts increased +147.10% to ₦741,875.35. ").repeat(
        3
      );
    expect(longComparison.length).toBeGreaterThan(500);

    const wrappedRaw =
      "Sure, here is your verified analysis:\n```json\n" +
      makeNarrativeJson({
        responseTier: "executive_brief",
        periodComparisonSummary: longComparison,
        recommendations: [
          {
            label: "Inspect Stockout Queue",
            href: "/inventory#stock-alerts",
            reason: "Review fast-moving out-of-stock SKUs.",
          },
        ],
      }) +
      "\n```\nLet me know if you want more detail.";
    const parsedWrapped = parseAndValidateNarrativeWithDiagnostics(wrappedRaw, "STOP");
    expect(parsedWrapped.ok).toBe(true);
    if (parsedWrapped.ok) {
      expect(parsedWrapped.narrative.recommendations[0]?.href).toBe("/inventory");
    }

    // Multi-part response filtering out thought parts cleanly
    const extracted = extractNonThoughtTextFromParts([
      { thought: true, text: "Internal reasoning not JSON..." },
      { text: '{"responseTier":"concise",' },
      { text: '"directAnswer":"OK"}' },
    ]);
    expect(extracted.text).toBe('{"responseTier":"concise","directAnswer":"OK"}');
    expect(extracted.textPartCount).toBe(2);

    // Truncated JSON detection (MAX_TOKENS / unclosed brace)
    const truncated = parseAndValidateNarrativeWithDiagnostics(
      '{"responseTier":"diagnostic","directAnswer":"Net sales reached',
      "MAX_TOKENS"
    );
    expect(truncated.ok).toBe(false);
    if (!truncated.ok) {
      expect(truncated.failureKind).toBe("truncated_json");
    }

    // Schema-invalid JSON (disallowed external URL and bad responseTier)
    const schemaBad = parseAndValidateNarrativeWithDiagnostics(
      makeNarrativeJson({
        responseTier: "invalid_tier",
        recommendations: [{ label: "Bad", href: "https://evil.example", reason: "No" }],
      })
    );
    expect(schemaBad.ok).toBe(false);
    if (!schemaBad.ok) {
      expect(schemaBad.failureKind).toBe("schema_validation_failed");
      expect(schemaBad.zodIssues?.length).toBeGreaterThanOrEqual(1);
    }

    // Provider 401/403 NEVER falls back to fallbackModel
    const invoke401 = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockRejectedValue(Object.assign(new Error("API key not valid"), { status: 401 }));
    const res401 = await orchestrateAnalystTurn({
      request: {
        message: "Profit check",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invoke401,
      },
    });
    expect(invoke401).toHaveBeenCalledTimes(1);
    expect(res401.failureCategory).toBe("non_retryable");
    expect(res401.diagnostics?.providerStatus).toBe(401);

    // Provider 503 on both primary AND fallback -> failureCategory: "provider" (not malformed JSON)
    const invoke503Both = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockRejectedValue(Object.assign(new Error("503 UNAVAILABLE"), { status: 503 }));
    const res503 = await orchestrateAnalystTurn({
      request: {
        message: "Profit check",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invoke503Both,
      },
    });
    expect(invoke503Both).toHaveBeenCalledTimes(2);
    expect(res503.failureCategory).toBe("provider");
    expect(res503.response.errorMessage).toContain("overloaded or unavailable");
    expect(res503.diagnostics?.fallbackAttempted).toBe(true);

    // Tool calls -> fallback synthesis after empty candidate merges user turn cleanly & fidelity guard flags hallucinated figure
    const invokeAfterTool = vi
      .fn<(p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>()
      .mockResolvedValueOnce({
        functionCalls: [{ id: "c1", name: "get_profit_and_loss", args: { preset: "latest_month" } }],
      })
      .mockResolvedValueOnce({ text: "", finishReason: "MAX_TOKENS" })
      .mockResolvedValueOnce({ text: "", finishReason: "MAX_TOKENS" })
      .mockResolvedValueOnce({
        text: makeNarrativeJson({
          directAnswer:
            "Net Merchandise Sales reached ₦21,870,380.42 while fabricated bonus was ₦88,888,888.00.",
        }),
      });
    const resToolSynth = await orchestrateAnalystTurn({
      request: {
        message: "How much profit did we make last month?",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeAfterTool,
      },
      toolExecutorOverride: async () => SAMPLE_PNL_RESULT,
    });
    expect(resToolSynth.response.status).toBe("completed");
    expect(resToolSynth.response.modelUsed).toBe("fallback-m");
    // Ensure synthesis step did NOT produce two consecutive role: "user" Content objects
    const synthContents = invokeAfterTool.mock.calls[3]?.[0]?.contents ?? [];
    for (let i = 1; i < synthContents.length; i += 1) {
      expect(
        synthContents[i]?.role === "user" && synthContents[i - 1]?.role === "user"
      ).toBe(false);
    }
    // Confirm fidelity guard rejected fabricated figure from narrative & verifiedEvidence
    expect(resToolSynth.response.interpretation?.whatHappened).toContain("[unverified]");
    expect(JSON.stringify(resToolSynth.response.verifiedEvidence)).not.toContain("88888888");
  });

  it("streams status, tool provenance, immediate verified evidence, text deltas, fallback reset_draft, and cancellation cleanly", async () => {
    const events: AnalystStreamEvent[] = [];
    const invokeStreamed = vi.fn(async (params: GeminiModelInvokeParams): Promise<GeminiRawResponse> => {
      const callIdx = invokeStreamed.mock.calls.length;
      if (callIdx === 1) {
        return {
          functionCalls: [
            { id: "c1", name: "get_profit_and_loss", args: { preset: "latest_month" } },
          ],
        };
      }
      if (callIdx === 2) {
        params.onTextDelta?.('{"directAnswer":"Draft from primary ');
        throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
      }
      const validJson = makeNarrativeJson({
        directAnswer: "Net Merchandise Sales reached ₦21,870,380.42 in November 2026.",
      });
      params.onTextDelta?.(validJson.slice(0, 35));
      params.onTextDelta?.(validJson.slice(35));
      return { text: validJson, finishReason: "STOP" };
    });

    const streamedRes = await orchestrateAnalystTurn({
      request: {
        message: "How much profit did we make last month?",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-stream-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeStreamed,
      },
      toolExecutorOverride: async () => SAMPLE_PNL_RESULT,
      onEvent: (ev) => events.push(ev),
    });

    expect(streamedRes.response.status).toBe("completed");
    expect(streamedRes.response.modelUsed).toBe("fallback-m");
    expect(events.some((e) => e.type === "status" && e.phase === "checking_tools")).toBe(true);
    expect(events.some((e) => e.type === "tool_result" && e.provenance.toolName === "get_profit_and_loss")).toBe(true);
    expect(events.some((e) => e.type === "evidence" && (e.verifiedEvidence?.metrics?.length ?? 0) > 0)).toBe(true);
    expect(events.some((e) => e.type === "reset_draft" && e.reason === "fallback_model")).toBe(true);
    expect(events.some((e) => e.type === "status" && e.phase === "verifying")).toBe(true);
    const finalDeltas = events
      .filter((e): e is Extract<AnalystStreamEvent, { type: "text_delta" }> => e.type === "text_delta")
      .map((e) => e.delta)
      .join("");
    expect(finalDeltas).toContain("Net Merchandise Sales reached ₦21,870,380.42");

    // Pre-cancelled abortSignal returns failureCategory: "aborted" cleanly without calling fallback
    const abortedCtrl = new AbortController();
    abortedCtrl.abort();
    const invokeNeverCalled = vi.fn<GeminiModelInvokeParams extends never ? never : (p: GeminiModelInvokeParams) => Promise<GeminiRawResponse>>();
    const abortedRes = await orchestrateAnalystTurn({
      request: {
        message: "Profit check",
        contextType: "analyst_chat",
        period: { preset: "latest_month", compareMode: "none" },
      },
      threadId: "thread-abort-1",
      datasetContext: CTX,
      trustedHistory: [],
      modelConfig: {
        primaryModel: "primary-m",
        fallbackModel: "fallback-m",
        invoke: invokeNeverCalled,
      },
      abortSignal: abortedCtrl.signal,
    });
    expect(abortedRes.failureCategory).toBe("aborted");
    expect(abortedRes.response.status).toBe("unavailable");
    expect(invokeNeverCalled).not.toHaveBeenCalled();
  });
});
