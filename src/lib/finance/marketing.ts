import {
  fetchDatasetContext,
  fetchMarketingDailyChannelMetrics,
  fetchMarketingPeriodMetrics,
  type DatasetContextInfo,
  type MarketingDailyChannelDbRow,
  type MarketingPeriodDbRow,
} from "../db/queries/reporting";
import {
  resolveReportingPeriod,
  type CompareMode,
  type PeriodPreset,
  type ResolvedReportingPeriod,
  type TimeBucket,
  type TimeGranularity,
} from "./period";
import { computeMetricDelta, type MetricDelta } from "./pnl";
import { d, pctOf, round2, toMoneyString, ZERO } from "./precision";

export type CampaignStatus = "active" | "completed" | "paused";
export type CampaignEffectiveLifecycle = CampaignStatus | "not_started";
export type CampaignLifecycleBucket =
  | "active_at_period_end"
  | "ended_in_period"
  | "paused_at_period_end"
  | "prior_campaign_refund_tail";
export type CampaignStatusFilter = CampaignStatus | "all";
export type MarketingSortField =
  | "spend"
  | "net_sales"
  | "roas"
  | "contribution"
  | "net_contribution"
  | "orders";

interface AttributionLineInput {
  channelId: string;
  channelSlug: string;
  channelName: string;
  isPaidChannel: boolean;
  spendAmount: string;
  impressions: number;
  clicks: number;
  attributedOrders: number;
  attributedGrossSalesExVat: string;
  attributedDiscountsExVat: string;
  attributedNetBeforeRefundsExVat: string;
  attributedRefundsExVat: string;
  attributedGrossCogs: string;
  attributedCogsReversed: string;
  attributedPaymentFees: string;
  cohortRefundsExVat: string;
  cohortCogsReversed: string;
  cohortPaymentFees: string;
}

interface ChannelMutableAcc {
  channelId: string;
  channelSlug: string;
  channelName: string;
  isPaidChannel: boolean;
  spend: ReturnType<typeof d>;
  impressions: number;
  clicks: number;
  orders: number;
  gross: ReturnType<typeof d>;
  discounts: ReturnType<typeof d>;
  netBeforeRefunds: ReturnType<typeof d>;
  periodRefunds: ReturnType<typeof d>;
  periodCogs: ReturnType<typeof d>;
  periodFees: ReturnType<typeof d>;
  cohortRefunds: ReturnType<typeof d>;
  cohortCogs: ReturnType<typeof d>;
  cohortFees: ReturnType<typeof d>;
}

export interface CampaignPerformanceRow {
  campaignId: string | null;
  campaignCode: string | null;
  campaignName: string;
  channelSlug: string;
  channelName: string;
  isPaidChannel: boolean;
  objective: string | null;
  /** Effective campaign lifecycle status as of period.endDate (without retroactive pause inference). */
  status: CampaignEffectiveLifecycle;
  /** Current dataset-close status stored in marketing_campaigns as of asOfDate. */
  datasetStatus: string | null;
  campaignStartDate: string | null;
  campaignEndDate: string | null;
  ranInPeriod: boolean;
  lifecycleBucket: CampaignLifecycleBucket;
  isZeroSpendRefundTail: boolean;
  isLifecycleDateDerived: boolean;
  spendAmount: string;
  impressions: number;
  clicks: number;
  ctrPct: string;
  cpc: string | null;
  attributedOrders: number;
  attributedGrossSales: string;
  attributedDiscounts: string;
  /** Period-Ledger (refund_date_wat) refunds; reconciles to P&L. */
  attributedRefunds: string;
  /** Period-Ledger Net Sales (order_date_wat net minus refund_date_wat refunds); reconciles to P&L. */
  attributedNetSales: string;
  attributedCogs: string;
  attributedMerchandiseGrossProfit: string;
  attributedMerchandiseGrossMarginPct: string;
  attributedPaymentFees: string;
  /** Period-Ledger ROAS (null strictly when spend == 0). */
  roas: string | null;
  breakevenRoas: string | null;
  cpa: string | null;
  contributionAfterCogsAndAdSpend: string;
  contributionBeforeAdSpendAfterFees: string;
  /** Period-Ledger Campaign Contribution After COGS, Ad Spend and Payment Fees. */
  netContributionAfterFees: string;
  /** Order-Cohort refunds recorded through cohortCutoffDate on orders placed inside [period.startDate, period.endDate]. */
  cohortRefunds: string;
  cohortNetSales: string;
  cohortCogs: string;
  cohortMerchandiseGrossProfit: string;
  cohortMerchandiseGrossMarginPct: string;
  cohortPaymentFees: string;
  /** Order-Cohort ROAS (primary campaign efficiency metric; null strictly when spend == 0). */
  cohortRoas: string | null;
  cohortBreakevenRoas: string | null;
  cohortContributionAfterCogsAndAdSpend: string;
  cohortContributionBeforeAdSpendAfterFees: string;
  /** Primary Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees. */
  cohortContributionAfterFees: string;
  isUnderperforming: boolean;
}

export interface ChannelPerformanceRow {
  channelId: string;
  channelSlug: string;
  channelName: string;
  isPaidChannel: boolean;
  spendAmount: string;
  impressions: number;
  clicks: number;
  ctrPct: string;
  cpc: string | null;
  attributedOrders: number;
  attributedGrossSales: string;
  attributedDiscounts: string;
  attributedRefunds: string;
  attributedNetSales: string;
  attributedCogs: string;
  attributedMerchandiseGrossProfit: string;
  attributedMerchandiseGrossMarginPct: string;
  attributedPaymentFees: string;
  roas: string | null;
  breakevenRoas: string | null;
  cpa: string | null;
  contributionAfterCogsAndAdSpend: string;
  contributionBeforeAdSpendAfterFees: string;
  netContributionAfterFees: string;
  cohortRefunds: string;
  cohortNetSales: string;
  cohortCogs: string;
  cohortMerchandiseGrossProfit: string;
  cohortMerchandiseGrossMarginPct: string;
  cohortPaymentFees: string;
  cohortRoas: string | null;
  cohortBreakevenRoas: string | null;
  cohortContributionAfterCogsAndAdSpend: string;
  cohortContributionBeforeAdSpendAfterFees: string;
  cohortContributionAfterFees: string;
}

