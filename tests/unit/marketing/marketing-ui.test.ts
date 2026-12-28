import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as envMod from "../../../src/lib/config/env";
import { CampaignPerformanceSection } from "../../../src/components/marketing/campaign-performance-section";
import { ChannelPerformanceTable } from "../../../src/components/marketing/channel-performance-table";
import { MarketingChartsSection } from "../../../src/components/marketing/marketing-charts-section";
import { MarketingKpiStrip } from "../../../src/components/marketing/marketing-kpi-strip";
import type {
  DatasetContextInfo,
  MarketingChannelOption,
  MarketingDailyChannelDbRow,
  MarketingPeriodDbRow,
} from "../../../src/lib/db/queries/reporting";
import type { WorkspaceMetadata } from "../../../src/lib/db/queries/workspace-meta";
import { buildMarketingAnalyticsFromRows } from "../../../src/lib/finance/marketing";
import { resolveReportingPeriod } from "../../../src/lib/finance/period";
import {
  composeMarketingPayload,
  getMarketingIntelligenceData,
} from "../../../src/lib/marketing/get-marketing-data";
import {
  buildMarketingHref,
  hasActiveMarketingFilters,
  parseMarketingSearchParams,
  toMarketingExtraParams,
} from "../../../src/lib/marketing/marketing-params";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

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

const CHANNEL_OPTS: MarketingChannelOption[] = [
  { slug: "meta_ads", name: "Meta & Instagram Ads", is_paid_channel: true },
  { slug: "tiktok_ads", name: "TikTok Ads", is_paid_channel: true },
  { slug: "organic_direct", name: "Organic & Direct", is_paid_channel: false },
];

