import {
  applyCampaignSubFilters,
  getMarketingAnalyticsReport,
} from "@/lib/finance/marketing";
import { resolveReportingPeriod } from "@/lib/finance/period";
import {
  AI_MAX_SERIES_BUCKETS,
  type ValidatedToolArgsMap,
} from "@/lib/ai/tool-schemas";
import {
  serializePeriodSummary,
  type AdapterExecutionContext,
} from "@/lib/ai/adapters/shared";

export async function executeGetMarketingPerformance(
  args: ValidatedToolArgsMap["get_marketing_performance"],
  execContext: AdapterExecutionContext
) {
  const context = execContext.datasetContext;
  const bounds = { earliestDate: context.earliestDate, asOfDate: context.asOfDate };

  let effectiveGranularity = args.granularity;
  let trendGranularityAdjustedNote: string | null = null;

  if (args.include_trend) {
    const candidatePeriod = resolveReportingPeriod({
      bounds,
      preset: args.preset,
      startDate: args.start_date,
      endDate: args.end_date,
      granularity: args.granularity,
      compareMode: args.compare_mode,
    });
    if (candidatePeriod.buckets.length > AI_MAX_SERIES_BUCKETS) {
      effectiveGranularity = "monthly";
      trendGranularityAdjustedNote = `${args.granularity} granularity produced ${candidatePeriod.buckets.length} buckets; auto-summarized to monthly (${AI_MAX_SERIES_BUCKETS}-bucket bound).`;
    }
  }

  const report = await getMarketingAnalyticsReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    granularity: effectiveGranularity,
    compareMode: args.compare_mode,
    context,
  });

  const trend = args.include_trend
    ? report.trend.slice(0, AI_MAX_SERIES_BUCKETS).map((b) => ({
        key: b.key,
        label: b.label,
        isPartial: b.isPartial,
        totalPaidSpend: b.totalPaidSpend,
        attributedPaidNetSales: b.attributedPaidNetSales,
        cohortAttributedPaidNetSales: b.cohortAttributedPaidNetSales,
        cohortPaidRoas: b.cohortPaidRoas,
        paidRoas: b.paidRoas,
        cohortPaidContributionAfterFees: b.cohortPaidContributionAfterFees,
      }))
    : undefined;

  return {
    period: serializePeriodSummary(report.period),
    cohortCutoffDate: report.cohortCutoffDate,
    summary: report.summary,
    kpisWithComparison: report.kpisWithComparison,
    channels: report.channels.map((ch) => ({
      channelSlug: ch.channelSlug,
      channelName: ch.channelName,
      isPaidChannel: ch.isPaidChannel,
      spendAmount: ch.spendAmount,
      impressions: ch.impressions,
      clicks: ch.clicks,
      ctrPct: ch.ctrPct,
      cpc: ch.cpc,
      attributedOrders: ch.attributedOrders,
      attributedNetSales: ch.attributedNetSales,
      attributedMerchandiseGrossProfit: ch.attributedMerchandiseGrossProfit,
      roas: ch.roas,
      cpa: ch.cpa,
      netContributionAfterFees: ch.netContributionAfterFees,
      cohortNetSales: ch.cohortNetSales,
      cohortMerchandiseGrossProfit: ch.cohortMerchandiseGrossProfit,
      cohortRoas: ch.cohortRoas,
      cohortBreakevenRoas: ch.cohortBreakevenRoas,
      cohortContributionAfterFees: ch.cohortContributionAfterFees,
    })),
    ...(trend !== undefined ? { trend } : {}),
    ...(trendGranularityAdjustedNote ? { trendGranularityAdjustedNote } : {}),
    disclosures: {
      attributionConventionNotice: report.attributionConventionNotice,
      cohortMethodologyDisclosure: report.cohortMethodologyDisclosure,
    },
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}

export async function executeGetCampaignContribution(
  args: ValidatedToolArgsMap["get_campaign_contribution"],
  execContext: AdapterExecutionContext
) {
  const baseReport = await getMarketingAnalyticsReport({
    preset: args.preset,
    startDate: args.start_date,
    endDate: args.end_date,
    granularity: "monthly",
    compareMode: "none",
    channelSlug: args.channel_slug,
    campaignStatus: args.campaign_status,
    sortBy: args.sort_by,
    context: execContext.datasetContext,
  });

  // Apply shared profitability sub-filter BEFORE truncating to limit so summary totals stay exact
  const filteredReport = applyCampaignSubFilters(baseReport, {
    performanceFilter: args.performance_filter,
  });

  const campaigns = filteredReport.campaigns.slice(0, args.limit).map((c) => ({
    campaignCode: c.campaignCode,
    campaignName: c.campaignName,
    channelName: c.channelName,
    channelSlug: c.channelSlug,
    objective: c.objective,
    status: c.status,
    lifecycleBucket: c.lifecycleBucket,
    isZeroSpendRefundTail: c.isZeroSpendRefundTail,
    campaignStartDate: c.campaignStartDate,
    campaignEndDate: c.campaignEndDate,
    spendAmount: c.spendAmount,
    attributedOrders: c.attributedOrders,
    attributedNetSales: c.attributedNetSales,
    cohortNetSales: c.cohortNetSales,
    cohortRoas: c.cohortRoas,
    cohortBreakevenRoas: c.cohortBreakevenRoas,
    cohortContributionAfterFees: c.cohortContributionAfterFees,
    roas: c.roas,
    isUnderperforming: c.isUnderperforming,
  }));

  return {
    period: serializePeriodSummary(filteredReport.period),
    cohortCutoffDate: filteredReport.cohortCutoffDate,
    appliedFilters: {
      channel_slug: args.channel_slug ?? null,
      campaign_status: args.campaign_status,
      performance_filter: args.performance_filter,
      sort_by: args.sort_by,
      limit: args.limit,
    },
    filteredSummary: filteredReport.filteredCampaignSummary,
    campaigns,
    totalMatchingCampaignsCount: filteredReport.campaigns.length,
    underperformanceThresholdDisclosure:
      filteredReport.underperformanceThresholdDisclosure,
    cohortMethodologyDisclosure: filteredReport.cohortMethodologyDisclosure,
    ...(execContext.clampNotices && execContext.clampNotices.length > 0
      ? { clampNotices: [...execContext.clampNotices] }
      : {}),
  };
}
