import { describe, expect, it } from "vitest";
import type { GeminiNarrativeOutput } from "../../../src/lib/analyst/analyst-contract";
import type { DispatchedToolOutcome } from "../../../src/lib/ai/dispatcher";
import {
  ATTRIBUTION_CONVENTION_NOTICE,
  buildVerifiedEvidenceFromOutcomes,
  TAX_ESTIMATE_DISCLOSURE,
  VAT_MEMO_DISCLOSURE,
} from "../../../src/lib/ai/evidence-builder";
import {
  applyPostGenerationFidelityGuard,
  verifyNarrativeNumbersAgainstTools,
} from "../../../src/lib/ai/response-guard";

function makePnlOutcome(): DispatchedToolOutcome {
  return {
    sequenceNo: 1,
    toolName: "get_profit_and_loss",
    validatedArgsJson: { preset: "latest_month", compare_mode: "pop" },
    succeeded: true,
    deduplicated: false,
    clampApplied: false,
    executionMs: 38,
    errorCode: null,
    errorMessage: null,
    routeHref: "/reports",
    resultPayload: {
      period: {
        preset: "latest_month",
        granularity: "monthly",
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        dayCount: 30,
        isIncompletePeriod: false,
        incompleteReason: null,
        wasClamped: false,
        comparison: {
          mode: "pop",
          available: true,
          label: "Previous Month (Oct 2026)",
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          isEquivalentElapsedSpan: false,
          unavailableReason: null,
        },
      },
      summary: {
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        orderCount: 269,
        refundCount: 23,
        grossMerchandiseSales: "24027999.94",
        discounts: "741875.35",
        merchandiseReturnsAndRefunds: "1415744.17",
        netMerchandiseSales: "21870380.42",
        cogs: "11054157.93",
        merchandiseGrossProfit: "10816222.49",
        merchandiseGrossMarginPct: "49.46",
        deliveryFeeIncome: "661394.93",
        totalOperatingRevenue: "22531775.35",
        operatingExpenses: {
          marketingAndAdvertising: "4300000.00",
          fulfillmentAndCourier: "1200000.00",
          paymentProcessingFees: "320000.00",
          payrollAndOperations: "1250000.00",
          rentAndUtilities: "480000.00",
          softwareAndPlatform: "210000.00",
          inventoryWriteoffs: "0.00",
          totalOperatingExpenses: "7760000.00",
        },
        operatingProfitEbit: "3717617.42",
        operatingMarginPct: "16.50",
        otherNonOperatingIncome: "55000.00",
        financeCosts: "90000.00",
        profitBeforeTax: "3682617.42",
        illustrativeTaxProvisions: "1252089.92",
        taxBreakdownByRegime: [{ regimeCode: "NTA_2025" }],
        netProfitAfterTax: "2430527.50",
        netMarginPct: "10.79",
      },
      variances: [
        { lineKey: "net_merchandise_sales", deltaPct: "4.20" },
        { lineKey: "merchandise_gross_profit", deltaPct: "3.10" },
        { lineKey: "operating_profit_ebit", deltaPct: "-2.15" },
        { lineKey: "net_profit_after_tax", deltaPct: "-2.40" },
      ],
      disclosures: {
        taxMethodology: TAX_ESTIMATE_DISCLOSURE,
        vatMethodology: VAT_MEMO_DISCLOSURE,
      },
    },
  };
}

