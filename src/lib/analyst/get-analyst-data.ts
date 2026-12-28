import { loadPersistedWorkspaceThreads } from "@/lib/ai/conversation-store";
import { lookupExistingServerSession } from "@/lib/ai/session";
import { getAuthorizedToolSummaries } from "@/lib/ai/tools";
import {
  getAiSafeguardConfig,
  getMissingAiServerEnvKeys,
  hasAiGeminiEnv,
  hasIpHashSalt,
  hasPublicSupabaseEnv,
  hasSessionSigningSecret,
  hasSupabaseRestKeys,
  loadRuntimeEnv,
} from "@/lib/config/env";
import {
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import {
  fetchDatasetContext,
  fetchInventoryValuationAsOf,
  type DatasetContextInfo,
} from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import type {
  AnalystCapabilityChecklistItem,
  AnalystDomainEvidencePack,
  AnalystPersistedThreadPayload,
  AnalystTopicKey,
} from "@/lib/analyst/analyst-contract";
import {
  getProductInventoryReport,
  type ProductInventoryReport,
} from "@/lib/finance/inventory";
import {
  getMarketingAnalyticsReport,
  type MarketingAnalyticsReport,
} from "@/lib/finance/marketing";
import {
  buildBusinessOverviewFromReports,
  type BusinessOverviewReport,
} from "@/lib/finance/overview";
import { resolveReportingPeriod } from "@/lib/finance/period";
import {
  computeMetricDelta,
  getProfitAndLossReport,
  type ProfitAndLossReport,
} from "@/lib/finance/pnl";
import { d, formatNGN, round2, toMoneyString, ZERO } from "@/lib/finance/precision";
import { evaluateDeterministicRiskSignals } from "@/lib/finance/risk-signals";
import {
  getSalesAnalyticsReport,
  type SalesAnalyticsReport,
} from "@/lib/finance/sales";

export interface AnalystToolDefinition {
  name: string;
  purpose: string;
  routeHref: string;
}

export const AUTHORIZED_ANALYST_TOOLS: readonly AnalystToolDefinition[] =
  getAuthorizedToolSummaries();

export interface SuggestedAnalystQuestion {
  id: string;
  category: string;
  topic: AnalystTopicKey;
  prompt: string;
  tools: readonly string[];
  targetRoute: string;
  targetLabel: string;
}

export const SUGGESTED_ANALYST_QUESTIONS: readonly SuggestedAnalystQuestion[] = [
  {
    id: "q-profit",
    category: "Profitability",
    topic: "profitability",
    prompt: "How much profit did we make last month?",
    tools: ["get_profit_and_loss", "get_dataset_context"],
    targetRoute: "/reports",
    targetLabel: "Open Operating P&L",
  },
  {
    id: "q-margin",
    category: "Margin Drivers",
    topic: "margin_decline",
    prompt: "Why did our profit margin decline?",
    tools: ["get_profit_and_loss", "get_business_overview"],
    targetRoute: "/reports",
    targetLabel: "Inspect Cost Structure",
  },
  {
    id: "q-products",
    category: "Product Margin",
    topic: "products_gross_profit",
    prompt: "Which products generated the most gross profit?",
    tools: ["get_product_profitability"],
    targetRoute: "/inventory",
    targetLabel: "Open Product Profitability",
  },
  {
    id: "q-stockout",
    category: "Stockout Risk",
    topic: "stockout_risk",
    prompt: "Which products are at risk of running out of stock?",
    tools: ["get_inventory_health", "get_risk_signals"],
    targetRoute: "/inventory#stock-alerts",
    targetLabel: "Inspect Stockout Alerts",
  },
  {
    id: "q-marketing",
    category: "Marketing ROI",
    topic: "marketing_campaigns",
    prompt: "Which marketing campaigns performed best?",
    tools: ["get_campaign_contribution", "get_marketing_performance"],
    targetRoute: "/marketing",
    targetLabel: "Open Marketing Attribution",
  },
  {
    id: "q-risks",
    category: "Priority Risks",
    topic: "business_risks",
    prompt: "What are the biggest risks facing the business?",
    tools: ["get_risk_signals"],
    targetRoute: "/dashboard#risk-signals",
    targetLabel: "Review Risk Signals",
  },
  {
    id: "q-compare",
    category: "Comparison",
    topic: "period_comparison",
    prompt: "Compare this month with the previous month.",
    tools: ["compare_reporting_periods", "get_business_overview"],
    targetRoute: "/dashboard",
    targetLabel: "Open Business Overview",
  },
] as const;

export interface AnalystSafeguardsConfig {
  maxMessageChars: number;
  maxTurnsPerSession: number;
  perSessionHourlyLimit: number;
  perSessionDailyLimit: number;
  perIpHourlyLimit: number;
  perIpDailyLimit: number;
}

export const ANALYST_SAFEGUARDS: AnalystSafeguardsConfig = {
  maxMessageChars: 1200,
  maxTurnsPerSession: 20,
  perSessionHourlyLimit: 15,
  perSessionDailyLimit: 40,
  perIpHourlyLimit: 60,
  perIpDailyLimit: 200,
};

export interface AnalystRuntimeStatus {
  geminiRuntimeImplemented: boolean;
  geminiKeyConfigured: boolean;
  geminiModelConfigured: boolean;
  sessionSigningConfigured: boolean;
  ipHashSaltConfigured: boolean;
  chatEndpointPath: "/api/ai/chat";
  explainEndpointPath: "/api/ai/explain";
  standbyReason: string;
  capabilityChecklist: readonly AnalystCapabilityChecklistItem[];
}

export interface AnalystWorkspaceData {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  initialPrompt: string | null;
  initialThreads?: readonly AnalystPersistedThreadPayload[];
  serverTurnCount?: number;
  runtime: AnalystRuntimeStatus;
  safeguards: AnalystSafeguardsConfig;
  tools: readonly AnalystToolDefinition[];
  suggestedQuestions: readonly SuggestedAnalystQuestion[];
  snapshotStatus: "ready" | "unavailable";
  snapshotError: string | null;
  overview: BusinessOverviewReport | null;
  domainBriefs: Partial<Record<AnalystTopicKey, AnalystDomainEvidencePack>>;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
}

function takeFirstString(val: string | string[] | undefined): string | null {
  const raw = Array.isArray(val) ? val[0] : val;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, ANALYST_SAFEGUARDS.maxMessageChars) : null;
}

function fmtPpDelta(curPct: string, prevPct: string | null): string | null {
  if (prevPct === null) return null;
  const diff = round2(d(curPct).minus(d(prevPct)));
  return `${diff.gt(ZERO) ? "+" : ""}${diff.toFixed(2)} pp`;
}

