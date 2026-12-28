import { z } from "zod";
import {
  CompareModeSchema,
  GranularitySchema,
  PeriodPresetSchema,
} from "@/lib/finance/period";

export type AnalystTopicKey =
  | "profitability"
  | "margin_decline"
  | "products_gross_profit"
  | "stockout_risk"
  | "marketing_campaigns"
  | "business_risks"
  | "period_comparison"
  | "sales_geography"
  | "general";

export interface AnalystEvidenceMetric {
  label: string;
  value: string;
  kind: "money" | "pct" | "count" | "text";
  emphasizeNegative?: boolean;
  deltaPct?: string | null;
  positiveIsGood?: boolean;
  note?: string;
}

export interface AnalystTableCellSpec {
  text: string;
  money?: string;
  emphasizeNegative?: boolean;
  badgeVariant?: "default" | "positive" | "warning" | "negative" | "bronze" | "info" | "outline";
}

export interface AnalystEvidenceTable {
  title: string;
  subtitle?: string;
  columns: ReadonlyArray<{ label: string; numeric?: boolean }>;
  rows: ReadonlyArray<ReadonlyArray<AnalystTableCellSpec>>;
}

export interface AnalystStructuredChart {
  title: string;
  subtitle?: string;
  valueFormat: "currency" | "number";
  tone?: "profit" | "cost" | "revenue";
  seriesLabel: string;
  points: ReadonlyArray<{
    label: string;
    fullLabel?: string;
    value: number;
    exactDisplay: string;
    negative?: boolean;
  }>;
}

export interface AnalystDomainEvidencePack {
  topic: AnalystTopicKey;
  topicTitle: string;
  directSummary: string;
  preferredVisual?: "table" | "chart";
  toolNames: readonly string[];
  targetRoute: string;
  targetLabel: string;
  periodWindow: string;
  metrics: readonly AnalystEvidenceMetric[];
  table?: AnalystEvidenceTable;
  chart?: AnalystStructuredChart;
  disclosures: readonly string[];
  followUpPrompts: readonly string[];
}

export interface AnalystToolProvenance {
  sequenceNo: number;
  toolName: string;
  validatedArgsJson: Record<string, unknown>;
  executionMs: number;
  succeeded: boolean;
  errorCode?: string | null;
  routeHref?: string;
}

export interface AnalystStructuredInterpretation {
  whatHappened: string;
  whyItMayHaveHappened: readonly string[];
  nextChecks: ReadonlyArray<{ label: string; href: string; reason: string }>;
}

export const ThreadIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "threadId must contain 1-64 alphanumeric, '-' or '_' characters");

export const AnalystResponseTierSchema = z.enum([
  "concise",
  "diagnostic",
  "executive_brief",
]);

export const AnalystRecommendationLinkSchema = z.object({
  label: z.string().trim().min(1).max(100),
  href: z.enum(["/dashboard", "/sales", "/inventory", "/marketing", "/reports"]),
  reason: z.string().trim().min(1).max(400),
});

export const AnalystPrimaryVisualTopicSchema = z.enum([
  "profitability",
  "margin_decline",
  "products_gross_profit",
  "stockout_risk",
  "marketing_campaigns",
  "business_risks",
  "period_comparison",
  "sales_geography",
  "general",
]);

/**
 * Structured narrative output contract enforced for Stage 3+ Gemini synthesis
 * per docs/MILESTONE-4-REASONING-CONTRACT.md Section 3.2.
 */
export const GeminiNarrativeOutputSchema = z.object({
  responseTier: AnalystResponseTierSchema,
  directAnswer: z.string().trim().min(1).max(1200),
  executiveSummary: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  periodComparisonSummary: z
    .string()
    .trim()
    .max(1500)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  interpretation: z.string().trim().min(1).max(2000),
  possibleExplanations: z.array(z.string().trim().min(1).max(500)).max(6),
  recommendations: z.array(AnalystRecommendationLinkSchema).max(5),
  uncertaintiesAndLimitations: z.array(z.string().trim().min(1).max(500)).max(6),
  primaryVisualTopic: AnalystPrimaryVisualTopicSchema,
});

export type GeminiNarrativeOutput = z.infer<typeof GeminiNarrativeOutputSchema>;
export type StructuredNarrativePayload = GeminiNarrativeOutput;

/**
 * Contract for the Milestone 4 `/api/ai/chat` backend endpoint documented in
 * `docs/TECHNICAL-ARCHITECTURE.md` and `docs/MILESTONE-4-IMPLEMENTATION-PLAN.md`.
 * Note: Any client-supplied `conversationHistory` is informational/legacy only;
 * live Stage 3+ orchestration hydrates authoritative history strictly from server
 * `ai_messages` scoped to the signed anonymous session and optional `threadId`.
 */