export interface MarketingSummaryMetrics {
  totalPaidSpend: string;
  totalAttributedNetSales: string;
  attributedPaidNetSales: string;
  attributedOrganicNetSales: string;
  totalAttributedMerchandiseGrossProfit: string;
  paidAttributedMerchandiseGrossProfit: string;
  totalAttributedPaymentFees: string;
  paidAttributedPaymentFees: string;
  totalOrders: number;
  paidOrders: number;
  organicOrders: number;
  blendedRoas: string | null;
  paidRoas: string | null;
  blendedCpa: string | null;
  paidCpa: string | null;
  paidContributionAfterCogsAndAdSpend: string;
  paidNetContributionAfterFees: string;
  cohortTotalAttributedNetSales: string;
  cohortAttributedPaidNetSales: string;
  cohortAttributedOrganicNetSales: string;
  cohortTotalAttributedMerchandiseGrossProfit: string;
  cohortPaidAttributedMerchandiseGrossProfit: string;
  cohortTotalAttributedPaymentFees: string;
  cohortPaidAttributedPaymentFees: string;
  cohortBlendedRoas: string | null;
  cohortPaidRoas: string | null;
  cohortPaidContributionAfterCogsAndAdSpend: string;
  cohortPaidContributionAfterFees: string;
}

export interface MarketingTrendChannelPoint {
  channelId: string;
  channelSlug: string;
  channelName: string;
  isPaidChannel: boolean;
  spendAmount: string;
  impressions: number;
  clicks: number;
  attributedOrders: number;
  attributedNetSales: string;
  attributedMerchandiseGrossProfit: string;
  attributedPaymentFees: string;
  netContributionAfterFees: string;
  roas: string | null;
  cohortNetSales: string;
  cohortContributionAfterFees: string;
  cohortRoas: string | null;
}

export interface MarketingTrendBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  isPartial: boolean;
  totalPaidSpend: string;
  totalAttributedNetSales: string;
  attributedPaidNetSales: string;
  attributedOrganicNetSales: string;
  cohortTotalAttributedNetSales: string;
  cohortAttributedPaidNetSales: string;
  totalOrders: number;
  paidOrders: number;
  organicOrders: number;
  blendedRoas: string | null;
  paidRoas: string | null;
  cohortBlendedRoas: string | null;
  cohortPaidRoas: string | null;
  paidCpa: string | null;
  paidAttributedMerchandiseGrossProfit: string;
  paidContributionAfterCogsAndAdSpend: string;
  paidNetContributionAfterFees: string;
  cohortPaidContributionAfterFees: string;
  channels: MarketingTrendChannelPoint[];
}

export interface MarketingRatioDelta {
  current: string | null;
  previous: string | null;
  delta: string | null;
}

export interface MarketingAnalyticsReport {
  period: ResolvedReportingPeriod;
  cohortCutoffDate: string;
  attributionConventionNotice: string;
  cohortMethodologyDisclosure: string;
  underperformanceThresholdDisclosure: string;
  appliedFilters: {
    channelSlug: string | null;
    campaignStatus: CampaignStatusFilter;
  };
  summary: MarketingSummaryMetrics;
  comparisonSummary: MarketingSummaryMetrics | null;
  kpisWithComparison: {
    totalPaidSpend: MetricDelta;
    totalAttributedNetSales: MetricDelta;
    attributedPaidNetSales: MetricDelta;
    attributedOrganicNetSales: MetricDelta;
    paidAttributedMerchandiseGrossProfit: MetricDelta;
    paidContributionAfterCogsAndAdSpend: MetricDelta;
    paidNetContributionAfterFees: MetricDelta;
    cohortAttributedPaidNetSales: MetricDelta;
    cohortPaidContributionAfterCogsAndAdSpend: MetricDelta;
    cohortPaidContributionAfterFees: MetricDelta;
    totalOrders: {
      current: number;
      previous: number | null;
      delta: number | null;
      deltaPct: string | null;
    };
    paidOrders: {
      current: number;
      previous: number | null;
      delta: number | null;
      deltaPct: string | null;
    };
    paidRoas: MarketingRatioDelta;
    blendedRoas: MarketingRatioDelta;
    cohortPaidRoas: MarketingRatioDelta;
    cohortBlendedRoas: MarketingRatioDelta;
    paidCpa: {
      current: string | null;
      previous: string | null;
      deltaAmount: string | null;
      deltaPct: string | null;
    };
  };
  trend: MarketingTrendBucket[];
  channels: ChannelPerformanceRow[];
  campaigns: CampaignPerformanceRow[];
  filteredCampaignSummary: {
    count: number;
    spendAmount: string;
    attributedOrders: number;
    attributedNetSales: string;
    netContributionAfterFees: string;
    cohortNetSales: string;
    cohortContributionAfterFees: string;
    underperformingCount: number;
    activeUnderperformingCount: number;
    endedUnderperformingCount: number;
  };
}

export const ATTRIBUTION_CONVENTION_NOTICE =
  "Deterministic Single-Touch Last-Click Attribution: each order maps to at most one marketing channel and optional campaign (never double-counting order revenue). Period-Ledger Net Sales subtract refund-date reversals (reconciling 1:1 with P&L Net Merchandise Sales); Order-Cohort ROAS and Campaign Contribution After COGS, Ad Spend and Payment Fees pair window orders strictly against associated refunds recorded through the dataset reporting cutoff rather than causal incrementality.";

export function buildCohortCutoffDisclosure(
  cohortStartDate: string,
  cohortEndDate: string,
  cutoffDate: string
): string {
  return `Order-Cohort window covers attributed orders placed ${cohortStartDate} to ${cohortEndDate}, net of associated refunds, restocked COGS reversals, and payment-fee reversals recorded through the dataset reporting cutoff (${cutoffDate}). Historical campaign lifecycle reflects start_date and end_date (current 'paused' status applies only at dataset close because no paused_at date exists in schema); cohort metrics may change if subsequent refunds occur after ${cutoffDate}.`;
}

export const UNDERPERFORMANCE_THRESHOLD_DISCLOSURE =
  "Campaign Profitability Threshold: paid campaigns (ad spend > ₦0) are flagged as underperforming when Order-Cohort Campaign Contribution After COGS, Ad Spend and Payment Fees <= ₦0.00 (equivalently, Order-Cohort ROAS <= dynamic breakeven ROAS). Zero-spend refund tails are excluded from ROI failure alerts, and this measure does not represent full net profit because zone courier settlements (COURIER_LAGOS, COURIER_INTERSTATE) and fixed operating expenses are excluded.";

