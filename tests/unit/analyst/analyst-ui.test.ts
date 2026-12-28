import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));
import * as envMod from "../../../src/lib/config/env";
import { AnalystContextControls } from "../../../src/components/analyst/analyst-context-controls";
import { AnalystResponseCard } from "../../../src/components/analyst/analyst-response-card";
import { AnalystWorkspace } from "../../../src/components/analyst/analyst-workspace";
import { DashboardExplainProvider } from "../../../src/components/analyst/explain-metric-drawer";
import { ExecutiveKpiStrip } from "../../../src/components/dashboard/executive-kpi-strip";
import { RiskSignalsSection } from "../../../src/components/dashboard/risk-signals-section";
import {
  AnalystChatRequestSchema,
  AnalystExplainTargetSchema,
  resolveAnalystTopicFromPrompt,
} from "../../../src/lib/analyst/analyst-contract";
import {
  buildAnalystContinueHref,
  buildKpiExplainDescriptor,
  buildRiskSignalExplainDescriptor,
  type DashboardKpiExplainKey,
} from "../../../src/lib/analyst/explain-descriptors";
import {
  ANALYST_SAFEGUARDS,
  AUTHORIZED_ANALYST_TOOLS,
  SUGGESTED_ANALYST_QUESTIONS,
  composeAnalystPayload,
  getAnalystWorkspaceData,
} from "../../../src/lib/analyst/get-analyst-data";
import { parseOverviewSearchParams } from "../../../src/lib/dashboard/overview-params";
import type {
  DailyPnlDbRow,
  DatasetContextInfo,
  MarketingPeriodDbRow,
  VariantPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { buildProductInventoryAnalytics } from "../../../src/lib/finance/inventory";
import { buildMarketingAnalyticsFromRows } from "../../../src/lib/finance/marketing";
import { buildBusinessOverviewFromReports } from "../../../src/lib/finance/overview";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import { buildProfitAndLossFromData } from "../../../src/lib/finance/pnl";
import { evaluateDeterministicRiskSignals } from "../../../src/lib/finance/risk-signals";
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

const META: WorkspaceMetadata = {
  connected: true,
  businessName: CTX.businessName,
  currencyCode: CTX.currencyCode,
  timezone: CTX.timezone,
  earliestDate: CTX.earliestDate,
  asOfDate: CTX.asOfDate,
  seedVersion: CTX.seedVersion,
};

function makeDaily(report_date: string): DailyPnlDbRow {
  return {
    report_date,
    order_count: 100,
    order_item_count: 150,
    refund_count: 4,
    gross_merchandise_ex_vat: "4500000.00",
    discounts_ex_vat: "150000.00",
    merchandise_refunds_ex_vat: "100000.00",
    gross_cogs: "2000000.00",
    cogs_reversed_restocked: "40000.00",
    delivery_fee_ex_vat: "120000.00",
    delivery_fee_refund_ex_vat: "0.00",
    payment_gateway_fee: "65000.00",
    payment_fee_reversed: "0.00",
    opex_marketing: "350000.00",
    opex_fulfillment: "220000.00",
    opex_payroll: "400000.00",
    opex_rent: "100000.00",
    opex_software: "40000.00",
    opex_writeoff: "0.00",
    other_non_operating_income: "20000.00",
    finance_costs: "30000.00",
    output_vat_collected: "340000.00",
    output_vat_reversed: "7500.00",
    recoverable_input_vat_inventory: "100000.00",
    recoverable_input_vat_expenses: "40000.00",
    non_recoverable_vat_costs: "12000.00",
  };
}

describe("MONARCH AI Business Analyst workspace and boundaries", () => {
  it("enforces read-only tool contract, safeguard caps, and renders both connected and offline standby states cleanly", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const params = parseOverviewSearchParams({}, bounds);
    const period = resolveReportingPeriod({
      bounds,
      preset: "latest_month",
      granularity: "monthly",
      compareMode: "none",
    });

    const pnlReport = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [makeDaily("2026-11-12")],
    });

    const variantRows: VariantPeriodDbRow[] = [
      {
        variant_id: "00000000-0000-4000-8000-000000000001",
        product_id: "00000000-0000-4000-8000-000000000101",
        sku_prefix: "MNR-SHT-001",
        sku: "MNR-SHT-001-WHT-L",
        product_name: "Abuja Cotton Poplin Shirt",
        collection_name: "Core Tailored",
        season_tag: "All-Season",
        category_slug: "shirts",
        category_name: "Shirts",
        category_sort_order: 1,
        return_alert_threshold: "0.0900",
        size: "L",
        color: "White",
        retail_price_vat_incl: "45000.00",
        reorder_point: 5,
        units_sold: 20,
        gross_sales_ex_vat: "900000.00",
        discounts_ex_vat: "0.00",
        net_sales_before_refunds_ex_vat: "900000.00",
        gross_cogs: "400000.00",
        units_restocked: 0,
        units_damaged_non_restock: 0,
        goodwill_refund_count: 0,
        refunds_ex_vat: "0.00",
        cogs_reversed: "0.00",
        period_damaged_cost_memo: "0.00",
        cohort_units_restocked: 0,
        cohort_units_damaged_non_restock: 0,
        cohort_goodwill_refund_count: 0,
        cohort_refunds_ex_vat: "0.00",
        cohort_damaged_cost_memo: "0.00",
        on_hand_qty_as_of_end: 0,
        moving_avg_cost_as_of_end: "20000.0000",
        inventory_value_as_of_end: "0.00",
        first_stock_date_wat: "2024-12-01",
        trailing_30d_units_sold: 20,
        trailing_60d_units_sold: 40,
        trailing_90d_units_sold: 60,
      },
    ];
    const inventoryReport = buildProductInventoryAnalytics({
      period,
      rows: variantRows,
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });
    const mktRows: MarketingPeriodDbRow[] = [];
    const marketingReport = buildMarketingAnalyticsFromRows({
      period,
      rows: mktRows,
      cohortCutoffDate: CTX.asOfDate,
    });
    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });
    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals,
      previousInventoryValuation: "500000.00",
    });

    expect(AUTHORIZED_ANALYST_TOOLS.map((t) => t.name)).toEqual([
      "get_dataset_context",
      "get_business_overview",
      "get_profit_and_loss",
      "compare_reporting_periods",
      "get_sales_analytics",
      "get_product_profitability",
      "get_inventory_health",
      "get_marketing_performance",
      "get_campaign_contribution",
      "get_risk_signals",
    ]);
    expect(ANALYST_SAFEGUARDS).toEqual({
      maxMessageChars: 1200,
      maxTurnsPerSession: 20,
      perSessionHourlyLimit: 15,
      perSessionDailyLimit: 40,
      perIpHourlyLimit: 60,
      perIpDailyLimit: 200,
    });

    const connectedPayload = composeAnalystPayload({
      metadata: META,
      params,
      initialPrompt: "Explain our November EBIT.",
      geminiKeyConfigured: false,
      overview,
      pnlReport,
      inventoryReport,
      marketingReport,
      snapshotError: null,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
    });

    expect(connectedPayload.runtime.geminiRuntimeImplemented).toBe(false);
    expect(connectedPayload.snapshotStatus).toBe("ready");
    expect(SUGGESTED_ANALYST_QUESTIONS.map((q) => q.prompt)).toEqual([
      "How much profit did we make last month?",
      "Why did our profit margin decline?",
      "Which products generated the most gross profit?",
      "Which products are at risk of running out of stock?",
      "Which marketing campaigns performed best?",
      "What are the biggest risks facing the business?",
      "Compare this month with the previous month.",
    ]);
    expect(
      connectedPayload.runtime.capabilityChecklist.filter(
        (c) => c.layer === "backend_ai" && c.status === "ready"
      )
    ).toHaveLength(2);
    expect(
      connectedPayload.runtime.capabilityChecklist.some(
        (c) => c.id === "cap-env" && c.status === "missing"
      )
    ).toBe(true);
    expect(connectedPayload.domainBriefs.products_gross_profit?.table?.rows[0]?.[0]?.text).toContain(
      "Abuja Cotton Poplin Shirt"
    );
    expect(connectedPayload.domainBriefs.stockout_risk?.metrics[0]?.value).toBe("1");

    const connectedHtml = renderToStaticMarkup(
      React.createElement(AnalystWorkspace, { data: connectedPayload })
    );
    expect(connectedHtml).toContain("Snapshot &amp; Sources");
    expect(connectedHtml).toContain("4,250,000.00"); // 4.5M gross - 150k disc - 100k refund
    expect(connectedHtml).toContain("MONARCH Analyst");
    expect(connectedHtml).toContain("Verified Brief");
    expect(connectedHtml).toContain("Sources &amp; methodology");
    expect(connectedHtml).toContain("Explain our November EBIT.");

    const liveConfiguredPayload = composeAnalystPayload({
      metadata: META,
      params,
      initialPrompt: null,
      geminiKeyConfigured: true,
      geminiModelConfigured: true,
      sessionSigningConfigured: true,
      ipHashSaltConfigured: true,
      supabaseAdminConfigured: true,
      overview,
      pnlReport,
      inventoryReport,
      marketingReport,
      snapshotError: null,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
    });
    expect(liveConfiguredPayload.runtime.geminiRuntimeImplemented).toBe(true);
    expect(
      liveConfiguredPayload.runtime.capabilityChecklist.every((c) => c.status === "ready")
    ).toBe(true);

    const emptyStartPayload = composeAnalystPayload({
      metadata: META,
      params,
      initialPrompt: null,
      geminiKeyConfigured: false,
      overview,
      pnlReport,
      inventoryReport,
      marketingReport,
      snapshotError: null,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
    });
    const emptyStartHtml = renderToStaticMarkup(
      React.createElement(AnalystWorkspace, { data: emptyStartPayload })
    );
    expect(emptyStartHtml).toContain("Ask MONARCH Analyst");
    expect(emptyStartHtml).toContain("How much profit did we make last month?");
    expect(emptyStartHtml).toContain("More topics (3)");

    // Verify structured live API response card rendering & contract schema
    const parsedReq = AnalystChatRequestSchema.safeParse({
      message: "How much profit did we make last month?",
      contextType: "analyst_chat",
      period: { preset: "latest_month", compareMode: "pop" },
    });
    expect(parsedReq.success).toBe(true);

    const liveTurnHtml = renderToStaticMarkup(
      React.createElement(AnalystResponseCard, {
        onSelectFollowUp: vi.fn(),
        turn: {
          id: "live-1",
          userPrompt: "How much profit did we make last month?",
          periodLabel: "2026-11-01 to 2026-11-30",
          matchedBrief: connectedPayload.domainBriefs.profitability ?? null,
          requestError: null,
          liveResponse: {
            status: "completed",
            modelUsed: "gemini-2.5-pro",
            interpretation: {
              whatHappened: "Net Merchandise Sales reached NGN 4,250,000.00 in the selected month.",
              whyItMayHaveHappened: [
                "Operating expenses were concentrated in payroll and marketing.",
              ],
              nextChecks: [
                {
                  label: "Inspect Operating P&L",
                  href: "/reports",
                  reason: "Review detailed tax slices",
                },
              ],
            },
            verifiedEvidence: null,
            toolCalls: [
              {
                sequenceNo: 1,
                toolName: "get_profit_and_loss",
                validatedArgsJson: { preset: "latest_month" },
                executionMs: 42,
                succeeded: true,
              },
            ],
          },
        },
      })
    );
    expect(liveTurnHtml).toContain("AI Interpretation");
    expect(liveTurnHtml).toContain("Analytical Hypotheses");
    expect(liveTurnHtml).toContain("get_profit_and_loss(");

    const rateLimitHtml = renderToStaticMarkup(
      React.createElement(AnalystResponseCard, {
        onSelectFollowUp: vi.fn(),
        onRetryTurn: vi.fn(),
        turn: {
          id: "rl-1",
          userPrompt: "Test quota",
          periodLabel: "2026-11-01 to 2026-11-30",
          matchedBrief: connectedPayload.domainBriefs.general ?? null,
          requestError: "Hourly session quota reached.",
          liveResponse: {
            status: "rate_limited",
            modelUsed: null,
            interpretation: null,
            verifiedEvidence: null,
            toolCalls: [],
            errorMessage: "Hourly session quota reached.",
          },
        },
      })
    );
    expect(rateLimitHtml).toContain("Session or IP Rate Limit Reached");
    expect(rateLimitHtml).toContain("Retry");

    const offlinePayload = composeAnalystPayload({
      metadata: { ...META, connected: false },
      params,
      initialPrompt: null,
      geminiKeyConfigured: false,
      overview: null,
      snapshotError: "Database unreachable",
      comparisonCapabilities: { yoyAvailable: false, yoyUnavailableReason: null },
    });
    const offlineHtml = renderToStaticMarkup(
      React.createElement(AnalystWorkspace, { data: offlinePayload })
    );
    expect(offlineHtml).toContain("Live MONARCH ledger unavailable");
    expect(offlineHtml).toContain("Database unreachable");
  });

  it("adapts AnalystResponseCard across concise vs diagnostic responseTiers, includes /api/ai/history readiness, and builds valid Explain descriptors + Dashboard triggers", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const params = parseOverviewSearchParams(
      { preset: "ytd", granularity: "weekly", compare: "pop" },
      bounds
    );
    const period = resolveReportingPeriod({
      bounds,
      preset: params.preset,
      granularity: params.granularity,
      compareMode: params.compareMode,
    });

    const pnlReport = buildProfitAndLossFromData({
      context: CTX,
      period,
      dailyRows: [makeDaily("2026-10-12"), makeDaily("2026-11-12")],
    });
    const inventoryReport = buildProductInventoryAnalytics({
      period,
      rows: [],
      earliestDate: CTX.earliestDate,
      asOfDate: CTX.asOfDate,
    });
    const marketingReport = buildMarketingAnalyticsFromRows({
      period,
      rows: [],
      cohortCutoffDate: CTX.asOfDate,
    });
    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });
    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals,
      previousInventoryValuation: null,
    });

    const payload = composeAnalystPayload({
      metadata: META,
      params,
      initialPrompt: null,
      geminiKeyConfigured: true,
      geminiModelConfigured: true,
      sessionSigningConfigured: true,
      ipHashSaltConfigured: true,
      supabaseAdminConfigured: true,
      overview,
      pnlReport,
      inventoryReport,
      marketingReport,
      snapshotError: null,
      comparisonCapabilities: { yoyAvailable: true, yoyUnavailableReason: null },
    });

    expect(
      payload.runtime.capabilityChecklist.find((c) => c.id === "cap-api-routes")?.detail
    ).toContain("/api/ai/history");

    // 1. Concise tier hides executiveSummary, Interpretation section, and Hypotheses padding
    const conciseHtml = renderToStaticMarkup(
      React.createElement(AnalystResponseCard, {
        onSelectFollowUp: vi.fn(),
        turn: {
          id: "tier-concise",
          userPrompt: "Quick check",
          periodLabel: "2026-01-01 to 2026-11-30",
          matchedBrief: payload.domainBriefs.profitability ?? null,
          requestError: null,
          liveResponse: {
            status: "completed",
            modelUsed: "gemini-model",
            interpretation: {
              whatHappened: "Direct answer prose.",
              whyItMayHaveHappened: ["Suppressed hypothesis on concise lookup."],
              nextChecks: [
                {
                  label: "Open Operating P&L",
                  href: "/reports",
                  reason: "Concise reason tooltip",
                },
              ],
            },
            structuredNarrative: {
              responseTier: "concise",
              directAnswer: "Net Merchandise Sales reached ₦8,500,000.00 YTD.",
              executiveSummary: "Expanded executive summary text.",
              periodComparisonSummary: null,
              interpretation: "Distinct concise interpretation paragraph.",
              possibleExplanations: ["Suppressed hypothesis on concise lookup."],
              recommendations: [
                {
                  label: "Open Operating P&L",
                  href: "/reports",
                  reason: "Concise reason tooltip",
                },
              ],
              uncertaintiesAndLimitations: ["Illustrative tax caveat only."],
              primaryVisualTopic: "profitability",
            },
            verifiedEvidence: null,
            toolCalls: [],
          },
        },
      })
    );
    expect(conciseHtml).toContain("Net Merchandise Sales reached ₦8,500,000.00 YTD.");
    expect(conciseHtml).not.toContain("Expanded executive summary text.");
    expect(conciseHtml).not.toContain("Analytical Hypotheses");
    expect(conciseHtml).not.toContain("Distinct concise interpretation paragraph.");

    // 2. Diagnostic tier renders Executive Summary, Period Comparison Baseline, Analytical Interpretation, Hypotheses, Scope & Limitations, and Recommendation Reasons
    const diagnosticHtml = renderToStaticMarkup(
      React.createElement(AnalystResponseCard, {
        onSelectFollowUp: vi.fn(),
        turn: {
          id: "tier-diag",
          userPrompt: "Why did margin shift?",
          periodLabel: "2026-01-01 to 2026-11-30",
          matchedBrief: payload.domainBriefs.margin_decline ?? null,
          requestError: null,
          liveResponse: {
            status: "completed",
            modelUsed: "gemini-model",
            interpretation: {
              whatHappened: "Direct diagnostic headline.",
              whyItMayHaveHappened: ["Festive promo discounts rose."],
              nextChecks: [
                {
                  label: "Open Marketing",
                  href: "/marketing",
                  reason: "Verify paid ROAS against breakeven.",
                },
              ],
            },
            structuredNarrative: {
              responseTier: "diagnostic",
              directAnswer: "Direct diagnostic headline.",
              executiveSummary: "Executive summary explaining YTD EBIT movement.",
              periodComparisonSummary: "Compared YTD 2026 against prior equivalent span.",
              interpretation: "Operating costs expanded faster than gross profit.",
              possibleExplanations: ["Festive promo discounts rose."],
              recommendations: [
                {
                  label: "Open Marketing",
                  href: "/marketing",
                  reason: "Verify paid ROAS against breakeven.",
                },
              ],
              uncertaintiesAndLimitations: ["Baseline excludes Q4 holidays prior to Dec."],
              primaryVisualTopic: "margin_decline",
            },
            verifiedEvidence: null,
            toolCalls: [],
          },
        },
      })
    );
    expect(diagnosticHtml).toContain("Executive summary explaining YTD EBIT movement.");
    expect(diagnosticHtml).toContain("Period Comparison Baseline");
    expect(diagnosticHtml).toContain("Compared YTD 2026 against prior equivalent span.");
    expect(diagnosticHtml).toContain("Analytical Interpretation");
    expect(diagnosticHtml).toContain("Operating costs expanded faster than gross profit.");
    expect(diagnosticHtml).toContain("Scope &amp; Limitations");
    expect(diagnosticHtml).toContain("Recommended Next Checks");
    expect(diagnosticHtml).toContain("Verify paid ROAS against breakeven.");

    // 3. Explicit granularity renders cleanly inside AnalystContextControls & Explain continue href
    const kpiKeys: DashboardKpiExplainKey[] = [
      "net_merchandise_sales",
      "merchandise_gross_profit",
      "operating_profit_ebit",
      "net_profit_after_tax",
      "total_orders",
      "net_aov",
      "inventory_asset_valuation",
    ];
    for (const k of kpiKeys) {
      const desc = buildKpiExplainDescriptor(k, overview.kpis, overview.period);
      expect(
        AnalystExplainTargetSchema.safeParse({
          topic: desc.topic,
          metricKey: desc.metricKey,
          entityLabel: desc.entityLabel,
        }).success
      ).toBe(true);
      expect(desc.promptMessage.length).toBeLessThanOrEqual(1200);
      expect(buildAnalystContinueHref(desc, "explicit")).toContain("granularity=weekly");
    }

    const mockSignal = {
      id: "excessively_long_" + "x".repeat(90),
      severity: "high" as const,
      category: "margin_compression" as const,
      title: "Operating Margin Compression Alert " + "z".repeat(100),
      summary: "Operating margin fell by 4.20 pp.",
      affectedEntityLabel: "MONARCH MENSWEAR Overall Storefront",
      metricValue: "3.60%",
      thresholdOrBaseline: "8.20% prior",
      recommendedRoute: "/reports/pnl" as const,
      href: "/reports",
      moduleLabel: "Financial Reports",
      categoryLabel: "Profitability",
    };
    const riskDesc = buildRiskSignalExplainDescriptor(mockSignal, overview.period);
    expect(riskDesc.metricKey.length).toBeLessThanOrEqual(80);
    expect(riskDesc.entityLabel.length).toBeLessThanOrEqual(120);
    expect(riskDesc.topic).toBe("margin_decline");

    // 4. Dashboard KPI Strip + Risk Signals render accessible Explain triggers inside DashboardExplainProvider
    const dashboardHtml = renderToStaticMarkup(
      React.createElement(
        DashboardExplainProvider,
        { granularitySource: "explicit" },
        React.createElement(ExecutiveKpiStrip, {
          kpis: overview.kpis,
          period: overview.period,
        }),
        React.createElement(RiskSignalsSection, {
          groups: [
            {
              severity: "high",
              label: "High Priority",
              description: "Immediate review",
              signals: [mockSignal],
            },
          ],
          totalSignals: 1,
          period: overview.period,
        })
      )
    );
    expect(dashboardHtml).toContain("Explain Net Merchandise Sales");
    expect(dashboardHtml).toContain("Explain Inventory Asset Valuation");
    expect(dashboardHtml).toContain("Open Financial Reports");
    expect(dashboardHtml).toContain("print:hidden");

    const ctxHtml = renderToStaticMarkup(
      React.createElement(AnalystContextControls, {
        data: payload,
        period: overview.period,
        bounds,
        threads: [{ id: "thread-1", title: "Current", turnCount: 0 }],
        activeThreadId: "thread-1",
        hasActiveTurns: false,
        isSubmitting: false,
        drawerOpen: false,
        onDrawerOpenChange: vi.fn(),
        onSelectThread: vi.fn(),
        onNewConversation: vi.fn(),
        onClearThread: vi.fn(),
      })
    );
    expect(ctxHtml).toContain("Snapshot &amp; Sources");
  });

  it("routes prompts deterministically across analytical topics without inventing unsupported routes", () => {
    expect(resolveAnalystTopicFromPrompt("How much profit did we make last month?")).toBe(
      "profitability"
    );
    expect(resolveAnalystTopicFromPrompt("Why did our profit margin decline?")).toBe(
      "margin_decline"
    );
    expect(resolveAnalystTopicFromPrompt("What are our opex costs and refunds?")).toBe(
      "margin_decline"
    );
    expect(resolveAnalystTopicFromPrompt("Which products generated the most gross profit?")).toBe(
      "products_gross_profit"
    );
    expect(resolveAnalystTopicFromPrompt("Which products are at risk of running out of stock?")).toBe(
      "stockout_risk"
    );
    expect(resolveAnalystTopicFromPrompt("Which marketing campaigns performed best?")).toBe(
      "marketing_campaigns"
    );
    expect(resolveAnalystTopicFromPrompt("What are the biggest risks facing the business?")).toBe(
      "business_risks"
    );
    expect(resolveAnalystTopicFromPrompt("Compare this month with the previous month.")).toBe(
      "period_comparison"
    );
    expect(resolveAnalystTopicFromPrompt("Which states generate the most Lagos shipping orders?")).toBe(
      "sales_geography"
    );
  });

  it("degrades cleanly when Supabase env variables are absent and clamps prompt at 1200 chars", async () => {
    const spy = vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValue(false);
    try {
      const longPrompt = "A".repeat(1500);
      const result = await getAnalystWorkspaceData({ prompt: longPrompt });
      expect(result.snapshotStatus).toBe("unavailable");
      expect(result.initialPrompt).toHaveLength(1200);
    } finally {
      spy.mockRestore();
    }
  });
});
