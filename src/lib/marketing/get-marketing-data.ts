import { hasPublicSupabaseEnv } from "@/lib/config/env";
import type { ParsedOverviewParams, RawSearchParams } from "@/lib/dashboard/overview-params";
import {
  fetchDatasetContext,
  fetchMarketingChannelOptions,
  type DatasetContextInfo,
  type MarketingChannelOption,
} from "@/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import {
  applyCampaignSubFilters,
  getMarketingAnalyticsReport,
  type MarketingAnalyticsReport,
} from "@/lib/finance/marketing";
import { resolveReportingPeriod, type ResolvedReportingPeriod } from "@/lib/finance/period";
import { d, pctOf, ZERO } from "@/lib/finance/precision";
import {
  parseMarketingSearchParams,
  type ParsedMarketingFilterState,
} from "./marketing-params";

export interface PaidChannelSpendShareItem {
  channelSlug: string;
  channelName: string;
  spendAmount: string;
  shareOfSpendPct: string;
  cohortRoas: string | null;
}

export interface MarketingIntelligenceReadyData {
  status: "ready";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  filters: ParsedMarketingFilterState;
  notices: string[];
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: MarketingAnalyticsReport;
  channelOptions: MarketingChannelOption[];
  paidSpendComposition: PaidChannelSpendShareItem[];
}

export interface MarketingIntelligenceEmptyData {
  status: "empty";
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  period: ResolvedReportingPeriod;
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  reason: string;
}

export interface MarketingIntelligenceUnavailableData {
  status: "unavailable";
  metadata: WorkspaceMetadata;
  reason: string;
}

export type MarketingIntelligenceData =
  | MarketingIntelligenceReadyData
  | MarketingIntelligenceEmptyData
  | MarketingIntelligenceUnavailableData;

export function composeMarketingPayload(input: {
  metadata: WorkspaceMetadata;
  params: ParsedOverviewParams;
  filters: ParsedMarketingFilterState;
  notices: string[];
  comparisonCapabilities: {
    yoyAvailable: boolean;
    yoyUnavailableReason: string | null;
  };
  report: MarketingAnalyticsReport;
  channelOptions: MarketingChannelOption[];
}): MarketingIntelligenceReadyData {
  const {
    metadata,
    params,
    filters,
    notices,
    comparisonCapabilities,
    report,
    channelOptions,
  } = input;

  const totalPaidSpendDec = d(report.summary.totalPaidSpend);
  const paidSpendComposition: PaidChannelSpendShareItem[] = report.channels
    .filter((ch) => ch.isPaidChannel && d(ch.spendAmount).gt(ZERO))
    .map((ch) => ({
      channelSlug: ch.channelSlug,
      channelName: ch.channelName,
      spendAmount: ch.spendAmount,
      shareOfSpendPct: totalPaidSpendDec.gt(ZERO)
        ? pctOf(d(ch.spendAmount), totalPaidSpendDec)
        : "0.00",
      cohortRoas: ch.cohortRoas,
    }));

  const filteredReport = applyCampaignSubFilters(report, {
    search: filters.campaignSearch,
    performanceFilter: filters.campaignPerf,
  });

  return {
    status: "ready",
    metadata,
    params,
    filters,
    notices,
    comparisonCapabilities,
    report: filteredReport,
    channelOptions,
    paidSpendComposition,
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

export async function getMarketingIntelligenceData(
  rawSearchParams: RawSearchParams = {}
): Promise<MarketingIntelligenceData> {
  if (!hasPublicSupabaseEnv()) {
    return {
      status: "unavailable",
      metadata: {
        connected: false,
        businessName: "MONARCH MENSWEAR",
        currencyCode: "NGN",
        timezone: "Africa/Lagos",
        earliestDate: null,
        asOfDate: null,
        seedVersion: null,
      },
      reason:
        "Supabase read-only public environment variables are not configured in this runtime.",
    };
  }

  let metadata: WorkspaceMetadata = {
    connected: false,
    businessName: "MONARCH MENSWEAR",
    currencyCode: "NGN",
    timezone: "Africa/Lagos",
    earliestDate: null,
    asOfDate: null,
    seedVersion: null,
  };

  try {
    const [context, channelOptions] = await Promise.all([
      fetchDatasetContext(),
      fetchMarketingChannelOptions(),
    ]);
    metadata = toWorkspaceMetadata(context);
    const bounds = {
      earliestDate: context.earliestDate,
      asOfDate: context.asOfDate,
    };

    const parsed = parseMarketingSearchParams(rawSearchParams, {
      bounds,
      allowedChannels: channelOptions.map((c) => c.slug),
    });

    const yoyCheck = resolveReportingPeriod({
      bounds,
      preset: parsed.periodParams.preset,
      startDate: parsed.periodParams.startDate,
      endDate: parsed.periodParams.endDate,
      granularity: parsed.periodParams.granularity,
      compareMode: "yoy",
    }).comparison;

    const comparisonCapabilities = {
      yoyAvailable: yoyCheck.available,
      yoyUnavailableReason: yoyCheck.unavailableReason,
    };

    const report = await getMarketingAnalyticsReport({
      preset: parsed.periodParams.preset,
      startDate: parsed.periodParams.startDate,
      endDate: parsed.periodParams.endDate,
      granularity: parsed.periodParams.granularity,
      compareMode: parsed.periodParams.compareMode,
      channelSlug: parsed.filters.channelSlug,
      campaignStatus: parsed.filters.campaignStatus,
      sortBy: parsed.filters.sortBy,
      context,
    });

    const isPeriodEmpty =
      report.summary.totalOrders === 0 &&
      d(report.summary.totalPaidSpend).isZero() &&
      d(report.summary.totalAttributedNetSales).isZero();

    if (isPeriodEmpty) {
      return {
        status: "empty",
        metadata,
        params: parsed.periodParams,
        period: report.period,
        comparisonCapabilities,
        reason: `No marketing spend or attributed order activity occurred within ${report.period.startDate} to ${report.period.endDate}.`,
      };
    }

    return composeMarketingPayload({
      metadata,
      params: parsed.periodParams,
      filters: parsed.filters,
      notices: parsed.notices,
      comparisonCapabilities,
      report,
      channelOptions,
    });
  } catch (err) {
    console.error("Failed to retrieve MONARCH Marketing Intelligence:", err);
    return {
      status: "unavailable",
      metadata,
      reason:
        "Unable to retrieve the MONARCH marketing attribution ledger right now. No campaign or accounting data was modified. Please retry shortly.",
    };
  }
}