function computeUnitMetrics(acc: {
  spend: ReturnType<typeof d>;
  impressions: number;
  clicks: number;
  orders: number;
  gross: ReturnType<typeof d>;
  discounts: ReturnType<typeof d>;
  refunds: ReturnType<typeof d>;
  cogs: ReturnType<typeof d>;
  fees: ReturnType<typeof d>;
}) {
  const netSales = acc.gross.minus(acc.discounts).minus(acc.refunds);
  const merchGp = netSales.minus(acc.cogs);
  const contribAfterCogsAndSpend = merchGp.minus(acc.spend);
  const contribBeforeSpendAfterFees = merchGp.minus(acc.fees);
  const netContribAfterFees = contribBeforeSpendAfterFees.minus(acc.spend);
  const ctrPct =
    acc.impressions > 0
      ? round2(d(acc.clicks).mul(100).div(acc.impressions)).toFixed(2)
      : "0.00";
  const cpc =
    acc.clicks > 0 && acc.spend.gt(ZERO) ? toMoneyString(acc.spend.div(acc.clicks)) : null;
  const roas = acc.spend.gt(ZERO) ? round2(netSales.div(acc.spend)).toFixed(2) : null;
  const breakevenRoas =
    netSales.gt(ZERO) && contribBeforeSpendAfterFees.gt(ZERO)
      ? round2(netSales.div(contribBeforeSpendAfterFees)).toFixed(2)
      : null;
  const cpa =
    acc.orders > 0 && acc.spend.gt(ZERO) ? toMoneyString(acc.spend.div(acc.orders)) : null;

  return {
    netSales,
    merchGp,
    contribAfterCogsAndSpend,
    contribBeforeSpendAfterFees,
    netContribAfterFees,
    ctrPct,
    cpc,
    roas,
    breakevenRoas,
    cpa,
  };
}

function computeDualUnitMetrics(acc: {
  spend: ReturnType<typeof d>;
  impressions: number;
  clicks: number;
  orders: number;
  gross: ReturnType<typeof d>;
  discounts: ReturnType<typeof d>;
  periodRefunds: ReturnType<typeof d>;
  periodCogs: ReturnType<typeof d>;
  periodFees: ReturnType<typeof d>;
  cohortRefunds: ReturnType<typeof d>;
  cohortCogs: ReturnType<typeof d>;
  cohortFees: ReturnType<typeof d>;
}) {
  const periodMetrics = computeUnitMetrics({
    spend: acc.spend,
    impressions: acc.impressions,
    clicks: acc.clicks,
    orders: acc.orders,
    gross: acc.gross,
    discounts: acc.discounts,
    refunds: acc.periodRefunds,
    cogs: acc.periodCogs,
    fees: acc.periodFees,
  });
  const cohortMetrics = computeUnitMetrics({
    spend: acc.spend,
    impressions: acc.impressions,
    clicks: acc.clicks,
    orders: acc.orders,
    gross: acc.gross,
    discounts: acc.discounts,
    refunds: acc.cohortRefunds,
    cogs: acc.cohortCogs,
    fees: acc.cohortFees,
  });
  return { periodMetrics, cohortMetrics };
}

export function resolveCampaignPeriodLifecycle(params: {
  startDate: string | null;
  endDate: string | null;
  currentDatasetStatus: string | null;
  periodStartDate: string;
  periodEndDate: string;
  cutoffDate: string;
  hasSpend: boolean;
  attributedOrders: number;
  periodRefunds: ReturnType<typeof d>;
}): {
  ranInPeriod: boolean;
  effectiveStatus: CampaignEffectiveLifecycle;
  lifecycleBucket: CampaignLifecycleBucket;
  isZeroSpendRefundTail: boolean;
  isLifecycleDateDerived: boolean;
} {
  const {
    startDate,
    endDate,
    currentDatasetStatus,
    periodStartDate,
    periodEndDate,
    cutoffDate,
    hasSpend,
    attributedOrders,
    periodRefunds,
  } = params;

  const isZeroSpendRefundTail =
    !hasSpend && attributedOrders === 0 && periodRefunds.gt(ZERO);

  const ranInPeriod =
    startDate !== null
      ? startDate <= periodEndDate && (endDate === null || endDate >= periodStartDate)
      : hasSpend || attributedOrders > 0;

  let effectiveStatus: CampaignEffectiveLifecycle;
  let isLifecycleDateDerived = false;

  if (startDate !== null && periodEndDate < startDate) {
    effectiveStatus = "not_started";
    isLifecycleDateDerived = true;
  } else if (endDate !== null && endDate < periodEndDate) {
    effectiveStatus = "completed";
    isLifecycleDateDerived = true;
  } else if (periodEndDate === cutoffDate && currentDatasetStatus === "paused") {
    // Only apply current 'paused' at dataset close; schema lacks paused_at for historical dates
    effectiveStatus = "paused";
  } else if (
    endDate === null &&
    currentDatasetStatus === "completed" &&
    periodEndDate === cutoffDate
  ) {
    effectiveStatus = "completed";
  } else if (startDate === null && currentDatasetStatus === "completed") {
    effectiveStatus = "completed";
  } else {
    effectiveStatus = "active";
    if (startDate !== null) {
      isLifecycleDateDerived = true;
    }
  }

  let lifecycleBucket: CampaignLifecycleBucket;
  if (isZeroSpendRefundTail || (!ranInPeriod && !hasSpend && attributedOrders === 0)) {
    lifecycleBucket = "prior_campaign_refund_tail";
  } else if (effectiveStatus === "active") {
    lifecycleBucket = "active_at_period_end";
  } else if (effectiveStatus === "paused") {
    lifecycleBucket = "paused_at_period_end";
  } else {
    lifecycleBucket = "ended_in_period";
  }

  return {
    ranInPeriod,
    effectiveStatus,
    lifecycleBucket,
    isZeroSpendRefundTail,
    isLifecycleDateDerived,
  };
}

