import { z } from "zod";
import {
  assertIsoDate,
  CompareModeSchema,
  GranularitySchema,
  PeriodPresetSchema,
} from "@/lib/finance/period";

export const AUTHORIZED_TOOL_NAMES = [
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
] as const;

export type AuthorizedToolName = (typeof AUTHORIZED_TOOL_NAMES)[number];

export const AI_MAX_LIST_LIMIT = 20;
export const AI_MAX_STATES_LIMIT = 37;
export const AI_MAX_SERIES_BUCKETS = 24;
export const AI_UPPER_RAW_LIMIT_ACCEPT = 1000;

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD calendar date in Africa/Lagos (WAT)")
  .refine((val) => {
    try {
      assertIsoDate(val);
      return true;
    } catch {
      return false;
    }
  }, "Calendar-invalid YYYY-MM-DD date");

export const CategorySlugSchema = z.enum([
  "shirts",
  "trousers",
  "chinos",
  "jackets",
  "traditional-outfits",
  "shoes",
  "accessories",
]);

export const MarketingChannelSlugSchema = z.enum([
  "meta_ads",
  "tiktok_ads",
  "google_search",
  "influencer",
  "email_sms",
  "organic_direct",
]);

export const ToolPeriodArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    granularity: GranularitySchema.default("monthly"),
    compare_mode: CompareModeSchema.default("pop"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetDatasetContextArgsSchema = z.object({}).strict();

export const GetBusinessOverviewArgsSchema = ToolPeriodArgsSchema;

export const GetProfitAndLossArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    granularity: GranularitySchema.default("monthly"),
    compare_mode: CompareModeSchema.default("pop"),
    include_period_columns: z.boolean().default(false),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const CompareReportingPeriodsArgsSchema = z
  .object({
    mode: z.enum(["preset_comparison", "arbitrary_windows"]).default("preset_comparison"),
    preset: PeriodPresetSchema.default("latest_month"),
    compare_mode: z.enum(["pop", "yoy"]).default("pop"),
    primary_start_date: IsoDateSchema.optional(),
    primary_end_date: IsoDateSchema.optional(),
    baseline_start_date: IsoDateSchema.optional(),
    baseline_end_date: IsoDateSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.mode === "arbitrary_windows" &&
      (!val.primary_start_date ||
        !val.primary_end_date ||
        !val.baseline_start_date ||
        !val.baseline_end_date)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "arbitrary_windows mode requires primary_start_date, primary_end_date, baseline_start_date, and baseline_end_date.",
      });
    }
    if (val.mode === "preset_comparison" && val.preset === "custom") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "preset_comparison mode does not accept preset='custom'; use arbitrary_windows with explicit dates instead.",
      });
    }
  });

export const GetSalesAnalyticsArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    granularity: GranularitySchema.default("monthly"),
    compare_mode: CompareModeSchema.default("pop"),
    state_limit: z.number().int().min(1).max(AI_UPPER_RAW_LIMIT_ACCEPT).default(10),
    include_trend: z.boolean().default(false),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetProductProfitabilityArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    grain: z.enum(["category", "product", "variant"]).default("variant"),
    category_slug: CategorySlugSchema.optional(),
    collection_name: z.string().trim().min(1).max(64).optional(),
    season_tag: z.string().trim().min(1).max(64).optional(),
    size: z.string().trim().min(1).max(16).optional(),
    color: z.string().trim().min(1).max(32).optional(),
    sort_by: z
      .enum(["net_sales", "gross_profit", "margin_pct", "return_rate", "units_sold"])
      .default("gross_profit"),
    sort_dir: z.enum(["asc", "desc"]).default("desc"),
    limit: z.number().int().min(1).max(AI_UPPER_RAW_LIMIT_ACCEPT).default(10),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetInventoryHealthArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    alert_status: z
      .enum(["all", "OUT_OF_STOCK", "LOW_STOCK", "SLOW_MOVING", "HIGH_RETURN_RISK"])
      .default("all"),
    category_slug: CategorySlugSchema.optional(),
    sort_by: z
      .enum(["velocity_30d", "velocity_90d", "inventory_value", "on_hand_qty", "return_rate"])
      .default("velocity_30d"),
    sort_dir: z.enum(["asc", "desc"]).default("desc"),
    limit: z.number().int().min(1).max(AI_UPPER_RAW_LIMIT_ACCEPT).default(12),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetMarketingPerformanceArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    granularity: GranularitySchema.default("monthly"),
    compare_mode: CompareModeSchema.default("pop"),
    include_trend: z.boolean().default(false),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetCampaignContributionArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    channel_slug: MarketingChannelSlugSchema.optional(),
    campaign_status: z.enum(["all", "active", "completed", "paused"]).default("all"),
    performance_filter: z
      .enum(["all", "underperforming", "profitable", "refund_tail"])
      .default("all"),
    sort_by: z
      .enum(["net_contribution", "spend", "roas", "net_sales", "orders"])
      .default("net_contribution"),
    limit: z.number().int().min(1).max(AI_UPPER_RAW_LIMIT_ACCEPT).default(15),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export const GetRiskSignalsArgsSchema = z
  .object({
    preset: PeriodPresetSchema.default("latest_month"),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    compare_mode: CompareModeSchema.default("pop"),
    severity: z.enum(["all", "high", "medium", "info"]).default("all"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.preset === "custom" && (!val.start_date || !val.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "start_date and end_date are required when preset is 'custom'.",
      });
    }
  });

export type ToolSchemaMap = {
  get_dataset_context: typeof GetDatasetContextArgsSchema;
  get_business_overview: typeof GetBusinessOverviewArgsSchema;
  get_profit_and_loss: typeof GetProfitAndLossArgsSchema;
  compare_reporting_periods: typeof CompareReportingPeriodsArgsSchema;
  get_sales_analytics: typeof GetSalesAnalyticsArgsSchema;
  get_product_profitability: typeof GetProductProfitabilityArgsSchema;
  get_inventory_health: typeof GetInventoryHealthArgsSchema;
  get_marketing_performance: typeof GetMarketingPerformanceArgsSchema;
  get_campaign_contribution: typeof GetCampaignContributionArgsSchema;
  get_risk_signals: typeof GetRiskSignalsArgsSchema;
};

export type ValidatedToolArgsMap = {
  [K in AuthorizedToolName]: z.infer<ToolSchemaMap[K]>;
};