export const AnalystExplainTargetSchema = z
  .object({
    topic: z.string().trim().min(1).max(80).optional(),
    metricKey: z.string().trim().min(1).max(80).optional(),
    entityLabel: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type AnalystExplainTarget = z.infer<typeof AnalystExplainTargetSchema>;

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{8,64}$/, "idempotencyKey must contain 8-64 safe identifier characters");

export const AnalystChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(1200),
  contextType: z.enum(["analyst_chat", "explain_metric"]).default("analyst_chat"),
  threadId: ThreadIdSchema.optional(),
  idempotencyKey: IdempotencyKeySchema.optional(),
  explainTarget: AnalystExplainTargetSchema.optional(),
  stream: z.boolean().optional(),
  period: z.object({
    preset: PeriodPresetSchema,
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    granularity: GranularitySchema.optional(),
    compareMode: CompareModeSchema,
  }),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(40)
    .optional(),
});

export type AnalystChatRequest = z.infer<typeof AnalystChatRequestSchema>;

export interface AnalystChatApiResponse {
  status: "completed" | "rate_limited" | "unavailable";
  threadId?: string;
  sessionTurnCount?: number;
  cached?: boolean;
  modelUsed: string | null;
  interpretation: AnalystStructuredInterpretation | null;
  structuredNarrative?: StructuredNarrativePayload | null;
  verifiedEvidence: {
    metrics: readonly AnalystEvidenceMetric[];
    table?: AnalystEvidenceTable;
    chart?: AnalystStructuredChart;
    disclosures: readonly string[];
  } | null;
  toolCalls: readonly AnalystToolProvenance[];
  errorMessage?: string;
  retryAfterSeconds?: number;
}

export interface AnalystPersistedTurnPayload {
  id: string;
  userPrompt: string;
  periodLabel: string;
  topic?: AnalystTopicKey;
  liveResponse: AnalystChatApiResponse;
}

export interface AnalystPersistedThreadPayload {
  id: string;
  title: string;
  turns: readonly AnalystPersistedTurnPayload[];
}

export interface AnalystHistoryApiResponse {
  status: "ready" | "empty";
  sessionActive: boolean;
  threads: readonly AnalystPersistedThreadPayload[];
  serverTurnCount: number;
}

export interface AnalystCapabilityChecklistItem {
  id: string;
  component: string;
  layer: "database" | "finance" | "backend_ai" | "env_config";
  status: "ready" | "missing";
  detail: string;
}

export function resolveAnalystTopicFromPrompt(prompt: string): AnalystTopicKey {
  const q = prompt.toLowerCase();

  if (
    (q.includes("stock") ||
      q.includes("out of stock") ||
      q.includes("low stock") ||
      q.includes("replenish") ||
      q.includes("inventory") ||
      q.includes("reorder")) &&
    !q.includes("valuation profit")
  ) {
    return "stockout_risk";
  }

  if (
    q.includes("product") ||
    q.includes("sku") ||
    q.includes("variant") ||
    q.includes("item") ||
    q.includes("category")
  ) {
    return "products_gross_profit";
  }

  if (
    q.includes("campaign") ||
    q.includes("marketing") ||
    q.includes("roas") ||
    q.includes("ad spend") ||
    q.includes("channel") ||
    q.includes("paid")
  ) {
    return "marketing_campaigns";
  }

  if (
    q.includes("risk") ||
    q.includes("alert") ||
    q.includes("attention") ||
    q.includes("danger") ||
    q.includes("watch")
  ) {
    return "business_risks";
  }

  if (
    (q.includes("margin") && (q.includes("declin") || q.includes("drop") || q.includes("why"))) ||
    q.includes("opex") ||
    q.includes("overhead") ||
    q.includes("cogs") ||
    q.includes("refund") ||
    q.includes("discount")
  ) {
    return "margin_decline";
  }

  if (
    q.includes("compare") ||
    q.includes("previous month") ||
    q.includes("last month vs") ||
    q.includes("period-over-period") ||
    q.includes("pop") ||
    q.includes("yoy")
  ) {
    return "period_comparison";
  }

  if (
    q.includes("state") ||
    q.includes("lagos") ||
    q.includes("shipping") ||
    q.includes("courier") ||
    q.includes("delivery") ||
    q.includes("customer")
  ) {
    return "sales_geography";
  }

  if (
    q.includes("profit") ||
    q.includes("p&l") ||
    q.includes("pnl") ||
    q.includes("ebit") ||
    q.includes("npat") ||
    q.includes("tax") ||
    q.includes("vat") ||
    q.includes("revenue") ||
    q.includes("expense")
  ) {
    return "profitability";
  }

  return "general";
}