function aggregateChannelsAndSummary(lines: readonly AttributionLineInput[]): {
  summary: MarketingSummaryMetrics;
  channels: ChannelPerformanceRow[];
} {
  const channelMap = new Map<string, ChannelMutableAcc>();

  let totalPaidSpend = ZERO;
  let totalOrders = 0;
  let paidOrders = 0;
  let organicOrders = 0;
  let paidNetSales = ZERO;
  let organicNetSales = ZERO;
  let paidGrossProfit = ZERO;
  let paidFees = ZERO;
  let totalFees = ZERO;
  let totalGrossProfit = ZERO;

  let cohortPaidNetSales = ZERO;
  let cohortOrganicNetSales = ZERO;
  let cohortPaidGrossProfit = ZERO;
  let cohortTotalGrossProfit = ZERO;
  let cohortPaidFees = ZERO;
  let cohortTotalFees = ZERO;

  for (const r of lines) {
    const spend = d(r.spendAmount);
    const gross = d(r.attributedGrossSalesExVat);
    const discounts = d(r.attributedDiscountsExVat);
    const netBeforeRefunds = d(r.attributedNetBeforeRefundsExVat);

    const periodRefunds = d(r.attributedRefundsExVat);
    const periodNetSales = netBeforeRefunds.minus(periodRefunds);
    const periodCogs = d(r.attributedGrossCogs).minus(d(r.attributedCogsReversed));
    const periodMerchGp = periodNetSales.minus(periodCogs);
    const periodFees = d(r.attributedPaymentFees);

    const cohortRefunds = d(r.cohortRefundsExVat);
    const cohortNetSales = netBeforeRefunds.minus(cohortRefunds);
    const cohortCogs = d(r.attributedGrossCogs).minus(d(r.cohortCogsReversed));
    const cohortMerchGp = cohortNetSales.minus(cohortCogs);
    const cohortFees = d(r.cohortPaymentFees);

    if (r.isPaidChannel) {
      totalPaidSpend = totalPaidSpend.plus(spend);
      paidOrders += r.attributedOrders;
      paidNetSales = paidNetSales.plus(periodNetSales);
      paidGrossProfit = paidGrossProfit.plus(periodMerchGp);
      paidFees = paidFees.plus(periodFees);
      cohortPaidNetSales = cohortPaidNetSales.plus(cohortNetSales);
      cohortPaidGrossProfit = cohortPaidGrossProfit.plus(cohortMerchGp);
      cohortPaidFees = cohortPaidFees.plus(cohortFees);
    } else {
      organicOrders += r.attributedOrders;
      organicNetSales = organicNetSales.plus(periodNetSales);
      cohortOrganicNetSales = cohortOrganicNetSales.plus(cohortNetSales);
    }
    totalOrders += r.attributedOrders;
    totalFees = totalFees.plus(periodFees);
    totalGrossProfit = totalGrossProfit.plus(periodMerchGp);
    cohortTotalFees = cohortTotalFees.plus(cohortFees);
    cohortTotalGrossProfit = cohortTotalGrossProfit.plus(cohortMerchGp);

    const ch = channelMap.get(r.channelId) ?? {
      channelId: r.channelId,
      channelSlug: r.channelSlug,
      channelName: r.channelName,
      isPaidChannel: r.isPaidChannel,
      spend: ZERO,
      impressions: 0,
      clicks: 0,
      orders: 0,
      gross: ZERO,
      discounts: ZERO,
      netBeforeRefunds: ZERO,
      periodRefunds: ZERO,
      periodCogs: ZERO,
      periodFees: ZERO,
      cohortRefunds: ZERO,
      cohortCogs: ZERO,
      cohortFees: ZERO,
    };
    ch.spend = ch.spend.plus(spend);
    ch.impressions += r.impressions;
    ch.clicks += r.clicks;
    ch.orders += r.attributedOrders;
    ch.gross = ch.gross.plus(gross);
    ch.discounts = ch.discounts.plus(discounts);
    ch.netBeforeRefunds = ch.netBeforeRefunds.plus(netBeforeRefunds);
    ch.periodRefunds = ch.periodRefunds.plus(periodRefunds);
    ch.periodCogs = ch.periodCogs.plus(periodCogs);
    ch.periodFees = ch.periodFees.plus(periodFees);
    ch.cohortRefunds = ch.cohortRefunds.plus(cohortRefunds);
    ch.cohortCogs = ch.cohortCogs.plus(cohortCogs);
    ch.cohortFees = ch.cohortFees.plus(cohortFees);
    channelMap.set(r.channelId, ch);
  }

  const channels: ChannelPerformanceRow[] = Array.from(channelMap.values())
    .map((ch) => {
      const { periodMetrics, cohortMetrics } = computeDualUnitMetrics(ch);
      return {
        channelId: ch.channelId,
        channelSlug: ch.channelSlug,
        channelName: ch.channelName,
        isPaidChannel: ch.isPaidChannel,
        spendAmount: toMoneyString(ch.spend),
        impressions: ch.impressions,
        clicks: ch.clicks,
        ctrPct: periodMetrics.ctrPct,
        cpc: periodMetrics.cpc,
        attributedOrders: ch.orders,
        attributedGrossSales: toMoneyString(ch.gross),
        attributedDiscounts: toMoneyString(ch.discounts),
        attributedRefunds: toMoneyString(ch.periodRefunds),
        attributedNetSales: toMoneyString(periodMetrics.netSales),
        attributedCogs: toMoneyString(ch.periodCogs),
        attributedMerchandiseGrossProfit: toMoneyString(periodMetrics.merchGp),
        attributedMerchandiseGrossMarginPct: pctOf(periodMetrics.merchGp, periodMetrics.netSales),
        attributedPaymentFees: toMoneyString(ch.periodFees),
        roas: periodMetrics.roas,
        breakevenRoas: periodMetrics.breakevenRoas,
        cpa: periodMetrics.cpa,
        contributionAfterCogsAndAdSpend: toMoneyString(periodMetrics.contribAfterCogsAndSpend),
        contributionBeforeAdSpendAfterFees: toMoneyString(
          periodMetrics.contribBeforeSpendAfterFees
        ),
        netContributionAfterFees: toMoneyString(periodMetrics.netContribAfterFees),
        cohortRefunds: toMoneyString(ch.cohortRefunds),
        cohortNetSales: toMoneyString(cohortMetrics.netSales),
        cohortCogs: toMoneyString(ch.cohortCogs),
        cohortMerchandiseGrossProfit: toMoneyString(cohortMetrics.merchGp),
        cohortMerchandiseGrossMarginPct: pctOf(cohortMetrics.merchGp, cohortMetrics.netSales),
        cohortPaymentFees: toMoneyString(ch.cohortFees),
        cohortRoas: cohortMetrics.roas,
        cohortBreakevenRoas: cohortMetrics.breakevenRoas,
        cohortContributionAfterCogsAndAdSpend: toMoneyString(
          cohortMetrics.contribAfterCogsAndSpend
        ),
        cohortContributionBeforeAdSpendAfterFees: toMoneyString(
          cohortMetrics.contribBeforeSpendAfterFees
        ),
        cohortContributionAfterFees: toMoneyString(cohortMetrics.netContribAfterFees),
      };
    })
    .sort((a, b) => d(b.attributedNetSales).cmp(d(a.attributedNetSales)));

  const totalNetSales = paidNetSales.plus(organicNetSales);
  const paidContribBeforeFees = paidGrossProfit.minus(totalPaidSpend);
  const paidNetContribAfterFees = paidContribBeforeFees.minus(paidFees);

  const cohortTotalNetSales = cohortPaidNetSales.plus(cohortOrganicNetSales);
  const cohortPaidContribBeforeFees = cohortPaidGrossProfit.minus(totalPaidSpend);
  const cohortPaidContribAfterFees = cohortPaidContribBeforeFees.minus(cohortPaidFees);

  const summary: MarketingSummaryMetrics = {
    totalPaidSpend: toMoneyString(totalPaidSpend),
    totalAttributedNetSales: toMoneyString(totalNetSales),
    attributedPaidNetSales: toMoneyString(paidNetSales),
    attributedOrganicNetSales: toMoneyString(organicNetSales),
    totalAttributedMerchandiseGrossProfit: toMoneyString(totalGrossProfit),
    paidAttributedMerchandiseGrossProfit: toMoneyString(paidGrossProfit),
    totalAttributedPaymentFees: toMoneyString(totalFees),
    paidAttributedPaymentFees: toMoneyString(paidFees),
    totalOrders,
    paidOrders,
    organicOrders,
    blendedRoas: totalPaidSpend.gt(ZERO)
      ? round2(totalNetSales.div(totalPaidSpend)).toFixed(2)
      : null,
    paidRoas: totalPaidSpend.gt(ZERO)
      ? round2(paidNetSales.div(totalPaidSpend)).toFixed(2)
      : null,
    blendedCpa:
      totalOrders > 0 && totalPaidSpend.gt(ZERO)
        ? toMoneyString(totalPaidSpend.div(totalOrders))
        : null,
    paidCpa:
      paidOrders > 0 && totalPaidSpend.gt(ZERO)
        ? toMoneyString(totalPaidSpend.div(paidOrders))
        : null,
    paidContributionAfterCogsAndAdSpend: toMoneyString(paidContribBeforeFees),
    paidNetContributionAfterFees: toMoneyString(paidNetContribAfterFees),
    cohortTotalAttributedNetSales: toMoneyString(cohortTotalNetSales),
    cohortAttributedPaidNetSales: toMoneyString(cohortPaidNetSales),
    cohortAttributedOrganicNetSales: toMoneyString(cohortOrganicNetSales),
    cohortTotalAttributedMerchandiseGrossProfit: toMoneyString(cohortTotalGrossProfit),
    cohortPaidAttributedMerchandiseGrossProfit: toMoneyString(cohortPaidGrossProfit),
    cohortTotalAttributedPaymentFees: toMoneyString(cohortTotalFees),
    cohortPaidAttributedPaymentFees: toMoneyString(cohortPaidFees),
    cohortBlendedRoas: totalPaidSpend.gt(ZERO)
      ? round2(cohortTotalNetSales.div(totalPaidSpend)).toFixed(2)
      : null,
    cohortPaidRoas: totalPaidSpend.gt(ZERO)
      ? round2(cohortPaidNetSales.div(totalPaidSpend)).toFixed(2)
      : null,
    cohortPaidContributionAfterCogsAndAdSpend: toMoneyString(cohortPaidContribBeforeFees),
    cohortPaidContributionAfterFees: toMoneyString(cohortPaidContribAfterFees),
  };

  return { summary, channels };
}