function buildCapabilityChecklist(flags: {
  geminiKeyConfigured: boolean;
  geminiModelConfigured: boolean;
  sessionSigningConfigured: boolean;
  ipHashSaltConfigured: boolean;
  supabaseAdminConfigured: boolean;
  missingKeyNames: readonly string[];
}): AnalystCapabilityChecklistItem[] {
  const envReady =
    flags.geminiKeyConfigured &&
    flags.geminiModelConfigured &&
    flags.sessionSigningConfigured &&
    flags.ipHashSaltConfigured &&
    flags.supabaseAdminConfigured;

  return [
    {
      id: "cap-db-schema",
      component: "PostgreSQL AI Sessions, Provenance & Rate-Limit RPC",
      layer: "database",
      status: "ready",
      detail:
        "Protected session, message, atomic turn-persistence, tool-call audit, and multi-window rate-limit tables deployed with server-only RLS.",
    },
    {
      id: "cap-finance-tools",
      component: "10 Deterministic Finance & BI Tool Adapters",
      layer: "finance",
      status: "ready",
      detail:
        "Zod-validated, read-only P&L, comparison, sales, product profitability, inventory health, marketing, campaign contribution, and risk engines provide live verified metrics.",
    },
    {
      id: "cap-orchestrator",
      component: "Live Gemini Synthesis Service",
      layer: "backend_ai",
      status: "ready",
      detail:
        "Server-side @google/genai bounded multi-round orchestrator, fallback policy, and numeric fidelity guard deployed.",
    },
    {
      id: "cap-api-routes",
      component: "Chat & Contextual Explanation API Routes",
      layer: "backend_ai",
      status: "ready",
      detail:
        "Server endpoints (/api/ai/chat, /api/ai/history, /api/ai/explain), HMAC-signed anonymous cookies, and server-owned PostgreSQL conversation hydration active.",
    },
    {
      id: "cap-env",
      component: "Server AI Model & Secret Configuration",
      layer: "env_config",
      status: envReady ? "ready" : "missing",
      detail: envReady
        ? "Server-only Gemini API key, configurable model, and session/IP signing credentials verified."
        : `Server AI credentials not yet populated (${flags.missingKeyNames.join(", ") || "AI secrets"}). Guided Brief Mode remains available without fake AI responses.`,
    },
  ];
}

