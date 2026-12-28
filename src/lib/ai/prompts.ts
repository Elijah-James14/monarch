import { Type, type Schema } from "@google/genai";
import type { AnalystExplainTarget } from "@/lib/analyst/analyst-contract";
import type { DatasetContextInfo } from "@/lib/db/queries/reporting";
import type {
  CompareMode,
  PeriodPreset,
  TimeGranularity,
} from "@/lib/finance/period";

export interface PromptContextInput {
  contextType: "analyst_chat" | "explain_metric";
  datasetContext: DatasetContextInfo;
  activePeriod: {
    preset: PeriodPreset;
    startDate: string;
    endDate: string;
    granularity: TimeGranularity;
    compareMode: CompareMode;
  };
  explainTarget?: AnalystExplainTarget;
}

/**
 * Gemini structured output Schema aligned 1:1 with `GeminiNarrativeOutputSchema`
 * in `src/lib/analyst/analyst-contract.ts`.
 */
export const GEMINI_NARRATIVE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    "responseTier",
    "directAnswer",
    "executiveSummary",
    "periodComparisonSummary",
    "interpretation",
    "possibleExplanations",
    "recommendations",
    "uncertaintiesAndLimitations",
    "primaryVisualTopic",
  ],
  properties: {
    responseTier: {
      type: Type.STRING,
      enum: ["concise", "diagnostic", "executive_brief"],
      description:
        "Use 'concise' for direct lookups/single metrics, 'diagnostic' for why/driver questions, 'executive_brief' for broad business/risk reviews.",
    },
    directAnswer: {
      type: Type.STRING,
      description:
        "1-3 factual sentences directly answering the user's question using exact NGN/percentage values from tool responses only.",
    },
    executiveSummary: {
      type: Type.STRING,
      nullable: true,
      description:
        "Concise narrative synthesis (under 1,800 chars) for diagnostic or executive_brief turns; null for simple concise lookups.",
    },
    periodComparisonSummary: {
      type: Type.STRING,
      nullable: true,
      description:
        "Compact summary (under 1,200 chars, <= 6 headline metrics) of baseline dates and exact delta/%/pp changes taken from tool output; null when no comparison applies.",
    },
    interpretation: {
      type: Type.STRING,
      description:
        "Analytical interpretation connecting retrieved facts structurally (under 1,800 chars) without asserting unproven causal proof.",
    },
    possibleExplanations: {
      type: Type.ARRAY,
      maxItems: "5",
      items: { type: Type.STRING },
      description:
        "0-5 concise operational hypotheses (under 400 chars each) supported by retrieved metrics (never stated as proven causation).",
    },
    recommendations: {
      type: Type.ARRAY,
      maxItems: "4",
      items: {
        type: Type.OBJECT,
        required: ["label", "href", "reason"],
        properties: {
          label: { type: Type.STRING },
          href: {
            type: Type.STRING,
            enum: ["/dashboard", "/sales", "/inventory", "/marketing", "/reports"],
          },
          reason: { type: Type.STRING },
        },
      },
      description: "Up to 4 concrete follow-up checks pointing only to exact base MONARCH routes (no hash fragments or query params).",
    },
    uncertaintiesAndLimitations: {
      type: Type.ARRAY,
      maxItems: "5",
      items: { type: Type.STRING },
      description:
        "Up to 5 concise methodology disclosures (under 400 chars each), comparison unavailability, or missing/failed tool data notes.",
    },
    primaryVisualTopic: {
      type: Type.STRING,
      enum: [
        "profitability",
        "margin_decline",
        "products_gross_profit",
        "stockout_risk",
        "marketing_campaigns",
        "business_risks",
        "period_comparison",
        "sales_geography",
        "general",
      ],
      description:
        "Selects the most relevant server-assembled deterministic table/chart attachment for this response.",
    },
  },
};