function fromPeriodDbRow(r: MarketingPeriodDbRow): AttributionLineInput {
  return {
    channelId: r.channel_id,
    channelSlug: r.channel_slug,
    channelName: r.channel_name,
    isPaidChannel: r.is_paid_channel,
    spendAmount: r.spend_amount,
    impressions: r.impressions,
    clicks: r.clicks,
    attributedOrders: r.attributed_orders,
    attributedGrossSalesExVat: r.attributed_gross_sales_ex_vat,
    attributedDiscountsExVat: r.attributed_discounts_ex_vat,
    attributedNetBeforeRefundsExVat: r.attributed_net_before_refunds_ex_vat,
    attributedRefundsExVat: r.attributed_refunds_ex_vat,
    attributedGrossCogs: r.attributed_gross_cogs,
    attributedCogsReversed: r.attributed_cogs_reversed,
    attributedPaymentFees: r.attributed_payment_fees,
    cohortRefundsExVat: r.cohort_refunds_ex_vat,
    cohortCogsReversed: r.cohort_cogs_reversed,
    cohortPaymentFees: r.cohort_payment_fees,
  };
}

function fromDailyChannelDbRow(r: MarketingDailyChannelDbRow): AttributionLineInput {
  return {
    channelId: r.channel_id,
    channelSlug: r.channel_slug,
    channelName: r.channel_name,
    isPaidChannel: r.is_paid_channel,
    spendAmount: r.spend_amount,
    impressions: r.impressions,
    clicks: r.clicks,
    attributedOrders: r.attributed_orders,
    attributedGrossSalesExVat: r.attributed_gross_sales_ex_vat,
    attributedDiscountsExVat: r.attributed_discounts_ex_vat,
    attributedNetBeforeRefundsExVat: r.attributed_net_before_refunds_ex_vat,
    attributedRefundsExVat: r.attributed_refunds_ex_vat,
    attributedGrossCogs: r.attributed_gross_cogs,
    attributedCogsReversed: r.attributed_cogs_reversed,
    attributedPaymentFees: r.attributed_payment_fees,
    cohortRefundsExVat: r.cohort_refunds_ex_vat,
    cohortCogsReversed: r.cohort_cogs_reversed,
    cohortPaymentFees: r.cohort_payment_fees,
  };
}

function computeNullableRatioDelta(
  current: string | null,
  previous: string | null
): MarketingRatioDelta {
  if (current === null || previous === null) {
    return { current, previous, delta: null };
  }
  return {
    current,
    previous,
    delta: round2(d(current).minus(d(previous))).toFixed(2),
  };
}

function computeNullableMoneyDelta(current: string | null, previous: string | null) {
  if (current === null || previous === null) {
    return { current, previous, deltaAmount: null, deltaPct: null };
  }
  const res = computeMetricDelta(current, previous);
  return {
    current: res.current,
    previous: res.previous,
    deltaAmount: res.deltaAmount,
    deltaPct: res.deltaPct,
  };
}

function computeIntDelta(current: number, previous: number | null) {
  const delta = previous !== null ? current - previous : null;
  const deltaPct =
    previous !== null && previous > 0
      ? round2(d(delta!).mul(100).div(previous)).toFixed(2)
      : null;
  return { current, previous, delta, deltaPct };
}

