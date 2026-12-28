import { Type, type FunctionDeclaration, type Schema } from "@google/genai";
import { executeGetDatasetContext } from "@/lib/ai/adapters/context-adapter";
import {
  executeCompareReportingPeriods,
  executeGetBusinessOverview,
  executeGetProfitAndLoss,
} from "@/lib/ai/adapters/financial-adapter";
import {
  executeGetInventoryHealth,
  executeGetProductProfitability,
} from "@/lib/ai/adapters/inventory-adapter";
import {
  executeGetCampaignContribution,
  executeGetMarketingPerformance,
} from "@/lib/ai/adapters/marketing-adapter";
import { executeGetRiskSignals } from "@/lib/ai/adapters/risk-adapter";
import { executeGetSalesAnalytics } from "@/lib/ai/adapters/sales-adapter";
import type { AdapterExecutionContext } from "@/lib/ai/adapters/shared";
import {
  CompareReportingPeriodsArgsSchema,
  GetBusinessOverviewArgsSchema,
  GetCampaignContributionArgsSchema,
  GetDatasetContextArgsSchema,
  GetInventoryHealthArgsSchema,
  GetMarketingPerformanceArgsSchema,
  GetProductProfitabilityArgsSchema,
  GetProfitAndLossArgsSchema,
  GetRiskSignalsArgsSchema,
  GetSalesAnalyticsArgsSchema,
  type AuthorizedToolName,
  type ToolSchemaMap,
  type ValidatedToolArgsMap,
} from "@/lib/ai/tool-schemas";

export interface RegisteredToolDefinition<K extends AuthorizedToolName> {
  readonly name: K;
  readonly purpose: string;
  readonly description: string;
  readonly routeHref: string;
  readonly readOnly: true;
  readonly schema: ToolSchemaMap[K];
  readonly declaration: FunctionDeclaration;
  execute(
    args: ValidatedToolArgsMap[K],
    context: AdapterExecutionContext
  ): Promise<unknown>;
}

const PRESET_SCHEMA: Schema = {
  type: Type.STRING,
  enum: [
    "latest_month",
    "last_30_days",
    "qtd",
    "ytd",
    "last_12_months",
    "all_24_months",
    "custom",
  ],
  description:
    "Reporting preset anchored to dataset as_of_date (2026-11-30). Use 'custom' only when supplying both start_date and end_date.",
};

const DATE_SCHEMA: Schema = {
  type: Type.STRING,
  description:
    "Calendar date in YYYY-MM-DD (Africa/Lagos WAT), clamped within dataset bounds 2024-12-01..2026-11-30.",
};

const GRANULARITY_SCHEMA: Schema = {
  type: Type.STRING,
  enum: ["daily", "weekly", "monthly", "quarterly"],
  description: "Time-series bucket granularity.",
};

const COMPARE_MODE_SCHEMA: Schema = {
  type: Type.STRING,
  enum: ["pop", "yoy", "none"],
  description: "Baseline comparison mode: Previous Period (pop), Previous Year (yoy), or none.",
};

const CATEGORY_SLUG_SCHEMA: Schema = {
  type: Type.STRING,
  enum: [
    "shirts",
    "trousers",
    "chinos",
    "jackets",
    "traditional-outfits",
    "shoes",
    "accessories",
  ],
  description: "Optional canonical MONARCH men's fashion category slug filter.",
};

const CHANNEL_SLUG_SCHEMA: Schema = {
  type: Type.STRING,
  enum: [
    "meta_ads",
    "tiktok_ads",
    "google_search",
    "influencer",
    "email_sms",
    "organic_direct",
  ],
  description: "Optional single-touch acquisition channel slug filter.",
};