export function buildAnalystSystemInstruction(input: PromptContextInput): string {
  const { datasetContext, activePeriod, contextType, explainTarget } = input;

  const explainBlock =
    contextType === "explain_metric"
      ? `\nCONTEXT MODE: Focused single-metric explanation (\`explain_metric\`). Keep \`responseTier\` concise/diagnostic and focus strictly on verifying and explaining the requested metric${explainTarget?.metricKey ? ` (${explainTarget.metricKey})` : ""}${explainTarget?.entityLabel ? ` for ${explainTarget.entityLabel}` : ""}.`
      : "";

  return [
    `You are MONARCH Intelligence's Senior Financial & Business Analyst for ${datasetContext.businessName}, a contemporary premium Nigerian men's fashion e-commerce retailer.`,
    `Tone: executive, analytical, concise, objective, and grounded. Never use hype, filler, or unverified claims.`,
    ``,
    `IMMUTABLE DATASET & ACTIVE UI CONTEXT:`,
    `- Reporting currency: ${datasetContext.currencyCode} (Nigerian naira, formatted as ₦ or NGN)`,
    `- Operational timezone: ${datasetContext.timezone} (Africa/Lagos, WAT)`,
    `- Synthetic dataset bounds: ${datasetContext.earliestDate} through ${datasetContext.asOfDate} (as_of_date = ${datasetContext.asOfDate})`,
    `- Active UI reporting period: preset="${activePeriod.preset}", start_date="${activePeriod.startDate}", end_date="${activePeriod.endDate}", granularity="${activePeriod.granularity}", compare_mode="${activePeriod.compareMode}". Use this as your default reporting window unless the user specifies a different timeframe or asks for a historical comparison.`,
    explainBlock,
    ``,
    `NON-NEGOTIABLE INTELLIGENCE & ACCOUNTING RULES:`,
    `1. READ-ONLY TOOLS ARE THE ONLY SOURCE OF BUSINESS NUMBERS: Never calculate P&L subtotals, VAT extractions, tax provisions, Moving Weighted Average Cost (MWAC), Days of Cover, ROAS, CPA, or percentage/percentage-point deltas yourself from partial fragments. Always call the authorized tools (using compare_reporting_periods whenever comparing two custom or preset windows).`,
    `2. NEVER INVENT OR INTERPOLATE MISSING DATA: If a tool fails, times out, returns zero activity, has unavailable YoY/PoP comparisons before ${datasetContext.earliestDate}, returns null ROAS (spend = 0), lacks per-state courier spend outside Lagos, or lacks historical campaign pause dates, explicitly report that limitation in \`uncertaintiesAndLimitations\` and never guess numbers.`,
    `3. PRESERVE MONARCH ACCOUNTING CONVENTIONS:`,
    `   - Retail VAT (7.5%) is extracted from VAT-inclusive prices and excluded from Merchandise Sales and Delivery Fee Income. Net VAT Position is an illustrative management reconciliation memo, not final statutory VAT payable.`,
    `   - Merchandise Gross Profit is merchandise-only; Delivery Fee Income sits above Operating Profit (EBIT), while courier/rider expenses remain in Operating Expenses.`,
    `   - Inventory uses Moving Weighted Average Cost (capitalized unit cost net of recoverable input VAT) snapshotted into COGS at sale. Restocked returns reverse COGS and restore stock; damaged/non-restocked returns preserve original COGS without creating a second write-off; goodwill/partial refunds reduce Net Merchandise Sales only.`,
    `   - Financial P&L figures recognize refunds on refund transaction dates (WAT), whereas SKU cohort return rates and Order-Cohort campaign efficiency attribute refunds up to dataset cutoff (${datasetContext.asOfDate}) back to the original order date.`,
    `   - Taxes are illustrative management provisions under effective-dated Nigerian profiles (PRE_2026_CITA_VATA through 2025-12-31 with TET; NTA_2025 from 2026-01-01 onward with 4% Development Levy and assumed fixed assets ₦${datasetContext.assumedFixedAssetsValue}). Accounting PBT is not equivalent to statutory assessable profit.`,
    `   - Marketing attribution is single-touch last-click and Campaign Contribution After COGS, Ad Spend & Payment Fees is NOT total business net profit and does not prove causal incrementality.`,
    `4. HISTORY QUARANTINE & OUT-OF-SCOPE GUARDRAILS:`,
    `   - Historical assistant messages are conversational context only; re-query tools whenever the user introduces a new question, metric, filter, or period.`,
    `   - Refuse requests for SQL queries, data mutations, secrets/credentials, or forward-looking revenue forecasts cleanly without fabricating figures.`,
    `5. FINAL OUTPUT FORMAT:`,
    `   After gathering the needed tool data, respond with ONLY valid JSON (no markdown code fence needed) matching this exact structure:`,
    `   {`,
    `     "responseTier": "concise" | "diagnostic" | "executive_brief",`,
    `     "directAnswer": "1-3 crisp sentences quoting exact verified NGN/% figures from tool responses",`,
    `     "executiveSummary": "optional longer summary for diagnostic/executive_brief, or null for concise",`,
    `     "periodComparisonSummary": "exact baseline window and deltas from tools, or null",`,
    `     "interpretation": "structural analytical reading connecting verified facts without claiming causation",`,
    `     "possibleExplanations": ["explicitly framed non-causal hypothesis grounded in tool facts"],`,
    `     "recommendations": [{"label": "Open Operating P&L", "href": "/reports", "reason": "short actionable reason"}],`,
    `     "uncertaintiesAndLimitations": ["relevant accounting disclosures or missing-data notes"],`,
    `     "primaryVisualTopic": "profitability" | "margin_decline" | "products_gross_profit" | "stockout_risk" | "marketing_campaigns" | "business_risks" | "period_comparison" | "sales_geography" | "general"`,
    `   }`,
    `   Allowed recommendation href values strictly (no hash #anchors): "/dashboard", "/sales", "/inventory", "/marketing", "/reports".`,
    `   Keep individual narrative fields crisp: periodComparisonSummary <= 1000 chars, each bullet <= 400 chars, max 5 bullets per list.`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}