export function buildMarketingAnalyticsFromRows(params: {
  period: ResolvedReportingPeriod;
  cohortCutoffDate?: string;
  rows: readonly MarketingPeriodDbRow[];
  dailyChannelRows?: readonly MarketingDailyChannelDbRow[];
  comparisonPeriodRows?: readonly MarketingPeriodDbRow[];
  channelSlugFilter?: string;
  campaignStatusFilter?: CampaignStatusFilter;
  sortBy?: MarketingSortField;
  limit?: number;
}): MarketingAnalyticsReport {
  const cohortCutoffDate = params.cohortCutoffDate ?? params.period.endDate;
  const { summary, channels } = aggregateChannelsAndSummary(params.rows.map(fromPeriodDbRow));

  const allCampaigns: CampaignPerformanceRow[] = [];
  for (const r of params.rows) {
    if (r.campaign_id === null) continue;
    const spend = d(r.spend_amount);
    const gross = d(r.attributed_gross_sales_ex_vat);
    const discounts = d(r.attributed_discounts_ex_vat);
    const periodRefunds = d(r.attributed_refunds_ex_vat);
    const periodCogs = d(r.attributed_gross_cogs).minus(d(r.attributed_cogs_reversed));
    const periodFees = d(r.attributed_payment_fees);
    const cohortRefunds = d(r.cohort_refunds_ex_vat);
    const cohortCogs = d(r.attributed_gross_cogs).minus(d(r.cohort_cogs_reversed));
    const cohortFees = d(r.cohort_payment_fees);

    const { periodMetrics, cohortMetrics } = computeDualUnitMetrics({
      spend,
      impressions: r.impressions,
      clicks: r.clicks,
      orders: r.attributed_orders,
      gross,
      discounts,
      periodRefunds,
      periodCogs,
      periodFees,
      cohortRefunds,
      cohortCogs,
      cohortFees,
    });

    const lifecycle = resolveCampaignPeriodLifecycle({
      startDate: r.campaign_start_date,
      endDate: r.campaign_end_date,
      currentDatasetStatus: r.campaign_status,
      periodStartDate: params.period.startDate,
      periodEndDate: params.period.endDate,
      cutoffDate: cohortCutoffDate,
      hasSpend: spend.gt(ZERO),
      attributedOrders: r.attributed_orders,
      periodRefunds,
    });

    // Strict Order-Cohort underperformance: paid campaign (spend > 0) not breaking even after COGS & fees;
    // zero-spend refund tails are explicitly excluded.
    const isUnderperforming =
      r.is_paid_channel &&
      spend.gt(ZERO) &&
      !lifecycle.isZeroSpendRefundTail &&
      cohortMetrics.netContribAfterFees.lte(ZERO);

    allCampaigns.push({
      campaignId: r.campaign_id,
      campaignCode: r.campaign_code,
      campaignName: r.campaign_name ?? r.channel_name,
      channelSlug: r.channel_slug,
      channelName: r.channel_name,
      isPaidChannel: r.is_paid_channel,
      objective: r.campaign_objective,
      status: lifecycle.effectiveStatus,
      datasetStatus: r.campaign_status,
      campaignStartDate: r.campaign_start_date,
      campaignEndDate: r.campaign_end_date,
      ranInPeriod: lifecycle.ranInPeriod,
      lifecycleBucket: lifecycle.lifecycleBucket,
      isZeroSpendRefundTail: lifecycle.isZeroSpendRefundTail,
      isLifecycleDateDerived: lifecycle.isLifecycleDateDerived,
      spendAmount: toMoneyString(spend),
      impressions: r.impressions,
      clicks: r.clicks,
      ctrPct: periodMetrics.ctrPct,
      cpc: periodMetrics.cpc,
      attributedOrders: r.attributed_orders,
      attributedGrossSales: toMoneyString(gross),
      attributedDiscounts: toMoneyString(discounts),
      attributedRefunds: toMoneyString(periodRefunds),
      attributedNetSales: toMoneyString(periodMetrics.netSales),
      attributedCogs: toMoneyString(periodCogs),
      attributedMerchandiseGrossProfit: toMoneyString(periodMetrics.merchGp),
      attributedMerchandiseGrossMarginPct: pctOf(periodMetrics.merchGp, periodMetrics.netSales),
      attributedPaymentFees: toMoneyString(periodFees),
      roas: periodMetrics.roas,
      breakevenRoas: periodMetrics.breakevenRoas,
      cpa: periodMetrics.cpa,
      contributionAfterCogsAndAdSpend: toMoneyString(periodMetrics.contribAfterCogsAndSpend),
      contributionBeforeAdSpendAfterFees: toMoneyString(
        periodMetrics.contribBeforeSpendAfterFees
      ),
      netContributionAfterFees: toMoneyString(periodMetrics.netContribAfterFees),
      cohortRefunds: toMoneyString(cohortRefunds),
      cohortNetSales: toMoneyString(cohortMetrics.netSales),
      cohortCogs: toMoneyString(cohortCogs),
      cohortMerchandiseGrossProfit: toMoneyString(cohortMetrics.merchGp),
      cohortMerchandiseGrossMarginPct: pctOf(cohortMetrics.merchGp, cohortMetrics.netSales),
      cohortPaymentFees: toMoneyString(cohortFees),
      cohortRoas: cohortMetrics.roas,
      cohortBreakevenRoas: cohortMetrics.breakevenRoas,
      cohortContributionAfterCogsAndAdSpend: toMoneyString(
        cohortMetrics.contribAfterCogsAndSpend
      ),
      cohortContributionBeforeAdSpendAfterFees: toMoneyString(
        cohortMetrics.contribBeforeSpendAfterFees
      ),
      cohortContributionAfterFees: toMoneyString(cohortMetrics.netContribAfterFees),
      isUnderperforming,
    });
  }

  const normalizedStatusFilter: CampaignStatusFilter = params.campaignStatusFilter ?? "all";
  let campaigns = allCampaigns.filter((c) => {
    if (params.channelSlugFilter && c.channelSlug !== params.channelSlugFilter) return false;
    if (normalizedStatusFilter !== "all" && c.status !== normalizedStatusFilter) return false;
    return true;
  });

  const sortBy: MarketingSortField = params.sortBy ?? "net_sales";
  campaigns.sort((a, b) => {
    if (sortBy === "spend") return d(b.spendAmount).cmp(d(a.spendAmount));
    if (sortBy === "orders") return b.attributedOrders - a.attributedOrders;
    if (sortBy === "contribution")
      return d(b.cohortContributionAfterCogsAndAdSpend).cmp(
        d(a.cohortContributionAfterCogsAndAdSpend)
      );
    if (sortBy === "net_contribution")
      return d(b.cohortContributionAfterFees).cmp(d(a.cohortContributionAfterFees));
    if (sortBy === "roas") return d(b.cohortRoas ?? "0").cmp(d(a.cohortRoas ?? "0"));
    return d(b.attributedNetSales).cmp(d(a.attributedNetSales));
  });

  if (params.limit && params.limit > 0) {
    campaigns = campaigns.slice(0, params.limit);
  }

  const filteredSpend = campaigns.reduce((s, c) => s.plus(d(c.spendAmount)), ZERO);
  const filteredNet = campaigns.reduce((s, c) => s.plus(d(c.attributedNetSales)), ZERO);
  const filteredContrib = campaigns.reduce(
    (s, c) => s.plus(d(c.netContributionAfterFees)),
    ZERO
  );
  const filteredCohortNet = campaigns.reduce((s, c) => s.plus(d(c.cohortNetSales)), ZERO);
  const filteredCohortContrib = campaigns.reduce(
    (s, c) => s.plus(d(c.cohortContributionAfterFees)),
    ZERO
  );
  const filteredOrders = campaigns.reduce((s, c) => s + c.attributedOrders, 0);
  const underperformingCount = campaigns.filter((c) => c.isUnderperforming).length;
  const activeUnderperformingCount = campaigns.filter(
    (c) => c.isUnderperforming && c.lifecycleBucket === "active_at_period_end"
  ).length;
  const endedUnderperformingCount = campaigns.filter(
    (c) => c.isUnderperforming && c.lifecycleBucket === "ended_in_period"
  ).length;

  let comparisonSummary: MarketingSummaryMetrics | null = null;
  if (params.comparisonPeriodRows) {
    comparisonSummary = aggregateChannelsAndSummary(
      params.comparisonPeriodRows.map(fromPeriodDbRow)
    ).summary;
  } else if (
    params.dailyChannelRows &&
    params.period.comparison.available &&
    params.period.comparison.startDate &&
    params.period.comparison.endDate
  ) {
    const compStart = params.period.comparison.startDate;
    const compEnd = params.period.comparison.endDate;
    const compLines = params.dailyChannelRows
      .filter((r) => r.report_date >= compStart && r.report_date <= compEnd)
      .map(fromDailyChannelDbRow);
    comparisonSummary = aggregateChannelsAndSummary(compLines).summary;
  }

  const trend: MarketingTrendBucket[] = params.dailyChannelRows
    ? params.period.buckets.map((b: TimeBucket) => {
        const bucketLines = params.dailyChannelRows!
          .filter((r) => r.report_date >= b.startDate && r.report_date <= b.endDate)
          .map(fromDailyChannelDbRow);
        const blk = aggregateChannelsAndSummary(bucketLines);
        return {
          key: b.key,
          label: b.label,
          startDate: b.startDate,
          endDate: b.endDate,
          isPartial: b.isPartial,
          totalPaidSpend: blk.summary.totalPaidSpend,
          totalAttributedNetSales: blk.summary.totalAttributedNetSales,
          attributedPaidNetSales: blk.summary.attributedPaidNetSales,
          attributedOrganicNetSales: blk.summary.attributedOrganicNetSales,
          cohortTotalAttributedNetSales: blk.summary.cohortTotalAttributedNetSales,
          cohortAttributedPaidNetSales: blk.summary.cohortAttributedPaidNetSales,
          totalOrders: blk.summary.totalOrders,
          paidOrders: blk.summary.paidOrders,
          organicOrders: blk.summary.organicOrders,
          blendedRoas: blk.summary.blendedRoas,
          paidRoas: blk.summary.paidRoas,
          cohortBlendedRoas: blk.summary.cohortBlendedRoas,
          cohortPaidRoas: blk.summary.cohortPaidRoas,
          paidCpa: blk.summary.paidCpa,
          paidAttributedMerchandiseGrossProfit: blk.summary.paidAttributedMerchandiseGrossProfit,
          paidContributionAfterCogsAndAdSpend: blk.summary.paidContributionAfterCogsAndAdSpend,
          paidNetContributionAfterFees: blk.summary.paidNetContributionAfterFees,
          cohortPaidContributionAfterFees: blk.summary.cohortPaidContributionAfterFees,
          channels: blk.channels.map((ch) => ({
            channelId: ch.channelId,
            channelSlug: ch.channelSlug,
            channelName: ch.channelName,
            isPaidChannel: ch.isPaidChannel,
            spendAmount: ch.spendAmount,
            impressions: ch.impressions,
            clicks: ch.clicks,
            attributedOrders: ch.attributedOrders,
            attributedNetSales: ch.attributedNetSales,
            attributedMerchandiseGrossProfit: ch.attributedMerchandiseGrossProfit,
            attributedPaymentFees: ch.attributedPaymentFees,
            netContributionAfterFees: ch.netContributionAfterFees,
            roas: ch.roas,
            cohortNetSales: ch.cohortNetSales,
            cohortContributionAfterFees: ch.cohortContributionAfterFees,
            cohortRoas: ch.cohortRoas,
          })),
        };
      })
    : [];

  return {
    period: params.period,
    cohortCutoffDate,
    attributionConventionNotice: ATTRIBUTION_CONVENTION_NOTICE,
    cohortMethodologyDisclosure: buildCohortCutoffDisclosure(
      params.period.startDate,
      params.period.endDate,
      cohortCutoffDate
    ),
    underperformanceThresholdDisclosure: UNDERPERFORMANCE_THRESHOLD_DISCLOSURE,
    appliedFilters: {
      channelSlug: params.channelSlugFilter ?? null,
      campaignStatus: normalizedStatusFilter,
    },
    summary,
    comparisonSummary,
    kpisWithComparison: {
      totalPaidSpend: computeMetricDelta(
        summary.totalPaidSpend,
        comparisonSummary?.totalPaidSpend ?? null
      ),
      totalAttributedNetSales: computeMetricDelta(
        summary.totalAttributedNetSales,
        comparisonSummary?.totalAttributedNetSales ?? null
      ),
      attributedPaidNetSales: computeMetricDelta(
        summary.attributedPaidNetSales,
        comparisonSummary?.attributedPaidNetSales ?? null
      ),
      attributedOrganicNetSales: computeMetricDelta(
        summary.attributedOrganicNetSales,
        comparisonSummary?.attributedOrganicNetSales ?? null
      ),
      paidAttributedMerchandiseGrossProfit: computeMetricDelta(
        summary.paidAttributedMerchandiseGrossProfit,
        comparisonSummary?.paidAttributedMerchandiseGrossProfit ?? null
      ),
      paidContributionAfterCogsAndAdSpend: computeMetricDelta(
        summary.paidContributionAfterCogsAndAdSpend,
        comparisonSummary?.paidContributionAfterCogsAndAdSpend ?? null
      ),
      paidNetContributionAfterFees: computeMetricDelta(
        summary.paidNetContributionAfterFees,
        comparisonSummary?.paidNetContributionAfterFees ?? null
      ),
      cohortAttributedPaidNetSales: computeMetricDelta(
        summary.cohortAttributedPaidNetSales,
        comparisonSummary?.cohortAttributedPaidNetSales ?? null
      ),
      cohortPaidContributionAfterCogsAndAdSpend: computeMetricDelta(
        summary.cohortPaidContributionAfterCogsAndAdSpend,
        comparisonSummary?.cohortPaidContributionAfterCogsAndAdSpend ?? null
      ),
      cohortPaidContributionAfterFees: computeMetricDelta(
        summary.cohortPaidContributionAfterFees,
        comparisonSummary?.cohortPaidContributionAfterFees ?? null
      ),
      totalOrders: computeIntDelta(summary.totalOrders, comparisonSummary?.totalOrders ?? null),
      paidOrders: computeIntDelta(summary.paidOrders, comparisonSummary?.paidOrders ?? null),
      paidRoas: computeNullableRatioDelta(
        summary.paidRoas,
        comparisonSummary?.paidRoas ?? null
      ),
      blendedRoas: computeNullableRatioDelta(
        summary.blendedRoas,
        comparisonSummary?.blendedRoas ?? null
      ),
      cohortPaidRoas: computeNullableRatioDelta(
        summary.cohortPaidRoas,
        comparisonSummary?.cohortPaidRoas ?? null
      ),
      cohortBlendedRoas: computeNullableRatioDelta(
        summary.cohortBlendedRoas,
        comparisonSummary?.cohortBlendedRoas ?? null
      ),
      paidCpa: computeNullableMoneyDelta(summary.paidCpa, comparisonSummary?.paidCpa ?? null),
    },
    trend,
    channels,
    campaigns,
    filteredCampaignSummary: {
      count: campaigns.length,
      spendAmount: toMoneyString(filteredSpend),
      attributedOrders: filteredOrders,
      attributedNetSales: toMoneyString(filteredNet),
      netContributionAfterFees: toMoneyString(filteredContrib),
      cohortNetSales: toMoneyString(filteredCohortNet),
      cohortContributionAfterFees: toMoneyString(filteredCohortContrib),
      underperformingCount,
      activeUnderperformingCount,
      endedUnderperformingCount,
    },
  };
}

