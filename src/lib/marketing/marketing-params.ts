import { z } from "zod";
import {
  buildModuleHref,
  parseOverviewSearchParams,
  type ParsedOverviewParams,
  type RawSearchParams,
} from "@/lib/dashboard/overview-params";
import type {
  CampaignProfitabilityFilter,
  CampaignStatusFilter,
  MarketingSortField,
} from "@/lib/finance/marketing";
import type {
  CompareMode,
  DatasetDateBounds,
  PeriodPreset,
  TimeGranularity,
} from "@/lib/finance/period";

export type { CampaignProfitabilityFilter };

export const CAMPAIGN_STATUS_OPTIONS: ReadonlyArray<{
  value: CampaignStatusFilter;
  label: string;
}> = [
  { value: "all", label: "All lifecycle states" },
  { value: "active", label: "Active in period" },
  { value: "completed", label: "Completed" },
  { value: "paused", label: "Paused" },
] as const;

export const CAMPAIGN_PROFITABILITY_OPTIONS: ReadonlyArray<{
  value: CampaignProfitabilityFilter;
  label: string;
}> = [
  { value: "all", label: "All performance states" },
  { value: "underperforming", label: "Underperforming (Margin ≤ ₦0)" },
  { value: "profitable", label: "Contributing (Margin > ₦0)" },
  { value: "refund_tail", label: "Zero-spend refund tails" },
] as const;

export const MARKETING_SORT_OPTIONS: ReadonlyArray<{
  value: MarketingSortField;
  label: string;
}> = [
  { value: "spend", label: "Ad Spend (High → Low)" },
  { value: "net_sales", label: "Attributed Net Sales" },
  { value: "roas", label: "ROAS" },
  { value: "net_contribution", label: "Contribution After Fees" },
  { value: "contribution", label: "Contribution Before Fees" },
  { value: "orders", label: "Attributed Orders" },
] as const;

const CampaignStatusSchema = z.enum(["all", "active", "completed", "paused"]);
const CampaignProfitabilitySchema = z.enum([
  "all",
  "underperforming",
  "profitable",
  "refund_tail",
]);
const MarketingSortSchema = z.enum([
  "spend",
  "net_sales",
  "roas",
  "contribution",
  "net_contribution",
  "orders",
]);

export interface ParsedMarketingFilterState {
  channelSlug?: string;
  campaignStatus: CampaignStatusFilter;
  campaignPerf: CampaignProfitabilityFilter;
  campaignSearch?: string;
  sortBy: MarketingSortField;
}

export interface ParsedMarketingParams {
  periodParams: ParsedOverviewParams;
  filters: ParsedMarketingFilterState;
  notices: string[];
}

function takeFirst(val: string | string[] | undefined): string | undefined {
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

export function parseMarketingSearchParams(
  raw: RawSearchParams,
  options?: {
    bounds?: DatasetDateBounds;
    allowedChannels?: readonly string[];
  }
): ParsedMarketingParams {
  const periodParams = parseOverviewSearchParams(raw, options?.bounds);
  const notices: string[] = [];

  const rawStatus = takeFirst(raw.status);
  let campaignStatus: CampaignStatusFilter = "all";
  if (rawStatus !== undefined) {
    const parsed = CampaignStatusSchema.safeParse(rawStatus);
    if (parsed.success) {
      campaignStatus = parsed.data;
    } else {
      notices.push(`Unrecognized campaign status "${rawStatus}" reset to all.`);
    }
  }

  const rawPerf = takeFirst(raw.perf);
  let campaignPerf: CampaignProfitabilityFilter = "all";
  if (rawPerf !== undefined) {
    const parsed = CampaignProfitabilitySchema.safeParse(rawPerf);
    if (parsed.success) {
      campaignPerf = parsed.data;
    } else {
      notices.push(`Unrecognized performance filter "${rawPerf}" reset to all.`);
    }
  }

  const rawSort = takeFirst(raw.sort);
  let sortBy: MarketingSortField = "spend";
  if (rawSort !== undefined) {
    const parsed = MarketingSortSchema.safeParse(rawSort);
    if (parsed.success) {
      sortBy = parsed.data;
    } else {
      notices.push(`Unrecognized marketing sort "${rawSort}" defaulted to Ad Spend.`);
    }
  }

  const rawChannel = takeFirst(raw.channel);
  let channelSlug: string | undefined;
  if (rawChannel && rawChannel !== "all") {
    if (!options?.allowedChannels || options.allowedChannels.includes(rawChannel)) {
      channelSlug = rawChannel;
    } else {
      notices.push(`Unknown marketing channel "${rawChannel}" was cleared.`);
    }
  }

  const rawSearch = takeFirst(raw.q);
  const campaignSearch = rawSearch ? rawSearch.slice(0, 64) : undefined;

  return {
    periodParams,
    filters: {
      channelSlug,
      campaignStatus,
      campaignPerf,
      campaignSearch,
      sortBy,
    },
    notices,
  };
}

export function toMarketingExtraParams(
  filters: ParsedMarketingFilterState
): Record<string, string | undefined> {
  return {
    channel: filters.channelSlug,
    status: filters.campaignStatus !== "all" ? filters.campaignStatus : undefined,
    perf: filters.campaignPerf !== "all" ? filters.campaignPerf : undefined,
    q: filters.campaignSearch,
    sort: filters.sortBy !== "spend" ? filters.sortBy : undefined,
  };
}

export function hasActiveMarketingFilters(
  filters: ParsedMarketingFilterState
): boolean {
  return (
    Boolean(filters.channelSlug) ||
    filters.campaignStatus !== "all" ||
    filters.campaignPerf !== "all" ||
    Boolean(filters.campaignSearch) ||
    filters.sortBy !== "spend"
  );
}

export function buildMarketingHref(params: {
  preset: PeriodPreset;
  granularity?: TimeGranularity;
  compareMode: CompareMode;
  startDate?: string;
  endDate?: string;
  filters: ParsedMarketingFilterState;
}): string {
  return buildModuleHref({
    basePath: "/marketing",
    preset: params.preset,
    granularity: params.granularity,
    compareMode: params.compareMode,
    startDate: params.startDate,
    endDate: params.endDate,
    extraParams: toMarketingExtraParams(params.filters),
  });
}