const TOOL_DEFINITIONS: { [K in AuthorizedToolName]: RegisteredToolDefinition<K> } = {
  get_dataset_context: {
    name: "get_dataset_context",
    purpose:
      "Business metadata, NGN/WAT anchors, date bounds, categories, channels, and tax regime context.",
    description:
      "Retrieve MONARCH MENSWEAR's business context, reporting currency (NGN), Africa/Lagos timezone, available historical date bounds (earliest_date through as_of_date), valid product category slugs, marketing channel slugs, assumed fixed assets value, and effective-dated Nigerian tax regime metadata. Call this first when unsure about valid date ranges, category names, channels, or tax profile rules.",
    routeHref: "/dashboard",
    readOnly: true,
    schema: GetDatasetContextArgsSchema,
    declaration: {
      name: "get_dataset_context",
      description:
        "Retrieve MONARCH MENSWEAR metadata, NGN/WAT config, dataset bounds, category/channel slugs, fixed assets value, and Nigerian tax profiles.",
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
    execute: executeGetDatasetContext,
  },

  get_business_overview: {
    name: "get_business_overview",
    purpose: "Executive KPIs, PoP/YoY deltas, Gross-to-Net margin bridge, and 7-category mix.",
    description:
      "Retrieve the executive Business Overview for a selected period: Net Merchandise Sales, Merchandise Gross Profit & Margin %, Operating Profit (EBIT) & Margin %, illustrative Net Profit After Tax & Margin %, Total Orders, Net AOV, point-in-time Inventory Asset Valuation, comparison deltas, Gross-to-Net Margin Bridge, and 7-category mix.",
    routeHref: "/dashboard",
    readOnly: true,
    schema: GetBusinessOverviewArgsSchema,
    declaration: {
      name: "get_business_overview",
      description:
        "Retrieve executive KPIs, comparisons, Gross-to-Net margin bridge, and 7-category mix.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          granularity: GRANULARITY_SCHEMA,
          compare_mode: COMPARE_MODE_SCHEMA,
        },
      },
    },
    execute: executeGetBusinessOverview,
  },

  get_profit_and_loss: {
    name: "get_profit_and_loss",
    purpose: "Authoritative Ex-VAT Operating P&L, 7 OpEx lines, tax-regime slices, and VAT memo.",
    description:
      "Retrieve the authoritative ex-VAT Operating Profit & Loss (P&L) statement including Gross Merchandise Sales, Discounts, Merchandise Returns & Refunds (refund-date basis), COGS, Merchandise Gross Profit, Delivery Fee Income, itemized Operating Expenses across all 7 categories, EBIT, Non-operating Income, Finance Costs, Profit Before Tax (PBT), Illustrative Tax Provisions by effective-dated Nigerian tax regime, Net Profit After Tax, period-over-period variances, and the VAT Reconciliation Memo.",
    routeHref: "/reports",
    readOnly: true,
    schema: GetProfitAndLossArgsSchema,
    declaration: {
      name: "get_profit_and_loss",
      description:
        "Retrieve authoritative ex-VAT Operating P&L, 7 OpEx categories, Nigerian tax regime breakdown, and VAT memo.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          granularity: GRANULARITY_SCHEMA,
          compare_mode: COMPARE_MODE_SCHEMA,
          include_period_columns: {
            type: Type.BOOLEAN,
            description:
              "Set true only when trend buckets are needed; auto-caps/summarizes above 24 buckets.",
          },
        },
      },
    },
    execute: executeGetProfitAndLoss,
  },

  compare_reporting_periods: {
    name: "compare_reporting_periods",
    purpose: "Deterministic two-period P&L variance, margin-point, order, and Net AOV comparator.",
    description:
      "Compare two reporting periods deterministically across every P&L statement line, margin ratio (percentage points), order count, and Net AOV. Use this tool whenever the user asks to compare any two months, quarters, or custom date ranges, or when inspecting detailed period-over-period / year-over-year drivers.",
    routeHref: "/reports",
    readOnly: true,
    schema: CompareReportingPeriodsArgsSchema,
    declaration: {
      name: "compare_reporting_periods",
      description:
        "Compare two reporting periods deterministically (PoP/YoY preset or any two arbitrary date ranges).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: {
            type: Type.STRING,
            enum: ["preset_comparison", "arbitrary_windows"],
            description:
              "Use preset_comparison for PoP/YoY relative to a preset, or arbitrary_windows for two explicit date ranges.",
          },
          preset: PRESET_SCHEMA,
          compare_mode: {
            type: Type.STRING,
            enum: ["pop", "yoy"],
            description: "Used in preset_comparison mode.",
          },
          primary_start_date: DATE_SCHEMA,
          primary_end_date: DATE_SCHEMA,
          baseline_start_date: DATE_SCHEMA,
          baseline_end_date: DATE_SCHEMA,
        },
      },
    },
    execute: executeCompareReportingPeriods,
  },

  get_sales_analytics: {
    name: "get_sales_analytics",
    purpose: "Gross-to-net revenue, timing splits, customer share, shipping economics, and state mix.",
    description:
      "Retrieve Sales & Revenue analytics for a period: gross-to-net revenue progression, discount rate, refund-date return rate vs order-cohort refund rate, new vs returning customer order and net-sales splits, free vs paid shipping mix, Delivery Fee Income vs Lagos/Interstate courier costs (net recovery or subsidy), and top Nigerian states ranked by Net Merchandise Sales.",
    routeHref: "/sales",
    readOnly: true,
    schema: GetSalesAnalyticsArgsSchema,
    declaration: {
      name: "get_sales_analytics",
      description:
        "Retrieve sales trends, customer splits, delivery recovery vs courier cost, and top Nigerian states.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          granularity: GRANULARITY_SCHEMA,
          compare_mode: COMPARE_MODE_SCHEMA,
          state_limit: {
            type: Type.INTEGER,
            minimum: 1,
            maximum: 37,
            description: "Number of top Nigerian states to return (1-37, default 10).",
          },
          include_trend: {
            type: Type.BOOLEAN,
            description: "Set true to include up to 24 trend buckets.",
          },
        },
      },
    },
    execute: executeGetSalesAnalytics,
  },

  get_product_profitability: {
    name: "get_product_profitability",
    purpose: "Category, parent-product, and SKU-variant gross profit, MWAC COGS, and return drag.",
    description:
      "Retrieve product, category, and SKU-variant profitability analytics using historical Moving Weighted Average Cost COGS and ex-VAT sales: category rollup across all 7 categories, parent-product rollup across up to 50 products, or filtered/ranked SKU-variant rows by net sales, gross profit, margin %, units sold, or cohort return rate.",
    routeHref: "/inventory",
    readOnly: true,
    schema: GetProductProfitabilityArgsSchema,
    declaration: {
      name: "get_product_profitability",
      description:
        "Retrieve category, parent-product, or SKU-variant profitability, margins, and cohort returns.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          grain: {
            type: Type.STRING,
            enum: ["category", "product", "variant"],
            description: "Rollup granularity: category, product, or variant (default).",
          },
          category_slug: CATEGORY_SLUG_SCHEMA,
          collection_name: { type: Type.STRING },
          season_tag: { type: Type.STRING },
          size: { type: Type.STRING },
          color: { type: Type.STRING },
          sort_by: {
            type: Type.STRING,
            enum: ["net_sales", "gross_profit", "margin_pct", "return_rate", "units_sold"],
          },
          sort_dir: { type: Type.STRING, enum: ["asc", "desc"] },
          limit: {
            type: Type.INTEGER,
            minimum: 1,
            maximum: 20,
            description: "Maximum items returned (1-20, default 10).",
          },
        },
      },
    },
    execute: executeGetProductProfitability,
  },

  get_inventory_health: {
    name: "get_inventory_health",
    purpose: "Point-in-time MWAC valuation, stockouts, low-stock, deadstock lockup, and 30d/90d cover.",
    description:
      "Retrieve point-in-time Inventory Health as of the reporting period end date: total sellable units on hand, total Moving Weighted Average Cost (MWAC) inventory valuation, capital tied up in slow-moving stock, alert counts (OUT_OF_STOCK, LOW_STOCK, SLOW_MOVING, HIGH_RETURN_RISK), normalized 30d and 90d sales velocity, Days of Inventory Cover, and prioritized variant queues filtered by alert status.",
    routeHref: "/inventory#stock-alerts",
    readOnly: true,
    schema: GetInventoryHealthArgsSchema,
    declaration: {
      name: "get_inventory_health",
      description:
        "Retrieve point-in-time MWAC stock valuation, deadstock lockup, stockout priorities, and 30d/90d cover.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          alert_status: {
            type: Type.STRING,
            enum: ["all", "OUT_OF_STOCK", "LOW_STOCK", "SLOW_MOVING", "HIGH_RETURN_RISK"],
          },
          category_slug: CATEGORY_SLUG_SCHEMA,
          sort_by: {
            type: Type.STRING,
            enum: [
              "velocity_30d",
              "velocity_90d",
              "inventory_value",
              "on_hand_qty",
              "return_rate",
            ],
          },
          sort_dir: { type: Type.STRING, enum: ["asc", "desc"] },
          limit: {
            type: Type.INTEGER,
            minimum: 1,
            maximum: 20,
            description: "Maximum alert variants returned (1-20, default 12).",
          },
        },
      },
    },
    execute: executeGetInventoryHealth,
  },

  get_marketing_performance: {
    name: "get_marketing_performance",
    purpose: "Single-touch channel attribution, Order-Cohort vs Period-Ledger ROAS, and CPA.",
    description:
      "Retrieve Marketing Performance analytics across channels using Deterministic Single-Touch Last-Click Attribution: total paid spend, Paid & Blended Order-Cohort ROAS (with Period-Ledger supporting figures), Paid CPA, Paid Campaign Contribution After COGS, Ad Spend and Payment Fees, channel-by-channel performance (Meta, TikTok, Google Search, Influencers, Email/SMS, and Organic/Direct), and period comparisons.",
    routeHref: "/marketing",
    readOnly: true,
    schema: GetMarketingPerformanceArgsSchema,
    declaration: {
      name: "get_marketing_performance",
      description:
        "Retrieve single-touch marketing channel attribution, Paid/Blended ROAS, CPA, and post-fee contribution.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          granularity: GRANULARITY_SCHEMA,
          compare_mode: COMPARE_MODE_SCHEMA,
          include_trend: {
            type: Type.BOOLEAN,
            description: "Set true to include up to 24 channel trend buckets.",
          },
        },
      },
    },
    execute: executeGetMarketingPerformance,
  },

  get_campaign_contribution: {
    name: "get_campaign_contribution",
    purpose: "Campaign Order-Cohort ROAS, breakeven ROAS, post-fee contribution, and lifecycle status.",
    description:
      "Retrieve individual marketing campaign performance and contribution diagnostics: spend, impressions, clicks, attributed orders, Order-Cohort Net Sales, Order-Cohort ROAS, dynamic Breakeven ROAS, Campaign Contribution After COGS, Ad Spend and Payment Fees, lifecycle bucket (active at period end, ended in period, paused, or zero-spend refund tail), and underperformance flags.",
    routeHref: "/marketing",
    readOnly: true,
    schema: GetCampaignContributionArgsSchema,
    declaration: {
      name: "get_campaign_contribution",
      description:
        "Retrieve campaign-level Order-Cohort ROAS, breakeven threshold, post-fee contribution, and lifecycle state.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          channel_slug: CHANNEL_SLUG_SCHEMA,
          campaign_status: {
            type: Type.STRING,
            enum: ["all", "active", "completed", "paused"],
          },
          performance_filter: {
            type: Type.STRING,
            enum: ["all", "underperforming", "profitable", "refund_tail"],
          },
          sort_by: {
            type: Type.STRING,
            enum: ["net_contribution", "spend", "roas", "net_sales", "orders"],
          },
          limit: {
            type: Type.INTEGER,
            minimum: 1,
            maximum: 20,
            description: "Maximum campaigns returned (1-20, default 15).",
          },
        },
      },
    },
    execute: executeGetCampaignContribution,
  },

  get_risk_signals: {
    name: "get_risk_signals",
    purpose: "Deterministic threshold alerts across margin, stockouts, slow movers, and paid spend.",
    description:
      "Retrieve deterministic threshold-based Business Risk Signals ordered by severity (high, medium, info): gross/operating margin compression vs comparison baseline, out-of-stock priority SKUs, low-stock reorder warnings, deadstock capital lockup, high-return SKUs, damaged-return cost leakage memo, active/ended unprofitable paid campaigns, and unrecovered courier delivery subsidies.",
    routeHref: "/dashboard#risk-signals",
    readOnly: true,
    schema: GetRiskSignalsArgsSchema,
    declaration: {
      name: "get_risk_signals",
      description:
        "Retrieve severity-ranked deterministic risk signals and normalized workspace module links.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          preset: PRESET_SCHEMA,
          start_date: DATE_SCHEMA,
          end_date: DATE_SCHEMA,
          compare_mode: COMPARE_MODE_SCHEMA,
          severity: {
            type: Type.STRING,
            enum: ["all", "high", "medium", "info"],
          },
        },
      },
    },
    execute: executeGetRiskSignals,
  },
};

export const TOOL_REGISTRY = new Map<
  AuthorizedToolName,
  RegisteredToolDefinition<AuthorizedToolName>
>(
  (Object.keys(TOOL_DEFINITIONS) as AuthorizedToolName[]).map((key) => [
    key,
    TOOL_DEFINITIONS[key] as RegisteredToolDefinition<AuthorizedToolName>,
  ])
);

export const GEMINI_TOOL_DECLARATIONS: readonly FunctionDeclaration[] = (
  Object.values(TOOL_DEFINITIONS) as Array<RegisteredToolDefinition<AuthorizedToolName>>
).map((def) => def.declaration);

export function getAuthorizedToolSummaries(): ReadonlyArray<{
  name: AuthorizedToolName;
  purpose: string;
  routeHref: string;
}> {
  return (
    Object.values(TOOL_DEFINITIONS) as Array<RegisteredToolDefinition<AuthorizedToolName>>
  ).map((def) => ({
    name: def.name,
    purpose: def.purpose,
    routeHref: def.routeHref,
  }));
}