export type CampaignProfitabilityFilter =
  | "all"
  | "underperforming"
  | "profitable"
  | "refund_tail";

export function matchesCampaignProfitabilityFilter(
  campaign: CampaignPerformanceRow,
  performanceFilter: CampaignProfitabilityFilter,
  searchTerm?: string
): boolean {
  const cleanSearch = searchTerm?.trim().toLowerCase();
  if (cleanSearch) {
    const hay = `${campaign.campaignName} ${campaign.campaignCode ?? ""} ${campaign.objective ?? ""} ${campaign.channelName}`.toLowerCase();
    if (!hay.includes(cleanSearch)) return false;
  }
  if (performanceFilter === "underperforming") {
    return campaign.isUnderperforming;
  }
  if (performanceFilter === "profitable") {
    return (
      !campaign.isUnderperforming &&
      !campaign.isZeroSpendRefundTail &&
      d(campaign.cohortContributionAfterFees).gt(ZERO)
    );
  }
  if (performanceFilter === "refund_tail") {
    return campaign.isZeroSpendRefundTail;
  }
  return true;
}

/**
 * Pure campaign sub-filter helper shared by the /marketing page loader and AI BI adapters
 * so campaign summary counts and net contribution match identically.
 */
export function applyCampaignSubFilters(
  report: MarketingAnalyticsReport,
  options?: {
    search?: string;
    performanceFilter?: CampaignProfitabilityFilter;
  }
): MarketingAnalyticsReport {
  const cleanSearch = options?.search?.trim();
  const perfFilter: CampaignProfitabilityFilter = options?.performanceFilter ?? "all";
  if (!cleanSearch && perfFilter === "all") {
    return report;
  }

  const filteredCampaigns = report.campaigns.filter((c) =>
    matchesCampaignProfitabilityFilter(c, perfFilter, cleanSearch)
  );
  const spendSum = filteredCampaigns.reduce((s, c) => s.plus(d(c.spendAmount)), ZERO);
  const netSum = filteredCampaigns.reduce((s, c) => s.plus(d(c.attributedNetSales)), ZERO);
  const contribSum = filteredCampaigns.reduce(
    (s, c) => s.plus(d(c.netContributionAfterFees)),
    ZERO
  );
  const cohortNetSum = filteredCampaigns.reduce((s, c) => s.plus(d(c.cohortNetSales)), ZERO);
  const cohortContribSum = filteredCampaigns.reduce(
    (s, c) => s.plus(d(c.cohortContributionAfterFees)),
    ZERO
  );
  const ordersSum = filteredCampaigns.reduce((s, c) => s + c.attributedOrders, 0);

  return {
    ...report,
    campaigns: filteredCampaigns,
    filteredCampaignSummary: {
      count: filteredCampaigns.length,
      spendAmount: toMoneyString(spendSum),
      attributedOrders: ordersSum,
      attributedNetSales: toMoneyString(netSum),
      netContributionAfterFees: toMoneyString(contribSum),
      cohortNetSales: toMoneyString(cohortNetSum),
      cohortContributionAfterFees: toMoneyString(cohortContribSum),
      underperformingCount: filteredCampaigns.filter((c) => c.isUnderperforming).length,
      activeUnderperformingCount: filteredCampaigns.filter(
        (c) => c.isUnderperforming && c.lifecycleBucket === "active_at_period_end"
      ).length,
      endedUnderperformingCount: filteredCampaigns.filter(
        (c) => c.isUnderperforming && c.lifecycleBucket === "ended_in_period"
      ).length,
    },
  };
}

