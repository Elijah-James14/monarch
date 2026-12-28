import { describe, expect, it } from "vitest";
import type { DailyPnlDbRow, DatasetContextInfo } from "../../../src/lib/db/queries/reporting";
import { resolveReportingPeriod, resolveTrailing12MonthWindow } from "../../../src/lib/finance/period";
import {
  buildProfitAndLossFromData,
  computeRequiredPnlFetchBounds,
} from "../../../src/lib/finance/pnl";
import { d, ZERO } from "../../../src/lib/finance/precision";
import {
  allocateKoboBySignedWeights,
  slicePeriodByTaxProfiles,
} from "../../../src/lib/finance/vat-and-tax";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

const MOCK_CONTEXT: DatasetContextInfo = {
  businessName: "MONARCH MENSWEAR",
  currencyCode: "NGN",
  timezone: "Africa/Lagos",
  earliestDate: "2024-12-01",
  asOfDate: "2026-11-30",
  assumedFixedAssetsValue: "65000000.00",
  seedVersion: "monarch-v1-24m",
  taxProfiles: [...TAX_PROFILES],
};

function makeDailyRow(overrides: Partial<DailyPnlDbRow> & { report_date: string }): DailyPnlDbRow {
  return {
    order_count: 0,
    order_item_count: 0,
    refund_count: 0,
    gross_merchandise_ex_vat: "0.00",
    discounts_ex_vat: "0.00",
    merchandise_refunds_ex_vat: "0.00",
    gross_cogs: "0.00",
    cogs_reversed_restocked: "0.00",
    delivery_fee_ex_vat: "0.00",
    delivery_fee_refund_ex_vat: "0.00",
    payment_gateway_fee: "0.00",
    payment_fee_reversed: "0.00",
    opex_marketing: "0.00",
    opex_fulfillment: "0.00",
    opex_payroll: "0.00",
    opex_rent: "0.00",
    opex_software: "0.00",
    opex_writeoff: "0.00",
    other_non_operating_income: "0.00",
    finance_costs: "0.00",
    output_vat_collected: "0.00",
    output_vat_reversed: "0.00",
    recoverable_input_vat_inventory: "0.00",
    recoverable_input_vat_expenses: "0.00",
    non_recoverable_vat_costs: "0.00",
    ...overrides,
  };
}

