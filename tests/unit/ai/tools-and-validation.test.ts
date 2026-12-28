import { describe, expect, it } from "vitest";
import {
  AnalystChatRequestSchema,
  GeminiNarrativeOutputSchema,
} from "../../../src/lib/analyst/analyst-contract";
import {
  AUTHORIZED_TOOL_NAMES,
} from "../../../src/lib/ai/tool-schemas";
import { validateAndClampToolCall } from "../../../src/lib/ai/tool-validator";
import {
  GEMINI_TOOL_DECLARATIONS,
  TOOL_REGISTRY,
} from "../../../src/lib/ai/tools";

const BOUNDS = {
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
};

describe("MONARCH AI Tool Registry, Zod Schemas, Clamping & Chat Contract", () => {
  it("registers exactly the 10 approved read-only tools and excludes deferred drilldowns", () => {
    expect(Array.from(TOOL_REGISTRY.keys())).toEqual([...AUTHORIZED_TOOL_NAMES]);
    expect(GEMINI_TOOL_DECLARATIONS).toHaveLength(10);

    for (const def of TOOL_REGISTRY.values()) {
      expect(def.readOnly).toBe(true);
    }

    expect(TOOL_REGISTRY.has("get_orders_drilldown_page" as never)).toBe(false);
    expect(TOOL_REGISTRY.has("get_variant_movement_ledger" as never)).toBe(false);
  });

  it("validates valid arguments across all 10 tool schemas cleanly", () => {
    const validCalls: Array<[string, Record<string, unknown>]> = [
      ["get_dataset_context", {}],
      ["get_business_overview", { preset: "latest_month", granularity: "monthly", compare_mode: "pop" }],
      ["get_profit_and_loss", { preset: "last_12_months", include_period_columns: true }],
      [
        "compare_reporting_periods",
        {
          mode: "arbitrary_windows",
          primary_start_date: "2026-09-01",
          primary_end_date: "2026-09-30",
          baseline_start_date: "2026-01-01",
          baseline_end_date: "2026-01-31",
        },
      ],
      ["get_sales_analytics", { preset: "qtd", state_limit: 12, include_trend: true }],
      [
        "get_product_profitability",
        { grain: "product", category_slug: "jackets", sort_by: "gross_profit", limit: 8 },
      ],
      [
        "get_inventory_health",
        { alert_status: "OUT_OF_STOCK", sort_by: "velocity_90d", limit: 10 },
      ],
      ["get_marketing_performance", { preset: "ytd", compare_mode: "yoy", include_trend: true }],
      [
        "get_campaign_contribution",
        {
          channel_slug: "meta_ads",
          campaign_status: "completed",
          performance_filter: "underperforming",
          sort_by: "net_contribution",
          limit: 15,
        },
      ],
      ["get_risk_signals", { preset: "latest_month", severity: "high" }],
    ];

    for (const [name, args] of validCalls) {
      const res = validateAndClampToolCall(name, args, BOUNDS);
      expect(res.ok, `${name} should validate cleanly`).toBe(true);
    }
  });

  it("rejects unknown, deferred, or prototype tool names without executing", () => {
    for (const badName of [
      "",
      "   ",
      "execute_sql",
      "get_orders_drilldown_page",
      "get_variant_movement_ledger",
      "constructor",
      "toString",
      "__proto__",
    ]) {
      const res = validateAndClampToolCall(badName, {}, BOUNDS);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errorCode).toBe("TOOL_UNKNOWN");
      }
    }
  });

  it("rejects malformed arguments, extra unknown keys, invalid calendar dates, and missing date pairs", () => {
    const invalidCases: Array<[string, unknown]> = [
      ["get_dataset_context", { sql: "SELECT * FROM orders" }],
      ["get_business_overview", "not-an-object"],
      ["get_business_overview", { preset: "custom" }], // missing start/end
      ["get_business_overview", { preset: "custom", start_date: "2026-02-30", end_date: "2026-03-01" }],
      ["get_profit_and_loss", { unknown_flag: true }],
      ["compare_reporting_periods", { mode: "arbitrary_windows", primary_start_date: "2026-11-01" }],
      ["compare_reporting_periods", { mode: "preset_comparison", preset: "custom" }],
      ["get_sales_analytics", { state_limit: 0 }],
      ["get_product_profitability", { category_slug: "watches" }],
      ["get_inventory_health", { limit: -5 }],
      ["get_campaign_contribution", { channel_slug: "billboards" }],
      ["get_risk_signals", { severity: "critical" }],
    ];

    for (const [name, args] of invalidCases) {
      const res = validateAndClampToolCall(name, args, BOUNDS);
      expect(res.ok, `${name} should reject invalid args`).toBe(false);
      if (!res.ok) {
        expect(res.errorCode).toBe("TOOL_VALIDATION_ERROR");
      }
    }
  });

  it("clamps out-of-range dates, swaps inverted dates, and bounds excessive limits", () => {
    const clampedInv = validateAndClampToolCall(
      "get_product_profitability",
      {
        preset: "custom",
        start_date: "2027-04-01",
        end_date: "2023-05-01",
        limit: 500,
      },
      BOUNDS
    );
    expect(clampedInv.ok).toBe(true);
    if (clampedInv.ok && clampedInv.toolName === "get_product_profitability") {
      expect(clampedInv.clampApplied).toBe(true);
      expect(clampedInv.validatedArgs.start_date).toBe("2024-12-01");
      expect(clampedInv.validatedArgs.end_date).toBe("2026-11-30");
      expect(clampedInv.validatedArgs.limit).toBe(20);
      expect(clampedInv.clampNotices.length).toBeGreaterThanOrEqual(3);
    }

    const clampedSales = validateAndClampToolCall(
      "get_sales_analytics",
      { state_limit: 250 },
      BOUNDS
    );
    expect(clampedSales.ok).toBe(true);
    if (clampedSales.ok && clampedSales.toolName === "get_sales_analytics") {
      expect(clampedSales.clampApplied).toBe(true);
      expect(clampedSales.validatedArgs.state_limit).toBe(37);
    }

    const clampedCompare = validateAndClampToolCall(
      "compare_reporting_periods",
      {
        mode: "arbitrary_windows",
        primary_start_date: "2026-12-15",
        primary_end_date: "2026-11-01",
        baseline_start_date: "2024-01-01",
        baseline_end_date: "2024-02-01",
      },
      BOUNDS
    );
    expect(clampedCompare.ok).toBe(true);
    if (clampedCompare.ok && clampedCompare.toolName === "compare_reporting_periods") {
      expect(clampedCompare.validatedArgs.primary_start_date).toBe("2026-11-01");
      expect(clampedCompare.validatedArgs.primary_end_date).toBe("2026-11-30");
      expect(clampedCompare.validatedArgs.baseline_start_date).toBe("2024-12-01");
      expect(clampedCompare.validatedArgs.baseline_end_date).toBe("2024-12-01");
    }
  });

  it("preserves backwards compatibility on AnalystChatRequestSchema while validating granularity, threadId, and structuredNarrative", () => {
    // Legacy Milestone 3 payload (no granularity, no threadId)
    const legacy = AnalystChatRequestSchema.safeParse({
      message: "How much profit did we make last month?",
      contextType: "analyst_chat",
      period: { preset: "latest_month", compareMode: "pop" },
    });
    expect(legacy.success).toBe(true);

    // Stage 2 extended payload
    const extended = AnalystChatRequestSchema.safeParse({
      message: "Compare Q1 and Q3 profit margins.",
      contextType: "explain_metric",
      threadId: "thread-2_focus",
      period: {
        preset: "custom",
        startDate: "2026-07-01",
        endDate: "2026-09-30",
        granularity: "weekly",
        compareMode: "none",
      },
    });
    expect(extended.success).toBe(true);

    // Enforce 1200-char ceiling and invalid threadId rejection
    expect(
      AnalystChatRequestSchema.safeParse({
        message: "A".repeat(1201),
        period: { preset: "latest_month", compareMode: "pop" },
      }).success
    ).toBe(false);

    expect(
      AnalystChatRequestSchema.safeParse({
        message: "Valid question",
        threadId: "../bad thread",
        period: { preset: "latest_month", compareMode: "pop" },
      }).success
    ).toBe(false);

    const narrative = GeminiNarrativeOutputSchema.safeParse({
      responseTier: "diagnostic",
      directAnswer: "EBIT fell by 12.40% in November 2026 compared to October 2026.",
      executiveSummary: null,
      periodComparisonSummary: "2026-11-01 to 2026-11-30 vs 2026-10-01 to 2026-10-31",
      interpretation: "Increased marketing spend was not offset by contribution margin.",
      possibleExplanations: [
        "Paid social campaigns carried higher CPA during the period.",
      ],
      recommendations: [
        {
          label: "Inspect Marketing Attribution",
          href: "/marketing",
          reason: "Review campaign-level Order-Cohort ROAS and post-fee contribution.",
        },
      ],
      uncertaintiesAndLimitations: [
        "Attribution uses single-touch last-click rules and does not prove causality.",
      ],
      primaryVisualTopic: "marketing_campaigns",
    });
    expect(narrative.success).toBe(true);

    // Reject legacy broken routes inside structuredNarrative recommendations
    const badRouteNarrative = GeminiNarrativeOutputSchema.safeParse({
      responseTier: "concise",
      directAnswer: "Margins tightened.",
      executiveSummary: null,
      periodComparisonSummary: null,
      interpretation: "See report.",
      possibleExplanations: [],
      recommendations: [
        { label: "Bad link", href: "/products", reason: "Legacy route" },
      ],
      uncertaintiesAndLimitations: [],
      primaryVisualTopic: "general",
    });
    expect(badRouteNarrative.success).toBe(false);
  });
});