describe("Marketing Intelligence Stage 5 UI helpers, sub-filters, and SSR views", () => {
  it("parses channel, lifecycle, campaign search, profitability state, and sort parameters safely", () => {
    const valid = parseMarketingSearchParams(
      {
        preset: "latest_month",
        channel: "meta_ads",
        status: "completed",
        perf: "underperforming",
        q: "Festive",
        sort: "net_contribution",
      },
      {
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        allowedChannels: ["meta_ads", "tiktok_ads", "organic_direct"],
      }
    );

    expect(valid.notices).toEqual([]);
    expect(valid.filters).toEqual({
      channelSlug: "meta_ads",
      campaignStatus: "completed",
      campaignPerf: "underperforming",
      campaignSearch: "Festive",
      sortBy: "net_contribution",
    });
    expect(hasActiveMarketingFilters(valid.filters)).toBe(true);
    expect(toMarketingExtraParams(valid.filters)).toEqual({
      channel: "meta_ads",
      status: "completed",
      perf: "underperforming",
      q: "Festive",
      sort: "net_contribution",
    });
    const href = buildMarketingHref({
      preset: "latest_month",
      compareMode: "pop",
      filters: valid.filters,
    });
    expect(href).toContain("channel=meta_ads");
    expect(href).toContain("perf=underperforming");
    expect(href).toContain("q=Festive");

    const invalid = parseMarketingSearchParams(
      {
        channel: "bad_channel",
        status: "invalid_status",
        perf: "bad_perf",
        sort: "bad_sort",
      },
      {
        bounds: { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate },
        allowedChannels: ["meta_ads", "organic_direct"],
      }
    );
    expect(invalid.notices).toHaveLength(4);
    expect(invalid.filters).toEqual({
      channelSlug: undefined,
      campaignStatus: "all",
      campaignPerf: "all",
      campaignSearch: undefined,
      sortBy: "spend",
    });
  });

  it("supports campaign sub-filtering, keeps negative-profit ROAS numeric, renders all 6 KPIs, ROAS trend & comparisons via SSR", () => {
    const bounds = { earliestDate: CTX.earliestDate, asOfDate: CTX.asOfDate };
    const period = resolveReportingPeriod({
      bounds,
      preset: "latest_month",
      granularity: "monthly",
      compareMode: "none",
    });
    const parsedAll = parseMarketingSearchParams({}, { bounds });

    const periodRows: MarketingPeriodDbRow[] = [
      {
        channel_id: "00000000-0000-4000-8000-000000000201",
        channel_slug: "meta_ads",
        channel_name: "Meta & Instagram Ads",
        is_paid_channel: true,
        campaign_id: "00000000-0000-4000-8000-000000000301",
        campaign_code: "CMP-META-LOSS",
        campaign_name: "Victoria Island Drop Push",
        campaign_objective: "Conversions",
        campaign_status: "active",
        campaign_start_date: "2026-10-01",
        campaign_end_date: "2026-11-30",
        spend_amount: "400000.00",
        impressions: 60000,
        clicks: 1200,
        attributed_orders: 10,
        attributed_gross_sales_ex_vat: "600000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "600000.00",
        attributed_refunds_ex_vat: "50000.00",
        attributed_gross_cogs: "350000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "15000.00",
        cohort_refunds_ex_vat: "100000.00",
        cohort_cogs_reversed: "40000.00",
        cohort_payment_fees: "12000.00",
      },
      {
        channel_id: "00000000-0000-4000-8000-000000000203",
        channel_slug: "tiktok_ads",
        channel_name: "TikTok Ads",
        is_paid_channel: true,
        campaign_id: "00000000-0000-4000-8000-000000000302",
        campaign_code: "CMP-TIK-WIN",
        campaign_name: "Kaftan Editorial Win",
        campaign_objective: "Sales",
        campaign_status: "active",
        campaign_start_date: "2026-10-01",
        campaign_end_date: null,
        spend_amount: "200000.00",
        impressions: 40000,
        clicks: 1000,
        attributed_orders: 12,
        attributed_gross_sales_ex_vat: "1200000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "1200000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "500000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "20000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "20000.00",
      },
      {
        channel_id: "00000000-0000-4000-8000-000000000202",
        channel_slug: "organic_direct",
        channel_name: "Organic & Direct",
        is_paid_channel: false,
        campaign_id: null,
        campaign_code: null,
        campaign_name: null,
        campaign_objective: null,
        campaign_status: null,
        campaign_start_date: null,
        campaign_end_date: null,
        spend_amount: "0.00",
        impressions: 0,
        clicks: 0,
        attributed_orders: 14,
        attributed_gross_sales_ex_vat: "950000.00",
        attributed_discounts_ex_vat: "25000.00",
        attributed_net_before_refunds_ex_vat: "925000.00",
        attributed_refunds_ex_vat: "0.00",
        attributed_gross_cogs: "450000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "18000.00",
        cohort_refunds_ex_vat: "0.00",
        cohort_cogs_reversed: "0.00",
        cohort_payment_fees: "18000.00",
      },
    ];

    const dailyChannelRows: MarketingDailyChannelDbRow[] = [
      {
        report_date: "2026-11-10",
        channel_id: "00000000-0000-4000-8000-000000000201",
        channel_slug: "meta_ads",
        channel_name: "Meta & Instagram Ads",
        is_paid_channel: true,
        spend_amount: "400000.00",
        impressions: 60000,
        clicks: 1200,
        attributed_orders: 10,
        attributed_gross_sales_ex_vat: "600000.00",
        attributed_discounts_ex_vat: "0.00",
        attributed_net_before_refunds_ex_vat: "600000.00",
        attributed_refunds_ex_vat: "50000.00",
        attributed_gross_cogs: "350000.00",
        attributed_cogs_reversed: "0.00",
        attributed_payment_fees: "15000.00",
        cohort_refunds_ex_vat: "100000.00",
        cohort_cogs_reversed: "40000.00",
        cohort_payment_fees: "12000.00",
      },
    ];

    const report = buildMarketingAnalyticsFromRows({
      period,
      rows: periodRows,
      dailyChannelRows,
      cohortCutoffDate: CTX.asOfDate,
    });

    // Negative profitability must NEVER make ROAS null when spend > 0
    const lossCamp = report.campaigns.find((c) => c.campaignCode === "CMP-META-LOSS")!;
    expect(lossCamp.isUnderperforming).toBe(true);
    expect(lossCamp.cohortRoas).toBe("1.25");

    const payload = composeMarketingPayload({
      metadata: META,
      params: parsedAll.periodParams,
      filters: parsedAll.filters,
      notices: [],
      comparisonCapabilities: { yoyAvailable: false, yoyUnavailableReason: null },
      report,
      channelOptions: CHANNEL_OPTS,
    });

    expect(payload.paidSpendComposition).toHaveLength(2);

    // Filter down via profitability & campaign search
    const parsedSub = parseMarketingSearchParams(
      { perf: "profitable", q: "Kaftan" },
      { bounds }
    );
    const subPayload = composeMarketingPayload({
      metadata: META,
      params: parsedSub.periodParams,
      filters: parsedSub.filters,
      notices: [],
      comparisonCapabilities: { yoyAvailable: false, yoyUnavailableReason: null },
      report,
      channelOptions: CHANNEL_OPTS,
    });
    expect(subPayload.report.campaigns.map((c) => c.campaignCode)).toEqual(["CMP-TIK-WIN"]);
    expect(subPayload.report.filteredCampaignSummary.count).toBe(1);
    expect(subPayload.report.filteredCampaignSummary.spendAmount).toBe("200000.00");

    const kpiHtml = renderToStaticMarkup(React.createElement(MarketingKpiStrip, { report }));
    expect(kpiHtml).toContain("Total Marketing Spend");
    expect(kpiHtml).toContain("Attributed Net Revenue");
    expect(kpiHtml).toContain("Paid ROAS (Order-Cohort)");
    expect(kpiHtml).toContain("Blended ROAS (All Revenue)");
    expect(kpiHtml).toContain("Campaign Contribution After Fees");
    expect(kpiHtml).toContain("Campaign-Attributed Orders");
    expect(kpiHtml).toContain("22 paid orders");

    const chartHtml = renderToStaticMarkup(
      React.createElement(MarketingChartsSection, {
        trend: report.trend,
        channels: report.channels,
        campaigns: report.campaigns,
        paidSpendComposition: payload.paidSpendComposition,
        totalPaidSpend: report.summary.totalPaidSpend,
        granularity: report.period.granularity,
      })
    );
    expect(chartHtml).toContain("Paid vs. Blended ROAS Trend");
    expect(chartHtml).toContain("Campaign Performance Comparison");
    expect(chartHtml).toContain("Channel Benchmark Comparison");

    const channelHtml = renderToStaticMarkup(
      React.createElement(ChannelPerformanceTable, {
        channels: report.channels,
        cohortCutoffDate: report.cohortCutoffDate,
        filters: payload.filters,
        period: report.period,
        parsedParams: payload.params,
      })
    );
    expect(channelHtml).toContain("Organic &amp; Direct");
    expect(channelHtml).toContain("Inspect");

    const campaignHtml = renderToStaticMarkup(
      React.createElement(CampaignPerformanceSection, {
        campaigns: report.campaigns,
        summary: report.filteredCampaignSummary,
        cohortCutoffDate: report.cohortCutoffDate,
        underperformanceThresholdDisclosure: report.underperformanceThresholdDisclosure,
        filters: payload.filters,
        channelOptions: CHANNEL_OPTS,
        period: report.period,
        parsedParams: payload.params,
      })
    );
    expect(campaignHtml).toContain("Victoria Island Drop Push");
    expect(campaignHtml).toContain("Negative Margin");
    expect(campaignHtml).toContain("1.25x");
    expect(campaignHtml).toContain("Compare");
  });

  it("degrades cleanly to unavailable when Supabase env variables are absent", async () => {
    const spy = vi.spyOn(envMod, "hasPublicSupabaseEnv").mockReturnValue(false);
    try {
      const result = await getMarketingIntelligenceData({});
      expect(result.status).toBe("unavailable");
      expect(result.metadata.connected).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