describe("Stage 3 Evidence Builder & Post-Generation Numeric Fidelity Guard", () => {
  it("builds deterministic verifiedEvidence purely from tool payloads and passes matching figures", () => {
    const outcomes = [makePnlOutcome()];
    const narrative: GeminiNarrativeOutput = {
      responseTier: "diagnostic",
      directAnswer:
        "In November 2026, MONARCH MENSWEAR generated ₦21,870,380.42 in Net Merchandise Sales, ₦10,816,222.49 in Merchandise Gross Profit (49.46% margin), and ₦2,430,527.50 in illustrative Net Profit After Tax (10.79%).",
      executiveSummary:
        "Operating Profit (EBIT) reached ₦3,717,617.42 despite ₦7,760,000.00 in total operating expenses.",
      periodComparisonSummary:
        "Net Merchandise Sales grew +4.20% while Net Profit After Tax moved -2.40% versus October 2026.",
      interpretation:
        "Gross profit remained solid while higher operating expenses weighed on operating margin (16.50%).",
      possibleExplanations: [
        "Marketing expenditure of ₦4,300,000.00 may reflect November promotional weighting rather than a single structural defect.",
      ],
      recommendations: [
        {
          label: "Inspect Operating P&L",
          href: "/reports",
          reason: "Review category expense composition and NTA 2025 illustrative tax slice.",
        },
      ],
      uncertaintiesAndLimitations: [],
      primaryVisualTopic: "profitability",
    };

    const rawEvidence = buildVerifiedEvidenceFromOutcomes(
      outcomes,
      narrative.primaryVisualTopic
    );
    expect(rawEvidence).not.toBeNull();
    expect(rawEvidence!.metrics[0]?.value).toBe("21870380.42");
    expect(rawEvidence!.metrics[3]?.value).toBe("2430527.50");
    expect(rawEvidence!.table?.rows[0]?.[1]?.money).toBe("24027999.94");

    const guarded = applyPostGenerationFidelityGuard({
      narrative,
      outcomes,
      verifiedEvidence: rawEvidence,
    });

    expect(guarded.fidelity.passed).toBe(true);
    expect(guarded.fidelity.unverifiedClaims).toEqual([]);
    expect(guarded.narrative.uncertaintiesAndLimitations).toContain(
      TAX_ESTIMATE_DISCLOSURE
    );
    expect(guarded.verifiedEvidence?.disclosures).toContain(VAT_MEMO_DISCLOSURE);
  });

  it("flags unsupported monetary, percentage, and ROAS claims without polluting verifiedEvidence", () => {
    const outcomes = [makePnlOutcome()];
    const narrative: GeminiNarrativeOutput = {
      responseTier: "concise",
      directAnswer:
        "Net Merchandise Sales reached ₦21,870,380.42, while unverified side revenue was ₦99,999,999.00 at a 88.88% margin and 9.75x ROAS.",
      executiveSummary: null,
      periodComparisonSummary: null,
      interpretation:
        "Wait for inventory audit before acting on unverified ₦5,432,100.00 savings.",
      possibleExplanations: [
        "Marketing spend possibly caused higher order volume.",
      ],
      recommendations: [
        {
          label: "Inspect P&L",
          href: "/reports",
          reason: "Verify figures directly.",
        },
      ],
      uncertaintiesAndLimitations: [],
      primaryVisualTopic: "profitability",
    };

    const fidelity = verifyNarrativeNumbersAgainstTools(narrative, outcomes);
    expect(fidelity.passed).toBe(false);
    expect(fidelity.unverifiedClaims).toEqual(
      expect.arrayContaining([
        "₦99,999,999.00",
        "₦5,432,100.00",
        "88.88%",
        "9.75x",
      ])
    );

    const rawEvidence = buildVerifiedEvidenceFromOutcomes(
      outcomes,
      narrative.primaryVisualTopic
    );
    const guarded = applyPostGenerationFidelityGuard({
      narrative,
      outcomes,
      verifiedEvidence: rawEvidence,
    });

    // Verified evidence retains ONLY true tool numbers (never ₦99,999,999.00)
    expect(guarded.verifiedEvidence?.metrics[0]?.value).toBe("21870380.42");
    expect(JSON.stringify(guarded.verifiedEvidence?.metrics)).not.toContain("99999999");
    expect(guarded.narrative.directAnswer).toContain("[unverified]");
    expect(
      guarded.narrative.uncertaintiesAndLimitations.some((n) =>
        n.includes("Fidelity check note")
      )
    ).toBe(true);
    expect(
      guarded.verifiedEvidence?.disclosures.some((d) =>
        d.includes("Fidelity check note")
      )
    ).toBe(true);
    expect(guarded.narrative.uncertaintiesAndLimitations).toContain(
      ATTRIBUTION_CONVENTION_NOTICE
    );
  });

  it("withholds fabricated financial figures cleanly when zero tools executed", () => {
    const narrative: GeminiNarrativeOutput = {
      responseTier: "concise",
      directAnswer: "Estimated November NPAT was ₦45,000,000.00 (+32.50%).",
      executiveSummary: null,
      periodComparisonSummary: null,
      interpretation: "Strong growth across all SKUs.",
      possibleExplanations: [],
      recommendations: [
        {
          label: "Open Reports",
          href: "/reports",
          reason: "Inspect ledger directly.",
        },
      ],
      uncertaintiesAndLimitations: [],
      primaryVisualTopic: "profitability",
    };

    const guarded = applyPostGenerationFidelityGuard({
      narrative,
      outcomes: [],
      verifiedEvidence: null,
    });

    expect(guarded.fidelity.passed).toBe(false);
    expect(guarded.narrative.directAnswer).not.toContain("45,000,000");
    expect(guarded.narrative.directAnswer).toContain("withheld");
    expect(
      guarded.narrative.uncertaintiesAndLimitations.some((u) =>
        u.includes("No deterministic ledger tools executed")
      )
    ).toBe(true);
  });

  it("preserves incomplete-tool failure disclosures and marketing null-ROAS boundaries", () => {
    const failedOutcome: DispatchedToolOutcome = {
      sequenceNo: 1,
      toolName: "get_risk_signals",
      validatedArgsJson: { preset: "latest_month" },
      succeeded: false,
      deduplicated: false,
      clampApplied: false,
      executionMs: 8001,
      resultPayload: { error: "TOOL_TIMEOUT", message: "Timeout" },
      errorCode: "TOOL_TIMEOUT",
      errorMessage: "Tool execution exceeded 8000ms limit.",
    };

    const mktOutcome: DispatchedToolOutcome = {
      sequenceNo: 2,
      toolName: "get_campaign_contribution",
      validatedArgsJson: { preset: "latest_month" },
      succeeded: true,
      deduplicated: false,
      clampApplied: false,
      executionMs: 42,
      errorCode: null,
      errorMessage: null,
      routeHref: "/marketing",
      resultPayload: {
        cohortCutoffDate: "2026-11-30",
        filteredSummary: {
          spendAmount: "0.00",
          cohortNetSales: "-120000.00",
          cohortRoas: null,
          cohortContributionAfterFees: "-85000.00",
        },
        campaigns: [
          {
            campaignName: "Zero Spend Refund Tail",
            spendAmount: "0.00",
            cohortRoas: null,
            cohortContributionAfterFees: "-85000.00",
          },
        ],
        underperformanceThresholdDisclosure:
          "Underperforming requires negative contribution <= ₦0.00.",
        cohortMethodologyDisclosure:
          "Cohort refunds captured through 2026-11-30.",
      },
    };

    const evidence = buildVerifiedEvidenceFromOutcomes(
      [failedOutcome, mktOutcome],
      "marketing_campaigns"
    );

    expect(evidence?.metrics[2]?.value).toBe("N/A (₦0 spend)");
    expect(evidence?.table?.rows[0]?.[2]?.text).toBe("—");
    expect(
      evidence?.disclosures.some((d) =>
        d.includes("Incomplete retrieval (get_risk_signals)")
      )
    ).toBe(true);
    expect(evidence?.disclosures).toContain(ATTRIBUTION_CONVENTION_NOTICE);
  });
});