export async function getMarketingAnalyticsReport(params?: {
  preset?: PeriodPreset;
  startDate?: string;
  endDate?: string;
  granularity?: TimeGranularity;
  compareMode?: CompareMode;
  channelSlug?: string;
  campaignStatus?: CampaignStatusFilter;
  sortBy?: MarketingSortField;
  limit?: number;
  context?: DatasetContextInfo;
}): Promise<MarketingAnalyticsReport> {
  const context = params?.context ?? (await fetchDatasetContext());
  const period = resolveReportingPeriod({
    bounds: { earliestDate: context.earliestDate, asOfDate: context.asOfDate },
    preset: params?.preset,
    startDate: params?.startDate,
    endDate: params?.endDate,
    granularity: params?.granularity,
    compareMode: params?.compareMode,
  });

  const minDate =
    period.comparison.available &&
    period.comparison.startDate &&
    period.comparison.startDate < period.startDate
      ? period.comparison.startDate
      : period.startDate;
  const maxDate =
    period.comparison.available &&
    period.comparison.endDate &&
    period.comparison.endDate > period.endDate
      ? period.comparison.endDate
      : period.endDate;

  const [rows, dailyChannelRows] = await Promise.all([
    fetchMarketingPeriodMetrics(period.startDate, period.endDate, context.asOfDate),
    fetchMarketingDailyChannelMetrics(minDate, maxDate, context.asOfDate),
  ]);

  return buildMarketingAnalyticsFromRows({
    period,
    cohortCutoffDate: context.asOfDate,
    rows,
    dailyChannelRows,
    channelSlugFilter: params?.channelSlug,
    campaignStatusFilter: params?.campaignStatus,
    sortBy: params?.sortBy,
    limit: params?.limit,
  });
}