function buildDomainBriefs(input: {
  overview: BusinessOverviewReport | null;
  pnlReport?: ProfitAndLossReport | null;
  inventoryReport?: ProductInventoryReport | null;
  marketingReport?: MarketingAnalyticsReport | null;
  salesReport?: SalesAnalyticsReport | null;
}): Partial<Record<AnalystTopicKey, AnalystDomainEvidencePack>> {
  const { overview, pnlReport, inventoryReport, marketingReport, salesReport } = input;
  if (!overview) return {};

  const windowStr = `${overview.period.startDate} to ${overview.period.endDate}`;
  const hasComp =
    overview.period.comparison.mode !== "none" &&
    overview.period.comparison.available;
  const briefs: Partial<Record<AnalystTopicKey, AnalystDomainEvidencePack>> = {};

  // 1. Profitability & Operating P&L
  const summary = pnlReport?.summary;
  const netSalesFmt = formatNGN(overview.kpis.netMerchandiseSales.current);
  const gpFmt = formatNGN(overview.kpis.merchandiseGrossProfit.current);
  const ebitFmt = formatNGN(overview.kpis.operatingProfitEbit.current);
  const npatFmt = formatNGN(overview.kpis.netProfitAfterTax.current);

  briefs.profitability = {
    topic: "profitability",
    topicTitle: "Operating Profit & Loss Summary",
    directSummary: `For ${windowStr}, MONARCH MENSWEAR recorded ${netSalesFmt} in Net Merchandise Sales, ${gpFmt} in Merchandise Gross Profit (${overview.kpis.merchandiseGrossMarginPct.currentPct}%), ${ebitFmt} in Operating Profit (EBIT), and ${npatFmt} in Net Profit After Tax (${overview.kpis.netMarginPct.currentPct}% net margin after illustrative tax).`,
    preferredVisual: "table",
    toolNames: ["get_profit_and_loss", "get_dataset_context"],
    targetRoute: "/reports",
    targetLabel: "Open Operating P&L",
    periodWindow: windowStr,
    metrics: [
      {
        label: "Net Merch. Sales",
        value: overview.kpis.netMerchandiseSales.current,
        kind: "money",
        deltaPct: hasComp ? overview.kpis.netMerchandiseSales.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: `Gross Profit (${overview.kpis.merchandiseGrossMarginPct.currentPct}%)`,
        value: overview.kpis.merchandiseGrossProfit.current,
        kind: "money",
        deltaPct: hasComp ? overview.kpis.merchandiseGrossProfit.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: `EBIT (${overview.kpis.operatingMarginPct.currentPct}%)`,
        value: overview.kpis.operatingProfitEbit.current,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: hasComp ? overview.kpis.operatingProfitEbit.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: `Net Profit (${overview.kpis.netMarginPct.currentPct}%)`,
        value: overview.kpis.netProfitAfterTax.current,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: hasComp ? overview.kpis.netProfitAfterTax.deltaPct : null,
        positiveIsGood: true,
      },
    ],
    table: summary
      ? {
          title: "Operating P&L Summary (NGN, Ex-VAT)",
          columns: [
            { label: "Statement Line" },
            { label: "Amount (NGN)", numeric: true },
            { label: "Basis", numeric: true },
          ],
          rows: [
            [
              { text: "Gross Merchandise Sales" },
              { text: summary.grossMerchandiseSales, money: summary.grossMerchandiseSales },
              { text: "Ex-VAT" },
            ],
            [
              { text: "Discounts & Returns" },
              {
                text: toMoneyString(
                  d(summary.discounts).plus(d(summary.merchandiseReturnsAndRefunds)).negated()
                ),
                money: toMoneyString(
                  d(summary.discounts).plus(d(summary.merchandiseReturnsAndRefunds)).negated()
                ),
                emphasizeNegative: true,
              },
              { text: `${summary.refundCount} refunds` },
            ],
            [
              { text: "COGS (Historical MWAC)" },
              {
                text: toMoneyString(d(summary.cogs).negated()),
                money: toMoneyString(d(summary.cogs).negated()),
                emphasizeNegative: true,
              },
              { text: "At sale cost" },
            ],
            [
              { text: "Delivery Fee Income" },
              { text: summary.deliveryFeeIncome, money: summary.deliveryFeeIncome },
              { text: "Above EBIT" },
            ],
            [
              { text: "Operating Expenses" },
              {
                text: toMoneyString(d(summary.operatingExpenses.totalOperatingExpenses).negated()),
                money: toMoneyString(d(summary.operatingExpenses.totalOperatingExpenses).negated()),
                emphasizeNegative: true,
              },
              { text: "7 categories" },
            ],
            [
              { text: "Illustrative Tax Provisions" },
              {
                text: toMoneyString(d(summary.illustrativeTaxProvisions).negated()),
                money: toMoneyString(d(summary.illustrativeTaxProvisions).negated()),
                emphasizeNegative: true,
              },
              { text: summary.taxBreakdownByRegime.map((s) => s.regimeCode).join(" + ") || "Effective" },
            ],
            [
              { text: "Net Profit After Tax" },
              {
                text: summary.netProfitAfterTax,
                money: summary.netProfitAfterTax,
                emphasizeNegative: true,
              },
              { text: `${summary.netMarginPct}% margin` },
            ],
          ],
        }
      : undefined,
    chart: {
      title: "Earnings Tiers (NGN)",
      tone: "profit",
      valueFormat: "currency",
      seriesLabel: "Amount",
      points: [
        {
          label: "Net Sales",
          value: d(overview.kpis.netMerchandiseSales.current).toNumber(),
          exactDisplay: overview.kpis.netMerchandiseSales.current,
        },
        {
          label: "Gross Profit",
          value: d(overview.kpis.merchandiseGrossProfit.current).toNumber(),
          exactDisplay: overview.kpis.merchandiseGrossProfit.current,
          negative: d(overview.kpis.merchandiseGrossProfit.current).lt(ZERO),
        },
        {
          label: "EBIT",
          value: d(overview.kpis.operatingProfitEbit.current).toNumber(),
          exactDisplay: overview.kpis.operatingProfitEbit.current,
          negative: d(overview.kpis.operatingProfitEbit.current).lt(ZERO),
        },
        {
          label: "NPAT",
          value: d(overview.kpis.netProfitAfterTax.current).toNumber(),
          exactDisplay: overview.kpis.netProfitAfterTax.current,
          negative: d(overview.kpis.netProfitAfterTax.current).lt(ZERO),
        },
      ],
    },
    disclosures: [
      overview.disclosures.taxMethodology,
      overview.disclosures.vatMethodology,
    ],
    followUpPrompts: [
      "Why did our profit margin decline?",
      "Compare this month with the previous month.",
      "What are the biggest risks facing the business?",
    ],
  };

  // 2. Margin Decline & Expense Drivers
  const opexRows = summary
    ? [
        { short: "Payroll", label: "Payroll & Operations", amt: summary.operatingExpenses.payrollAndOperations },
        { short: "Marketing", label: "Marketing & Advertising", amt: summary.operatingExpenses.marketingAndAdvertising },
        { short: "Fulfillment", label: "Fulfillment & Courier", amt: summary.operatingExpenses.fulfillmentAndCourier },
        { short: "Gateway", label: "Payment Processing Fees", amt: summary.operatingExpenses.paymentProcessingFees },
        { short: "Rent", label: "Rent & Utilities", amt: summary.operatingExpenses.rentAndUtilities },
        { short: "Software", label: "Software & Platform", amt: summary.operatingExpenses.softwareAndPlatform },
        { short: "Write-offs", label: "Inventory Write-offs", amt: summary.operatingExpenses.inventoryWriteoffs },
      ].sort((a, b) => d(b.amt).cmp(d(a.amt)))
    : [];

  const ebitPp = fmtPpDelta(
    overview.kpis.operatingMarginPct.currentPct,
    overview.kpis.operatingMarginPct.previousPct
  );
  const netPp = fmtPpDelta(
    overview.kpis.netMarginPct.currentPct,
    overview.kpis.netMarginPct.previousPct
  );

  briefs.margin_decline = {
    topic: "margin_decline",
    topicTitle: "Margin Ratios & Expense Structure",
    directSummary: `Operating Margin (EBIT) stood at ${overview.kpis.operatingMarginPct.currentPct}%${ebitPp ? ` (${ebitPp} vs. baseline)` : ""} and Net Margin reached ${overview.kpis.netMarginPct.currentPct}%${netPp ? ` (${netPp})` : ""}${opexRows[0] ? `, with ${opexRows[0].label} (${formatNGN(opexRows[0].amt)}) representing the largest operating expense line` : ""}.`,
    preferredVisual: opexRows.length > 0 ? "chart" : "table",
    toolNames: ["get_profit_and_loss", "get_business_overview"],
    targetRoute: "/reports",
    targetLabel: "Inspect Cost Structure",
    periodWindow: windowStr,
    metrics: [
      {
        label: "Merch. Gross Margin",
        value: `${overview.kpis.merchandiseGrossMarginPct.currentPct}%`,
        kind: "pct",
        note:
          fmtPpDelta(
            overview.kpis.merchandiseGrossMarginPct.currentPct,
            overview.kpis.merchandiseGrossMarginPct.previousPct
          ) ?? "Merchandise-only basis",
      },
      {
        label: "Operating Margin",
        value: `${overview.kpis.operatingMarginPct.currentPct}%`,
        kind: "pct",
        note: ebitPp ?? "EBIT / Total Op. Revenue",
      },
      {
        label: "Net Profit Margin",
        value: `${overview.kpis.netMarginPct.currentPct}%`,
        kind: "pct",
        note: netPp ?? "NPAT / Total Op. Revenue",
      },
      {
        label: "Total Operating Exp.",
        value: summary ? summary.operatingExpenses.totalOperatingExpenses : "0.00",
        kind: summary ? "money" : "text",
        deltaPct:
          hasComp && pnlReport?.comparisonSummary && summary
            ? computeMetricDelta(
                summary.operatingExpenses.totalOperatingExpenses,
                pnlReport.comparisonSummary.operatingExpenses.totalOperatingExpenses
              ).deltaPct
            : null,
        positiveIsGood: false,
      },
    ],
    table:
      opexRows.length > 0 && summary
        ? {
            title: "Operating Expense Breakdown (Ex-VAT)",
            columns: [
              { label: "Category" },
              { label: "Amount (NGN)", numeric: true },
              { label: "OpEx Share", numeric: true },
            ],
            rows: opexRows.map((row) => [
              { text: row.label },
              { text: row.amt, money: row.amt },
              {
                text: `${
                  d(summary.operatingExpenses.totalOperatingExpenses).gt(ZERO)
                    ? round2(
                        d(row.amt)
                          .mul(100)
                          .div(d(summary.operatingExpenses.totalOperatingExpenses))
                      ).toFixed(2)
                    : "0.00"
                }%`,
              },
            ]),
          }
        : undefined,
    chart:
      opexRows.length > 0
        ? {
            title: "Top Operating Expense Drivers (NGN)",
            tone: "cost",
            valueFormat: "currency",
            seriesLabel: "Expense",
            points: opexRows.slice(0, 5).map((r) => ({
              label: r.short,
              fullLabel: r.label,
              value: d(r.amt).toNumber(),
              exactDisplay: r.amt,
            })),
          }
        : undefined,
    disclosures: [
      "Merchandise Gross Margin excludes Delivery Fee Income; Operating Margin uses Total Operating Revenue (Net Merchandise Sales + Delivery Fee Income).",
      "Refund deductions follow refund transaction date (WAT), which can sharpen month-over-month margin shifts when prior-month orders refund in the current period.",
    ],
    followUpPrompts: [
      "How much profit did we make last month?",
      "Which marketing campaigns performed best?",
      "What are the biggest risks facing the business?",
    ],
  };

  // 3. Period Comparison (PoP / YoY)
  const prevSummary = pnlReport?.comparisonSummary ?? null;
  briefs.period_comparison = {
    topic: "period_comparison",
    topicTitle: `Period Comparison (${overview.period.comparison.label})`,
    directSummary: hasComp && summary && prevSummary
      ? `Across ${windowStr} vs. ${overview.period.comparison.startDate} to ${overview.period.comparison.endDate}, Net Merchandise Sales changed by ${overview.kpis.netMerchandiseSales.deltaPct ?? "0.00"}% (${netSalesFmt}) across ${overview.kpis.totalOrders.current.toLocaleString("en-NG")} orders, while EBIT moved by ${overview.kpis.operatingProfitEbit.deltaPct ?? "0.00"}% (${ebitFmt}).`
      : `For ${windowStr}, MONARCH recorded ${netSalesFmt} across ${overview.kpis.totalOrders.current.toLocaleString("en-NG")} orders with ${ebitFmt} EBIT. No prior comparison baseline is active for this selection.`,
    preferredVisual: "table",
    toolNames: ["compare_reporting_periods", "get_business_overview"],
    targetRoute: "/dashboard",
    targetLabel: "Open Business Overview",
    periodWindow: windowStr,
    metrics: [
      {
        label: "Net Merch. Sales",
        value: overview.kpis.netMerchandiseSales.current,
        kind: "money",
        deltaPct: hasComp ? overview.kpis.netMerchandiseSales.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: "Total Orders",
        value: overview.kpis.totalOrders.current.toLocaleString("en-NG"),
        kind: "count",
        deltaPct: hasComp ? overview.kpis.totalOrders.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: "Net AOV",
        value: overview.kpis.netAov.current,
        kind: "money",
        deltaPct: hasComp ? overview.kpis.netAov.deltaPct : null,
        positiveIsGood: true,
      },
      {
        label: "Operating Profit (EBIT)",
        value: overview.kpis.operatingProfitEbit.current,
        kind: "money",
        emphasizeNegative: true,
        deltaPct: hasComp ? overview.kpis.operatingProfitEbit.deltaPct : null,
        positiveIsGood: true,
      },
    ],
    table:
      hasComp && summary && prevSummary
        ? {
            title: `Current vs. Baseline (${overview.period.comparison.startDate}–${overview.period.comparison.endDate})`,
            columns: [
              { label: "Metric" },
              { label: "Current (NGN)", numeric: true },
              { label: "Baseline (NGN)", numeric: true },
              { label: "Change", numeric: true },
            ],
            rows: [
              [
                { text: "Net Merch. Sales" },
                { text: summary.netMerchandiseSales, money: summary.netMerchandiseSales },
                { text: prevSummary.netMerchandiseSales, money: prevSummary.netMerchandiseSales },
                { text: overview.kpis.netMerchandiseSales.deltaPct ? `${overview.kpis.netMerchandiseSales.deltaPct}%` : "—" },
              ],
              [
                { text: "Merch. Gross Profit" },
                { text: summary.merchandiseGrossProfit, money: summary.merchandiseGrossProfit },
                { text: prevSummary.merchandiseGrossProfit, money: prevSummary.merchandiseGrossProfit },
                { text: overview.kpis.merchandiseGrossProfit.deltaPct ? `${overview.kpis.merchandiseGrossProfit.deltaPct}%` : "—" },
              ],
              [
                { text: "Operating Expenses" },
                { text: summary.operatingExpenses.totalOperatingExpenses, money: summary.operatingExpenses.totalOperatingExpenses },
                { text: prevSummary.operatingExpenses.totalOperatingExpenses, money: prevSummary.operatingExpenses.totalOperatingExpenses },
                {
                  text: (() => {
                    const dPct = computeMetricDelta(
                      summary.operatingExpenses.totalOperatingExpenses,
                      prevSummary.operatingExpenses.totalOperatingExpenses
                    ).deltaPct;
                    return dPct ? `${dPct}%` : "—";
                  })(),
                },
              ],
              [
                { text: "Operating Profit (EBIT)" },
                { text: summary.operatingProfitEbit, money: summary.operatingProfitEbit, emphasizeNegative: true },
                { text: prevSummary.operatingProfitEbit, money: prevSummary.operatingProfitEbit, emphasizeNegative: true },
                { text: overview.kpis.operatingProfitEbit.deltaPct ? `${overview.kpis.operatingProfitEbit.deltaPct}%` : "—" },
              ],
              [
                { text: "Net Profit After Tax" },
                { text: summary.netProfitAfterTax, money: summary.netProfitAfterTax, emphasizeNegative: true },
                { text: prevSummary.netProfitAfterTax, money: prevSummary.netProfitAfterTax, emphasizeNegative: true },
                { text: overview.kpis.netProfitAfterTax.deltaPct ? `${overview.kpis.netProfitAfterTax.deltaPct}%` : "—" },
              ],
            ],
          }
        : undefined,
    disclosures: [
      hasComp
        ? `Comparison evaluates ${overview.period.comparison.startDate} to ${overview.period.comparison.endDate} under identical P&L logic.`
        : overview.period.comparison.unavailableReason ??
          "Select Previous Period or Previous Year above to compare against a baseline window.",
    ],
    followUpPrompts: [
      "Why did our profit margin decline?",
      "Which marketing campaigns performed best?",
      "How much profit did we make last month?",
    ],
  };

  // 4. Products Generating Highest Gross Profit
  if (inventoryReport) {
    const topProfitVariants = [...inventoryReport.variants]
      .filter((v) => v.unitsSold > 0 || !d(v.merchandiseGrossProfit).isZero())
      .sort(
        (a, b) =>
          d(b.merchandiseGrossProfit).cmp(d(a.merchandiseGrossProfit)) ||
          b.unitsSold - a.unitsSold
      )
      .slice(0, 6);

    const topProduct = topProfitVariants[0];
    const totalInventoryGrossProfit = inventoryReport.totals.merchandiseGrossProfit;

    briefs.products_gross_profit = {
      topic: "products_gross_profit",
      topicTitle: "Top Products by Merchandise Gross Profit",
      directSummary: topProduct
        ? `Across ${windowStr}, catalog Merchandise Gross Profit totaled ${formatNGN(totalInventoryGrossProfit)} across ${inventoryReport.totals.totalUnitsSold.toLocaleString("en-NG")} units sold. The highest-earning SKU was ${topProduct.productName} (${topProduct.size}/${topProduct.color}), generating ${formatNGN(topProduct.merchandiseGrossProfit)} at a ${topProduct.merchandiseGrossMarginPct}% margin.`
        : `No sold product gross profit was recorded in ${windowStr}.`,
      preferredVisual: "table",
      toolNames: ["get_product_profitability"],
      targetRoute: "/inventory",
      targetLabel: "Open Inventory & Product Intelligence",
      periodWindow: windowStr,
      metrics: [
        {
          label: "Top Variant",
          value: topProduct ? `${topProduct.productName} (${topProduct.size}/${topProduct.color})` : "No sales",
          kind: "text",
          note: topProduct ? topProduct.sku : undefined,
        },
        {
          label: "Top Variant GP",
          value: topProduct ? topProduct.merchandiseGrossProfit : "0.00",
          kind: "money",
          note: topProduct ? `${topProduct.merchandiseGrossMarginPct}% margin` : undefined,
        },
        {
          label: "Catalog Gross Profit",
          value: totalInventoryGrossProfit,
          kind: "money",
        },
        {
          label: "Units Sold",
          value: inventoryReport.totals.totalUnitsSold.toLocaleString("en-NG"),
          kind: "count",
        },
      ],
      table: {
        title: "Top 6 Variants by Gross Profit (MWAC)",
        columns: [
          { label: "Variant (SKU)" },
          { label: "Units", numeric: true },
          { label: "Gross Profit (NGN)", numeric: true },
          { label: "Margin", numeric: true },
        ],
        rows: topProfitVariants.map((v) => [
          { text: `${v.productName} · ${v.size}/${v.color}` },
          { text: v.unitsSold.toLocaleString("en-NG") },
          {
            text: v.merchandiseGrossProfit,
            money: v.merchandiseGrossProfit,
            emphasizeNegative: true,
          },
          { text: `${v.merchandiseGrossMarginPct}%` },
        ]),
      },
      chart:
        topProfitVariants.length > 0
          ? {
              title: "Top SKU Gross Profit (NGN)",
              tone: "profit",
              valueFormat: "currency",
              seriesLabel: "Gross Profit",
              points: topProfitVariants.slice(0, 5).map((v) => ({
                label: v.sku.replace(/^MNR-/, ""),
                fullLabel: `${v.productName} (${v.sku})`,
                value: d(v.merchandiseGrossProfit).toNumber(),
                exactDisplay: v.merchandiseGrossProfit,
              })),
            }
          : undefined,
      disclosures: [
        "Product gross profit uses historical unit_cost_snapshot at sale under Moving Weighted Average Cost (MWAC), net of restocked COGS reversals.",
      ],
      followUpPrompts: [
        "Which products are at risk of running out of stock?",
        "What are the biggest risks facing the business?",
        "Why did our profit margin decline?",
      ],
    };

    // 5. Stockout & Reorder Risks
    const oosVariants = inventoryReport.outOfStockPrioritized;
    const lowVariants = inventoryReport.variants
      .filter((v) => v.alerts.includes("LOW_STOCK"))
      .sort(
        (a, b) =>
          a.onHandQty - b.onHandQty ||
          b.trailing30dUnitsSold - a.trailing30dUnitsSold
      );
    const combinedAtRisk = [...oosVariants, ...lowVariants].slice(0, 7);
    const oosCount = inventoryReport.totals.alertCounts.OUT_OF_STOCK;
    const lowCount = inventoryReport.totals.alertCounts.LOW_STOCK;

    briefs.stockout_risk = {
      topic: "stockout_risk",
      topicTitle: `Inventory Replenishment & Stockout Risk (${inventoryReport.period.endDate})`,
      directSummary: `As of ${inventoryReport.period.endDate}, ${oosCount} variant${oosCount === 1 ? " is" : "s are"} out of stock (0 sellable units) and ${lowCount} variant${lowCount === 1 ? " is" : "s are"} at or below reorder point, against ${formatNGN(inventoryReport.totals.totalInventoryValuation)} in total MWAC inventory valuation.`,
      preferredVisual: "table",
      toolNames: ["get_inventory_health", "get_risk_signals"],
      targetRoute: "/inventory#stock-alerts",
      targetLabel: "Inspect Stockout Alerts",
      periodWindow: windowStr,
      metrics: [
        {
          label: "Out of Stock",
          value: oosCount.toLocaleString("en-NG"),
          kind: "count",
        },
        {
          label: "Low Stock",
          value: lowCount.toLocaleString("en-NG"),
          kind: "count",
        },
        {
          label: "Slow-Moving SKUs",
          value: inventoryReport.totals.alertCounts.SLOW_MOVING.toLocaleString("en-NG"),
          kind: "count",
        },
        {
          label: "Inventory Value (MWAC)",
          value: inventoryReport.totals.totalInventoryValuation,
          kind: "money",
        },
      ],
      table: {
        title: "Out-of-Stock & Low-Stock Queue",
        columns: [
          { label: "Variant" },
          { label: "Status" },
          { label: "On Hand", numeric: true },
          { label: "Days Cover", numeric: true },
        ],
        rows: combinedAtRisk.map((v) => [
          { text: `${v.productName} · ${v.size}/${v.color}` },
          {
            text: v.onHandQty === 0 ? "Out of Stock" : "Low Stock",
            badgeVariant: v.onHandQty === 0 ? "negative" : "warning",
          },
          { text: `${v.onHandQty} / ${v.reorderPoint}` },
          {
            text:
              v.daysOfInventoryCover !== null
                ? `${v.daysOfInventoryCover}d`
                : v.onHandQty === 0
                  ? "0d"
                  : "No 30d demand",
          },
        ]),
      },
      disclosures: [inventoryReport.velocityAssumptionsDisclosure],
      followUpPrompts: [
        "Which products generated the most gross profit?",
        "What are the biggest risks facing the business?",
        "How much profit did we make last month?",
      ],
    };
  }

  // 6. Marketing Campaigns (Order-Cohort Attribution)
  if (marketingReport) {
    const rankedCampaigns = [...marketingReport.campaigns]
      .filter((c) => d(c.spendAmount).gt(ZERO) || c.attributedOrders > 0)
      .sort((a, b) =>
        d(b.cohortContributionAfterFees).cmp(d(a.cohortContributionAfterFees))
      )
      .slice(0, 6);

    const bestCampaign = rankedCampaigns[0];
    briefs.marketing_campaigns = {
      topic: "marketing_campaigns",
      topicTitle: "Paid Campaign Attribution (Order-Cohort)",
      directSummary: bestCampaign
        ? `During ${windowStr}, paid marketing spend totaled ${formatNGN(marketingReport.summary.totalPaidSpend)} at a ${marketingReport.summary.cohortPaidRoas ?? "N/A"}x Order-Cohort Paid ROAS and ${formatNGN(marketingReport.summary.cohortPaidContributionAfterFees)} post-fee contribution. Top contributor: ${bestCampaign.campaignName} (${bestCampaign.channelName}) with ${formatNGN(bestCampaign.cohortContributionAfterFees)} after COGS, spend, and payment fees.`
        : `No active campaign spend or attributed orders were recorded in ${windowStr}.`,
      preferredVisual: "table",
      toolNames: ["get_campaign_contribution", "get_marketing_performance"],
      targetRoute: "/marketing",
      targetLabel: "Open Marketing Attribution",
      periodWindow: windowStr,
      metrics: [
        {
          label: "Paid Ad Spend",
          value: marketingReport.summary.totalPaidSpend,
          kind: "money",
        },
        {
          label: "Paid ROAS (Cohort)",
          value: marketingReport.summary.cohortPaidRoas
            ? `${marketingReport.summary.cohortPaidRoas}x`
            : "N/A",
          kind: "text",
        },
        {
          label: "Blended ROAS",
          value: marketingReport.summary.cohortBlendedRoas
            ? `${marketingReport.summary.cohortBlendedRoas}x`
            : "N/A",
          kind: "text",
        },
        {
          label: "Contrib. After Fees",
          value: marketingReport.summary.cohortPaidContributionAfterFees,
          kind: "money",
          emphasizeNegative: true,
        },
      ],
      table: {
        title: "Campaigns Ranked by Post-Fee Contribution (Order-Cohort)",
        columns: [
          { label: "Campaign" },
          { label: "Spend (NGN)", numeric: true },
          { label: "ROAS", numeric: true },
          { label: "Contrib. After Fees", numeric: true },
        ],
        rows: rankedCampaigns.map((c) => [
          {
            text: `${c.campaignName} (${c.channelName})`,
          },
          { text: c.spendAmount, money: c.spendAmount },
          { text: c.cohortRoas !== null ? `${c.cohortRoas}x` : "N/A" },
          {
            text: c.cohortContributionAfterFees,
            money: c.cohortContributionAfterFees,
            emphasizeNegative: true,
          },
        ]),
      },
      chart:
        rankedCampaigns.length > 0
          ? {
              title: "Campaign Contribution After Fees (NGN)",
              tone: "profit",
              valueFormat: "currency",
              seriesLabel: "Contribution After Fees",
              points: rankedCampaigns.slice(0, 5).map((c) => ({
                label: c.campaignName.slice(0, 14),
                fullLabel: `${c.campaignName} (${c.channelName})`,
                value: d(c.cohortContributionAfterFees).toNumber(),
                exactDisplay: c.cohortContributionAfterFees,
                negative: d(c.cohortContributionAfterFees).lt(ZERO),
              })),
            }
          : undefined,
      disclosures: [
        marketingReport.attributionConventionNotice,
        marketingReport.cohortMethodologyDisclosure,
      ],
      followUpPrompts: [
        "What are the biggest risks facing the business?",
        "Why did our profit margin decline?",
        "How much profit did we make last month?",
      ],
    };
  }

  // 7. Business Risks & Attention Signals
  const highCount = overview.riskSignals.filter((r) => r.severity === "high").length;
  const medCount = overview.riskSignals.filter((r) => r.severity === "medium").length;
  briefs.business_risks = {
    topic: "business_risks",
    topicTitle: "Active Deterministic Business Risk Signals",
    directSummary:
      overview.riskSignals.length > 0
        ? `${overview.riskSignals.length} deterministic risk signals fired for ${windowStr} (${highCount} high-priority, ${medCount} watchlist), led by "${overview.riskSignals[0]!.title}" (${overview.riskSignals[0]!.affectedEntityLabel}).`
        : `No deterministic risk thresholds were breached during ${windowStr}.`,
    preferredVisual: "table",
    toolNames: ["get_risk_signals"],
    targetRoute: "/dashboard#risk-signals",
    targetLabel: "Review Risk Signals",
    periodWindow: windowStr,
    metrics: [
      {
        label: "High Severity",
        value: highCount.toString(),
        kind: "count",
      },
      {
        label: "Watchlist / Medium",
        value: medCount.toString(),
        kind: "count",
      },
      {
        label: "Info Memos",
        value: overview.riskSignals.filter((r) => r.severity === "info").length.toString(),
        kind: "count",
      },
      {
        label: "Total Signals",
        value: overview.riskSignals.length.toString(),
        kind: "count",
      },
    ],
    table:
      overview.riskSignals.length > 0
        ? {
            title: "Active Risk Signal Queue",
            columns: [
              { label: "Signal" },
              { label: "Severity" },
              { label: "Observed Metric" },
            ],
            rows: overview.riskSignals.slice(0, 7).map((sig) => [
              { text: `${sig.title} · ${sig.affectedEntityLabel}` },
              {
                text: sig.severity.toUpperCase(),
                badgeVariant:
                  sig.severity === "high"
                    ? "negative"
                    : sig.severity === "medium"
                      ? "warning"
                      : "info",
              },
              { text: `${sig.metricValue}` },
            ]),
          }
        : undefined,
    disclosures: [
      "Risk signals evaluate fixed threshold rules in src/lib/finance/risk-signals.ts against verified PostgreSQL reporting totals.",
    ],
    followUpPrompts: [
      "Which products are at risk of running out of stock?",
      "Which marketing campaigns performed best?",
      "Why did our profit margin decline?",
    ],
  };

  // 8. Sales Geography & Fulfillment Economics
  if (salesReport) {
    const topStates = salesReport.regionalBreakdown.slice(0, 6);
    const leadState = topStates[0];
    briefs.sales_geography = {
      topic: "sales_geography",
      topicTitle: "Nigerian State Sales & Courier Economics",
      directSummary: leadState
        ? `${leadState.shippingState} led state revenue in ${windowStr} with ${formatNGN(leadState.netMerchandiseSales)} across ${leadState.orderCount.toLocaleString("en-NG")} orders. Delivery Fee Income totaled ${formatNGN(salesReport.summary.deliveryFeeIncome)} against ${formatNGN(salesReport.summary.fulfillmentAndCourierExpense)} in courier expenses (${formatNGN(salesReport.summary.netDeliveryRecoveryOrSubsidy)} net recovery/subsidy).`
        : `No state-level sales activity was recorded in ${windowStr}.`,
      preferredVisual: "table",
      toolNames: ["get_sales_analytics"],
      targetRoute: "/sales",
      targetLabel: "Open Sales Analytics",
      periodWindow: windowStr,
      metrics: [
        {
          label: "Net Merch. Sales",
          value: salesReport.summary.netMerchandiseSales,
          kind: "money",
        },
        {
          label: "Delivery Fee Income",
          value: salesReport.summary.deliveryFeeIncome,
          kind: "money",
        },
        {
          label: "Courier Expense",
          value: salesReport.summary.fulfillmentAndCourierExpense,
          kind: "money",
        },
        {
          label: "Net Delivery / (Subsidy)",
          value: salesReport.summary.netDeliveryRecoveryOrSubsidy,
          kind: "money",
          emphasizeNegative: true,
        },
      ],
      table: {
        title: "Top Nigerian States by Net Sales",
        columns: [
          { label: "State" },
          { label: "Orders", numeric: true },
          { label: "Net Sales (NGN)", numeric: true },
          { label: "Delivery Inc.", numeric: true },
        ],
        rows: topStates.map((st) => [
          { text: st.shippingState },
          { text: st.orderCount.toLocaleString("en-NG") },
          { text: st.netMerchandiseSales, money: st.netMerchandiseSales },
          { text: st.deliveryFeeIncome, money: st.deliveryFeeIncome },
        ]),
      },
      disclosures: [salesReport.courierZoneComparison.note],
      followUpPrompts: [
        "How much profit did we make last month?",
        "Compare this month with the previous month.",
      ],
    };
  }

  // 9. General fallback brief
  briefs.general = {
    topic: "general",
    topicTitle: "Verified Business Snapshot",
    directSummary: `Showing the verified overview for ${windowStr}: ${netSalesFmt} Net Merchandise Sales, ${gpFmt} Merchandise Gross Profit, ${ebitFmt} EBIT, and ${npatFmt} illustrative NPAT across ${overview.kpis.totalOrders.current.toLocaleString("en-NG")} orders. Choose a specific topic below to drill deeper.`,
    preferredVisual: "chart",
    toolNames: ["get_business_overview", "get_dataset_context"],
    targetRoute: "/dashboard",
    targetLabel: "Open Business Overview",
    periodWindow: windowStr,
    metrics: briefs.profitability.metrics,
    chart: briefs.profitability.chart,
    disclosures: [overview.disclosures.taxMethodology],
    followUpPrompts: [
      "How much profit did we make last month?",
      "Which products generated the most gross profit?",
      "What are the biggest risks facing the business?",
    ],
  };

  return briefs;
}