describe("Canonical P&L Calculation Engine (src/lib/finance/pnl.ts)", () => {
  it("keeps Delivery Fee Income above EBIT, Merchandise Gross Profit pure, and handles empty/zero periods safely", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
      preset: "custom",
      startDate: "2026-10-01",
      endDate: "2026-11-30",
      granularity: "monthly",
      compareMode: "pop",
    });

    // Empty rows yield 0.00 without NaN/division-by-zero
    const emptyReport = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period,
      dailyRows: [],
    });
    expect(emptyReport.summary.netMerchandiseSales).toBe("0.00");
    expect(emptyReport.summary.merchandiseGrossMarginPct).toBe("0.00");
    expect(emptyReport.summary.operatingMarginPct).toBe("0.00");
    expect(emptyReport.summary.illustrativeTaxProvisions).toBe("0.00");

    // Non-empty rows spanning Dec 2025 (PRE_2026) and Jan 2026 (NTA_2025)
    const multiRegimePeriod = resolveReportingPeriod({
      bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
      preset: "custom",
      startDate: "2025-12-01",
      endDate: "2026-01-31",
      granularity: "monthly",
      compareMode: "none",
    });

    const rows: DailyPnlDbRow[] = [
      // Need enough turnover in trailing window so standard tier applies (> ₦100M annualized)
      makeDailyRow({
        report_date: "2025-12-15",
        order_count: 100,
        order_item_count: 150,
        gross_merchandise_ex_vat: "40000000.00",
        discounts_ex_vat: "2000000.00",
        merchandise_refunds_ex_vat: "1000000.00",
        gross_cogs: "18000000.00",
        cogs_reversed_restocked: "500000.00",
        delivery_fee_ex_vat: "1000000.00",
        delivery_fee_refund_ex_vat: "100000.00",
        opex_marketing: "5000000.00",
        opex_fulfillment: "1500000.00",
        payment_gateway_fee: "300000.00",
        output_vat_collected: "2925000.00",
        output_vat_reversed: "82500.00",
        recoverable_input_vat_inventory: "1000000.00",
      }),
      makeDailyRow({
        report_date: "2026-01-15",
        order_count: 120,
        order_item_count: 180,
        gross_merchandise_ex_vat: "50000000.00",
        discounts_ex_vat: "1000000.00",
        merchandise_refunds_ex_vat: "2000000.00",
        gross_cogs: "22000000.00",
        cogs_reversed_restocked: "0.00",
        delivery_fee_ex_vat: "1200000.00",
        opex_marketing: "4000000.00",
        opex_fulfillment: "1800000.00",
        opex_writeoff: "200000.00",
        other_non_operating_income: "100000.00",
        finance_costs: "300000.00",
        output_vat_collected: "3615000.00",
        output_vat_reversed: "150000.00",
        recoverable_input_vat_inventory: "1200000.00",
        recoverable_input_vat_expenses: "450000.00",
      }),
    ];

    // Trailing 12-month annualized turnover = ₦86.1M (<= ₦100M):
    // Dec 2025 falls in PRE_2026 medium tier (20% CIT = 2.72M, 3% TET = 0.408M)
    // Jan 2026 falls in NTA_2025 small_exempt tier (<= ₦100M turnover & <= ₦250M assets -> 0% CIT & 0% Dev Levy)
    const reportMidSmall = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: multiRegimePeriod,
      dailyRows: rows,
    });
    expect(reportMidSmall.summary.netMerchandiseSales).toBe("84000000.00");
    expect(reportMidSmall.summary.operatingProfitEbit).toBe("33800000.00");
    expect(reportMidSmall.summary.profitBeforeTax).toBe("33600000.00");
    expect(reportMidSmall.summary.illustrativeCorporateIncomeTax).toBe("2720000.00");
    expect(reportMidSmall.summary.illustrativeTertiaryEducationTax).toBe("408000.00");
    expect(reportMidSmall.summary.illustrativeDevelopmentLevy).toBe("0.00");

    // Now add earlier 2025 sales so Dec 2025's OWN trailing 12-month turnover (70M + 37.9M = 107.9M)
    // genuinely exceeds ₦100M within 2025 -> standard 30% tier for both Dec 2025 and Jan 2026
    const rowsStandard = [
      makeDailyRow({
        report_date: "2025-06-15",
        order_count: 80,
        order_item_count: 100,
        gross_merchandise_ex_vat: "70000000.00",
        gross_cogs: "35000000.00",
      }),
      ...rows,
    ];

    const report = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: multiRegimePeriod,
      dailyRows: rowsStandard,
    });

    // Dec 2025: 30% CIT (4.08M) + 3% TET (0.408M) = 4.488M
    // Jan 2026: 30% CIT (6.0M) + 4% Dev Levy (0.8M) = 6.8M
    expect(report.summary.taxBreakdownByRegime[0]?.turnoverTier).toBe("standard");
    expect(report.summary.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover).toBe("107900000.00");
    expect(report.summary.taxBreakdownByRegime[1]?.turnoverTier).toBe("standard");
    expect(report.summary.taxBreakdownByRegime[1]?.sliceAnnualizedOperatingTurnover).toBe("156100000.00");
    expect(report.summary.netMerchandiseSales).toBe("84000000.00");
    expect(report.summary.cogs).toBe("39500000.00");
    expect(report.summary.merchandiseGrossProfit).toBe("44500000.00");
    expect(report.summary.deliveryFeeIncome).toBe("2100000.00");
    expect(report.summary.operatingExpenses.totalOperatingExpenses).toBe("12800000.00");
    expect(report.summary.operatingProfitEbit).toBe("33800000.00");
    expect(report.summary.profitBeforeTax).toBe("33600000.00");
    expect(report.summary.illustrativeCorporateIncomeTax).toBe("10080000.00");
    expect(report.summary.illustrativeTertiaryEducationTax).toBe("408000.00");
    expect(report.summary.illustrativeDevelopmentLevy).toBe("800000.00");
    expect(report.summary.illustrativeTaxProvisions).toBe("11288000.00");
    expect(report.summary.netProfitAfterTax).toBe("22312000.00");

    // Regression: when 2025 trailing turnover is <= ₦100M (60M + 37.9M = 97.9M) and Jan 2026 pushes
    // 2026-01-31 trailing turnover > ₦100M (146.1M), Dec 2025 MUST stay in 20% medium tier
    const rowsCrossingIn2026 = [
      makeDailyRow({
        report_date: "2025-06-15",
        order_count: 80,
        order_item_count: 100,
        gross_merchandise_ex_vat: "60000000.00",
        gross_cogs: "30000000.00",
      }),
      ...rows,
    ];
    const crossingReport = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: multiRegimePeriod,
      dailyRows: rowsCrossingIn2026,
    });
    expect(crossingReport.annualizedOperatingTurnover).toBe("146100000.00");
    expect(crossingReport.summary.taxBreakdownByRegime[0]?.regimeCode).toBe("PRE_2026_CITA_VATA");
    expect(crossingReport.summary.taxBreakdownByRegime[0]?.turnoverTier).toBe("medium");
    expect(
      crossingReport.summary.taxBreakdownByRegime[0]?.sliceAnnualizedOperatingTurnover
    ).toBe("97900000.00");
    expect(crossingReport.summary.taxBreakdownByRegime[1]?.regimeCode).toBe("NTA_2025");
    expect(crossingReport.summary.taxBreakdownByRegime[1]?.turnoverTier).toBe("standard");
    expect(
      crossingReport.summary.taxBreakdownByRegime[1]?.sliceAnnualizedOperatingTurnover
    ).toBe("146100000.00");
    // Dec 2025: 20% CIT (2.72M) + 3% TET (0.408M) = 3.128M; Jan 2026: 30% CIT (6.0M) + 4% Dev (0.8M) = 6.8M
    expect(crossingReport.summary.illustrativeCorporateIncomeTax).toBe("8720000.00");
    expect(crossingReport.summary.illustrativeTertiaryEducationTax).toBe("408000.00");
    expect(crossingReport.summary.illustrativeDevelopmentLevy).toBe("800000.00");
    expect(crossingReport.summary.illustrativeTaxProvisions).toBe("9928000.00");
    expect(crossingReport.summary.netProfitAfterTax).toBe("23672000.00");
    expect(
      crossingReport.columns
        .reduce((s, c) => s.plus(d(c.illustrativeTaxProvisions)), ZERO)
        .toFixed(2)
    ).toBe(crossingReport.summary.illustrativeTaxProvisions);
    expect(
      crossingReport.columns.reduce((s, c) => s.plus(d(c.netProfitAfterTax)), ZERO).toFixed(2)
    ).toBe(crossingReport.summary.netProfitAfterTax);

    // Ensure fetch bounds include earliest slice's trailing-12m window (2025-01-01 for 2025-12-31 PRE_2026 slice)
    const last12mPeriod = resolveReportingPeriod({
      bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
      preset: "last_12_months",
      granularity: "monthly",
      compareMode: "none",
    });
    expect(computeRequiredPnlFetchBounds(last12mPeriod, MOCK_CONTEXT)).toEqual({
      fetchStartDate: "2025-01-01",
      fetchEndDate: "2026-11-30",
    });

    // Simplified VAT position: (2.925M + 3.615M) - (0.0825M + 0.15M) - (1.0M + 1.2M + 0.45M) = 6.54M - 0.2325M - 2.65M = 3.6575M
    expect(report.summary.vatReconciliationMemo.illustrativeNetVatPosition).toBe("3657500.00");

    // Monthly column buckets sum cleanly to summary
    const colNetSum = report.columns.reduce(
      (s, c) => s.plus(d(c.netMerchandiseSales)),
      d(0)
    );
    expect(colNetSum.toFixed(2)).toBe(report.summary.netMerchandiseSales);
  });

  it("floors illustrative tax at 0.00 when Profit Before Tax is negative", () => {
    const period = resolveReportingPeriod({
      bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
      preset: "latest_month",
      compareMode: "none",
    });

    const lossRow = makeDailyRow({
      report_date: "2026-11-10",
      order_count: 10,
      order_item_count: 10,
      gross_merchandise_ex_vat: "1000000.00",
      gross_cogs: "600000.00",
      opex_payroll: "1500000.00",
    });

    const report = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period,
      dailyRows: [lossRow],
    });

    expect(report.summary.profitBeforeTax).toBe("-1100000.00");
    expect(report.summary.illustrativeTaxProvisions).toBe("0.00");
    expect(report.summary.netProfitAfterTax).toBe("-1100000.00");
  });

  it("tracks historical trailing-12m turnover per column and preserves standalone vs combined tax assessment", () => {
    const contextJanStart: DatasetContextInfo = {
      ...MOCK_CONTEXT,
      earliestDate: "2026-01-01",
      asOfDate: "2026-06-30",
    };

    // Jan 2026 alone: ₦6.0M over 31 days -> annualized ~₦70.6M (<= ₦100M small_exempt -> 0% tax)
    // Feb-Jun 2026 add ₦90.0M -> cumulative ₦96.0M over 181 days -> annualized ~₦193.6M (> ₦100M standard -> 34% tax)
    const dailyRows: DailyPnlDbRow[] = [
      makeDailyRow({
        report_date: "2026-01-15",
        order_count: 20,
        order_item_count: 25,
        gross_merchandise_ex_vat: "6000000.00",
        gross_cogs: "3000000.00",
      }),
      makeDailyRow({
        report_date: "2026-02-15",
        order_count: 40,
        order_item_count: 50,
        gross_merchandise_ex_vat: "20000000.00",
        gross_cogs: "10000000.00",
      }),
      makeDailyRow({
        report_date: "2026-06-15",
        order_count: 100,
        order_item_count: 120,
        gross_merchandise_ex_vat: "70000000.00",
        gross_cogs: "35000000.00",
      }),
    ];

    // 1. Standalone Jan 2026 query uses Jan trailing turnover (<= ₦100M -> small_exempt)
    const janStandalone = buildProfitAndLossFromData({
      context: contextJanStart,
      period: resolveReportingPeriod({
        bounds: { earliestDate: contextJanStart.earliestDate, asOfDate: contextJanStart.asOfDate },
        preset: "custom",
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        granularity: "monthly",
        compareMode: "none",
      }),
      dailyRows,
    });
    expect(janStandalone.summary.taxBreakdownByRegime[0]?.turnoverTier).toBe("small_exempt");
    expect(janStandalone.summary.illustrativeTaxProvisions).toBe("0.00");

    // 2. Combined Jan-Jun 2026 report tracks per-column historical trailing turnover while allocating period tax cleanly
    const report = buildProfitAndLossFromData({
      context: contextJanStart,
      period: resolveReportingPeriod({
        bounds: { earliestDate: contextJanStart.earliestDate, asOfDate: contextJanStart.asOfDate },
        preset: "custom",
        startDate: "2026-01-01",
        endDate: "2026-06-30",
        granularity: "monthly",
        compareMode: "none",
      }),
      dailyRows,
    });

    const janCol = report.columns.find((c) => c.key === "2026-01")!;
    const junCol = report.columns.find((c) => c.key === "2026-06")!;
    expect(d(janCol.annualizedOperatingTurnover).lte("100000000")).toBe(true);
    expect(d(junCol.annualizedOperatingTurnover).gt("100000000")).toBe(true);

    expect(report.summary.illustrativeTaxProvisions).toBe("16320000.00");
    expect(janCol.illustrativeTaxProvisions).toBe("1020000.00");
    expect(junCol.illustrativeTaxProvisions).toBe("11900000.00");
    const colTaxSum = report.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeTaxProvisions)),
      ZERO
    );
    expect(colTaxSum.toFixed(2)).toBe(report.summary.illustrativeTaxProvisions);
  });

  it("allocates daily and weekly tax across profit, loss, and zero-PBT buckets with exact kobo reconciliation", () => {
    const periodDaily = resolveReportingPeriod({
      bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
      preset: "custom",
      startDate: "2026-11-28",
      endDate: "2026-11-30",
      granularity: "daily",
      compareMode: "none",
    });

    // Establish > ₦100M trailing turnover + Nov 28 profit, Nov 29 zero PBT, Nov 30 month-end loss
    const rows: DailyPnlDbRow[] = [
      makeDailyRow({
        report_date: "2026-06-01",
        gross_merchandise_ex_vat: "120000000.00",
        gross_cogs: "60000000.00",
      }),
      makeDailyRow({
        report_date: "2026-11-28",
        gross_merchandise_ex_vat: "3000003.33",
        gross_cogs: "1000000.00",
      }),
      // Nov 29 has exact 0.00 PBT (₦500k sales, ₦500k cogs)
      makeDailyRow({
        report_date: "2026-11-29",
        gross_merchandise_ex_vat: "500000.00",
        gross_cogs: "500000.00",
      }),
      // Nov 30 has -₦500,001.11 PBT due to payroll
      makeDailyRow({
        report_date: "2026-11-30",
        opex_payroll: "500001.11",
      }),
    ];

    const dailyReport = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: periodDaily,
      dailyRows: rows,
    });

    // Total period PBT = 2,000,003.33 + 0 - 500,001.11 = 1,500,002.22 -> 30% CIT = 450,000.67, 4% Dev = 60,000.09 -> Total = 510,000.76
    expect(dailyReport.summary.profitBeforeTax).toBe("1500002.22");
    expect(dailyReport.summary.illustrativeTaxProvisions).toBe("510000.76");

    const day28 = dailyReport.columns[0]!;
    const day29 = dailyReport.columns[1]!;
    const day30 = dailyReport.columns[2]!;

    expect(day28.taxAllocationBasis).toBe("allocated_from_period_regime");
    expect(day28.taxLabel).toBe("Allocated Illustrative Tax (Estimated)");
    expect(day29.illustrativeTaxProvisions).toBe("0.00");
    expect(day29.netProfitAfterTax).toBe("0.00");
    expect(d(day30.illustrativeTaxProvisions).lt(ZERO)).toBe(true);

    const sumCit = dailyReport.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeCorporateIncomeTax)),
      ZERO
    );
    const sumDev = dailyReport.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeDevelopmentLevy)),
      ZERO
    );
    const sumTax = dailyReport.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeTaxProvisions)),
      ZERO
    );
    const sumNpat = dailyReport.columns.reduce((s, c) => s.plus(d(c.netProfitAfterTax)), ZERO);

    expect(sumCit.toFixed(2)).toBe(dailyReport.summary.illustrativeCorporateIncomeTax);
    expect(sumDev.toFixed(2)).toBe(dailyReport.summary.illustrativeDevelopmentLevy);
    expect(sumTax.toFixed(2)).toBe(dailyReport.summary.illustrativeTaxProvisions);
    expect(sumNpat.toFixed(2)).toBe(dailyReport.summary.netProfitAfterTax);
  });

  it("allocates zero column taxes when total slice PBT is zero or negative, and reconciles multi-regime weekly straddles", () => {
    // Case A: Zero total slice PBT (+500k on day 1, -500k on day 2) -> all column taxes = 0.00
    const zeroSumReport = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: resolveReportingPeriod({
        bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
        preset: "custom",
        startDate: "2026-11-29",
        endDate: "2026-11-30",
        granularity: "daily",
        compareMode: "none",
      }),
      dailyRows: [
        makeDailyRow({
          report_date: "2026-05-01",
          gross_merchandise_ex_vat: "150000000.00",
          gross_cogs: "70000000.00",
        }),
        makeDailyRow({
          report_date: "2026-11-29",
          gross_merchandise_ex_vat: "1000000.00",
          gross_cogs: "500000.00",
        }),
        makeDailyRow({
          report_date: "2026-11-30",
          opex_payroll: "500000.00",
        }),
      ],
    });
    expect(zeroSumReport.summary.profitBeforeTax).toBe("0.00");
    expect(zeroSumReport.summary.illustrativeTaxProvisions).toBe("0.00");
    expect(zeroSumReport.columns.map((c) => c.illustrativeTaxProvisions)).toEqual(["0.00", "0.00"]);

    // Case B: Negative total slice PBT (+300k on day 1, -600k on day 2) -> all column taxes = 0.00
    const negSumReport = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: resolveReportingPeriod({
        bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
        preset: "custom",
        startDate: "2026-11-29",
        endDate: "2026-11-30",
        granularity: "daily",
        compareMode: "none",
      }),
      dailyRows: [
        makeDailyRow({
          report_date: "2026-05-01",
          gross_merchandise_ex_vat: "150000000.00",
          gross_cogs: "70000000.00",
        }),
        makeDailyRow({
          report_date: "2026-11-29",
          gross_merchandise_ex_vat: "800000.00",
          gross_cogs: "500000.00",
        }),
        makeDailyRow({
          report_date: "2026-11-30",
          opex_payroll: "600000.00",
        }),
      ],
    });
    expect(negSumReport.summary.profitBeforeTax).toBe("-300000.00");
    expect(negSumReport.summary.illustrativeTaxProvisions).toBe("0.00");
    expect(negSumReport.columns.map((c) => c.illustrativeTaxProvisions)).toEqual(["0.00", "0.00"]);
    expect(negSumReport.columns.map((c) => c.netProfitAfterTax)).toEqual([
      "300000.00",
      "-600000.00",
    ]);

    // Case C: Weekly bucket crossing Dec 31 -> Jan 1 (PRE_2026 profitable, NTA_2025 loss overall)
    const crossRegimeWeekly = buildProfitAndLossFromData({
      context: MOCK_CONTEXT,
      period: resolveReportingPeriod({
        bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
        preset: "custom",
        startDate: "2025-12-22",
        endDate: "2026-01-11",
        granularity: "weekly",
        compareMode: "none",
      }),
      dailyRows: [
        makeDailyRow({
          report_date: "2025-07-01",
          gross_merchandise_ex_vat: "160000000.00",
          gross_cogs: "80000000.00",
        }),
        // PRE_2026 slice total = +3,000,000 + 1,000,000 = +4,000,000 -> 30% CIT (1.2M) + 3% TET (0.12M)
        makeDailyRow({
          report_date: "2025-12-24",
          gross_merchandise_ex_vat: "6000000.00",
          gross_cogs: "3000000.00",
        }),
        makeDailyRow({
          report_date: "2025-12-30",
          gross_merchandise_ex_vat: "2000000.00",
          gross_cogs: "1000000.00",
        }),
        // NTA_2025 slice total = +200k - 500k = -300k net loss -> 0 tax allocated across Jan 1..Jan 11
        makeDailyRow({
          report_date: "2026-01-02",
          gross_merchandise_ex_vat: "400000.00",
          gross_cogs: "200000.00",
        }),
        makeDailyRow({
          report_date: "2026-01-08",
          opex_payroll: "500000.00",
        }),
      ],
    });

    // Mid week 2025-12-29..2026-01-04 holds Dec 30 (+1M PRE_2026 -> 330k tax) & Jan 2 (+200k NTA_2025 -> 0 tax)
    const straddleWeek = crossRegimeWeekly.columns[1]!;
    expect(straddleWeek.taxBreakdownByRegime).toHaveLength(2);
    expect(straddleWeek.illustrativeTaxProvisions).toBe("330000.00");

    const sumCit = crossRegimeWeekly.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeCorporateIncomeTax)),
      ZERO
    );
    const sumTet = crossRegimeWeekly.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeTertiaryEducationTax)),
      ZERO
    );
    const sumDev = crossRegimeWeekly.columns.reduce(
      (s, c) => s.plus(d(c.illustrativeDevelopmentLevy)),
      ZERO
    );
    const sumNpat = crossRegimeWeekly.columns.reduce(
      (s, c) => s.plus(d(c.netProfitAfterTax)),
      ZERO
    );
    expect(sumCit.toFixed(2)).toBe(crossRegimeWeekly.summary.illustrativeCorporateIncomeTax);
    expect(sumTet.toFixed(2)).toBe(crossRegimeWeekly.summary.illustrativeTertiaryEducationTax);
    expect(sumDev.toFixed(2)).toBe(crossRegimeWeekly.summary.illustrativeDevelopmentLevy);
    expect(sumNpat.toFixed(2)).toBe(crossRegimeWeekly.summary.netProfitAfterTax);

    // Direct signed largest-remainder unit check
    expect(allocateKoboBySignedWeights(100n, [1000n, 0n, -700n])).toEqual([333n, 0n, -233n]);
  });

  it("throws explicitly when tax profiles are missing, overlapping, or leave date gaps", () => {
    expect(() =>
      buildProfitAndLossFromData({
        context: { ...MOCK_CONTEXT, taxProfiles: [] },
        period: resolveReportingPeriod({
          bounds: { earliestDate: MOCK_CONTEXT.earliestDate, asOfDate: MOCK_CONTEXT.asOfDate },
          preset: "latest_month",
          compareMode: "none",
        }),
        dailyRows: [],
      })
    ).toThrow(/no tax profiles supplied/i);

    const gappedProfiles = [
      { ...TAX_PROFILES[0]!, effectiveTo: "2025-12-15" },
      TAX_PROFILES[1]!,
    ];
    expect(() =>
      slicePeriodByTaxProfiles("2025-12-01", "2026-01-31", gappedProfiles)
    ).toThrow(/2025-12-16 to 2025-12-31/);

    const overlappingProfiles = [
      { ...TAX_PROFILES[0]!, effectiveTo: "2026-01-05" },
      TAX_PROFILES[1]!,
    ];
    expect(() =>
      slicePeriodByTaxProfiles("2025-12-01", "2026-01-31", overlappingProfiles)
    ).toThrow(/Overlapping tax profiles/i);

    expect(() =>
      slicePeriodByTaxProfiles("2024-11-01", "2024-12-15", TAX_PROFILES)
    ).toThrow(/2024-11-01 to 2024-11-30/);
  });

  it("uses canonical 365/366-day trailing-12-month windows safely across leap dates", () => {
    expect(resolveTrailing12MonthWindow("2026-11-30", "2024-12-01")).toEqual({
      windowStart: "2025-12-01",
      windowEnd: "2026-11-30",
      daysCovered: 365,
    });
    expect(resolveTrailing12MonthWindow("2024-02-29", "2023-01-01")).toEqual({
      windowStart: "2023-03-01",
      windowEnd: "2024-02-29",
      daysCovered: 366,
    });
  });
});