export function composeAnalystPayload(input: {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  initialPrompt: string | null;
  initialThreads?: readonly AnalystPersistedThreadPayload[];
  serverTurnCount?: number;
  safeguards?: AnalystSafeguardsConfig;
  geminiRuntimeImplemented?: boolean;
  geminiKeyConfigured: boolean;
  geminiModelConfigured?: boolean;
  sessionSigningConfigured?: boolean;
  ipHashSaltConfigured?: boolean;
  supabaseAdminConfigured?: boolean;
  missingKeyNames?: readonly string[];
  overview: BusinessOverviewReport | null;
  pnlReport?: ProfitAndLossReport | null;
  inventoryReport?: ProductInventoryReport | null;
  marketingReport?: MarketingAnalyticsReport | null;
  salesReport?: SalesAnalyticsReport | null;
  snapshotError: string | null;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
}): AnalystWorkspaceData {
  const geminiModelConfigured = input.geminiModelConfigured ?? false;
  const sessionSigningConfigured = input.sessionSigningConfigured ?? false;
  const ipHashSaltConfigured = input.ipHashSaltConfigured ?? false;
  const supabaseAdminConfigured = input.supabaseAdminConfigured ?? false;
  const geminiRuntimeImplemented =
    input.geminiRuntimeImplemented ??
    Boolean(
      input.geminiKeyConfigured &&
        geminiModelConfigured &&
        sessionSigningConfigured &&
        ipHashSaltConfigured &&
        supabaseAdminConfigured
    );

  const missingKeyNames =
    input.missingKeyNames ??
    [
      ...(!input.geminiKeyConfigured ? ["GEMINI_API_KEY"] : []),
      ...(!geminiModelConfigured ? ["GEMINI_MODEL"] : []),
      ...(!sessionSigningConfigured ? ["SESSION_SIGNING_SECRET"] : []),
      ...(!ipHashSaltConfigured ? ["IP_HASH_SALT"] : []),
    ];

  const domainBriefs = buildDomainBriefs({
    overview: input.overview,
    pnlReport: input.pnlReport,
    inventoryReport: input.inventoryReport,
    marketingReport: input.marketingReport,
    salesReport: input.salesReport,
  });

  return {
    metadata: input.metadata,
    params: input.params,
    initialPrompt: input.initialPrompt,
    initialThreads: input.initialThreads ?? [],
    serverTurnCount: input.serverTurnCount ?? 0,
    runtime: {
      geminiRuntimeImplemented,
      geminiKeyConfigured: input.geminiKeyConfigured,
      geminiModelConfigured,
      sessionSigningConfigured,
      ipHashSaltConfigured,
      chatEndpointPath: "/api/ai/chat",
      explainEndpointPath: "/api/ai/explain",
      standbyReason: geminiRuntimeImplemented
        ? "Live Gemini reasoning active: natural-language answers are synthesized from validated MONARCH BI tools and persisted server-side."
        : `Guided Brief Mode active: missing server AI configuration (${missingKeyNames.join(", ") || "AI credentials"}); live /api/ai/chat stays cleanly disabled rather than simulating AI responses.`,
      capabilityChecklist: buildCapabilityChecklist({
        geminiKeyConfigured: input.geminiKeyConfigured,
        geminiModelConfigured,
        sessionSigningConfigured,
        ipHashSaltConfigured,
        supabaseAdminConfigured,
        missingKeyNames,
      }),
    },
    safeguards: input.safeguards ?? ANALYST_SAFEGUARDS,
    tools: AUTHORIZED_ANALYST_TOOLS,
    suggestedQuestions: SUGGESTED_ANALYST_QUESTIONS,
    snapshotStatus: input.overview ? "ready" : "unavailable",
    snapshotError: input.snapshotError,
    overview: input.overview,
    domainBriefs,
    comparisonCapabilities: input.comparisonCapabilities,
  };
}

function toWorkspaceMetadata(context: DatasetContextInfo): WorkspaceMetadata {
  return {
    connected: true,
    businessName: context.businessName,
    currencyCode: context.currencyCode,
    timezone: context.timezone,
    earliestDate: context.earliestDate,
    asOfDate: context.asOfDate,
    seedVersion: context.seedVersion,
  };
}

export async function getAnalystWorkspaceData(
  rawSearchParams: RawSearchParams = {},
  rawSessionCookie: string | null = null
): Promise<AnalystWorkspaceData> {
  loadRuntimeEnv();
  const geminiKeyConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const geminiModelConfigured = Boolean(process.env.GEMINI_MODEL?.trim());
  const sessionSigningConfigured = hasSessionSigningSecret();
  const ipHashSaltConfigured = hasIpHashSalt();
  const supabaseAdminConfigured = hasSupabaseRestKeys();
  const missingKeyNames = getMissingAiServerEnvKeys();
  const liveReady =
    hasAiGeminiEnv() &&
    sessionSigningConfigured &&
    ipHashSaltConfigured &&
    supabaseAdminConfigured &&
    missingKeyNames.length === 0;
  const safeguards = getAiSafeguardConfig();
  const initialPrompt = takeFirstString(rawSearchParams.prompt)?.slice(
    0,
    safeguards.maxMessageChars
  ) ?? null;

  let metadata: WorkspaceMetadata = {
    connected: false,
    businessName: "MONARCH MENSWEAR",
    currencyCode: "NGN",
    timezone: "Africa/Lagos",
    earliestDate: null,
    asOfDate: null,
    seedVersion: null,
  };

  if (!hasPublicSupabaseEnv()) {
    const params = parseOverviewSearchParams(rawSearchParams);
    return composeAnalystPayload({
      metadata,
      params,
      initialPrompt,
      safeguards,
      geminiRuntimeImplemented: false,
      geminiKeyConfigured,
      geminiModelConfigured,
      sessionSigningConfigured,
      ipHashSaltConfigured,
      supabaseAdminConfigured,
      missingKeyNames,
      overview: null,
      snapshotError:
        "Supabase read-only public environment variables are not configured in this runtime.",
      comparisonCapabilities: {
        yoyAvailable: false,
        yoyUnavailableReason: "Unavailable without database context.",
      },
    });
  }

  try {
    const context = await fetchDatasetContext();
    metadata = toWorkspaceMetadata(context);
    const bounds = {
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    };
    const params = parseOverviewSearchParams(rawSearchParams, bounds);
    const yoyCheck = resolveReportingPeriod({
      preset: params.preset,
      startDate: params.startDate,
      endDate: params.endDate,
      granularity: params.granularity,
      compareMode: "yoy",
      bounds,
    }).comparison;
    const comparisonCapabilities = {
      yoyAvailable: yoyCheck.available,
      yoyUnavailableReason: yoyCheck.unavailableReason,
    };

    const [pnlReport, inventoryReport, marketingReport, salesReport] = await Promise.all([
      getProfitAndLossReport({
        preset: params.preset,
        startDate: params.startDate,
        endDate: params.endDate,
        granularity: params.granularity,
        compareMode: params.compareMode,
        context,
      }),
      getProductInventoryReport({
        preset: params.preset,
        startDate: params.startDate,
        endDate: params.endDate,
        context,
      }),
      getMarketingAnalyticsReport({
        preset: params.preset,
        startDate: params.startDate,
        endDate: params.endDate,
        context,
      }),
      getSalesAnalyticsReport({
        preset: params.preset,
        startDate: params.startDate,
        endDate: params.endDate,
        granularity: params.granularity,
        compareMode: params.compareMode,
        context,
      }),
    ]);

    let previousInventoryValuation: string | null = null;
    if (pnlReport.period.comparison.available && pnlReport.period.comparison.endDate) {
      const prevRows = await fetchInventoryValuationAsOf(pnlReport.period.comparison.endDate);
      previousInventoryValuation = toMoneyString(
        prevRows.reduce((sum, row) => sum.plus(d(row.inventory_value)), ZERO)
      );
    }

    const riskSignals = evaluateDeterministicRiskSignals({
      pnlReport,
      inventoryReport,
      marketingReport,
    });

    const overview = buildBusinessOverviewFromReports({
      pnlReport,
      inventoryReport,
      riskSignals,
      previousInventoryValuation,
    });

    let initialThreads: AnalystPersistedThreadPayload[] = [];
    let serverTurnCount = 0;

    if (rawSessionCookie && sessionSigningConfigured && supabaseAdminConfigured) {
      try {
        const verifiedSession = await lookupExistingServerSession({
          rawCookieValue: rawSessionCookie,
        });
        if (verifiedSession) {
          const loaded = await loadPersistedWorkspaceThreads({
            sessionId: verifiedSession.sessionId,
            serverTurnCount: verifiedSession.turnCount,
          });
          initialThreads = loaded.threads;
          serverTurnCount = loaded.serverTurnCount;
        }
      } catch {
        // Non-fatal: continue with fresh thread list if persisted history lookup fails
      }
    }

    return composeAnalystPayload({
      metadata,
      params,
      initialPrompt,
      initialThreads,
      serverTurnCount,
      safeguards,
      geminiRuntimeImplemented: liveReady,
      geminiKeyConfigured,
      geminiModelConfigured,
      sessionSigningConfigured,
      ipHashSaltConfigured,
      supabaseAdminConfigured,
      missingKeyNames,
      overview,
      pnlReport,
      inventoryReport,
      marketingReport,
      salesReport,
      snapshotError: null,
      comparisonCapabilities,
    });
  } catch (error) {
    console.error("Failed to retrieve MONARCH Analyst deterministic snapshot:", error);
    const params = parseOverviewSearchParams(rawSearchParams);
    return composeAnalystPayload({
      metadata,
      params,
      initialPrompt,
      safeguards,
      geminiRuntimeImplemented: liveReady,
      geminiKeyConfigured,
      geminiModelConfigured,
      sessionSigningConfigured,
      ipHashSaltConfigured,
      supabaseAdminConfigured,
      missingKeyNames,
      overview: null,
      snapshotError:
        "Unable to retrieve live deterministic ledger telemetry from Supabase right now. Authoritative figures will populate once database connectivity is restored.",
      comparisonCapabilities: {
        yoyAvailable: false,
        yoyUnavailableReason: "Unavailable while telemetry connection is offline.",
      },
    });
  }
}
