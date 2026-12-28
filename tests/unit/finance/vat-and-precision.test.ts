import { describe, expect, it } from "vitest";
import {
  d,
  formatNGN,
  pctOf,
  round2,
  round4,
  toMoneyString,
  toUnitCostString,
} from "../../../src/lib/finance/precision";
import {
  extractVatFromInclusive,
  illustrativeTaxCalculator,
  splitInputVat,
  splitMerchandiseLineVat,
} from "../../../src/lib/finance/vat-and-tax";
import { TAX_PROFILES } from "../../../supabase/seed/marketing-and-tax-data";

describe("Decimal Precision & Nigerian VAT / Tax Engine Edge Cases", () => {
  it("enforces ROUND_HALF_UP precision, rejects non-finite numbers, guards zero division, and formats negative NGN", () => {
    expect(toMoneyString("0.005")).toBe("0.01");
    expect(toMoneyString("1.235")).toBe("1.24");
    expect(toMoneyString("1.2349")).toBe("1.23");
    expect(round2("-1.235").toFixed(2)).toBe("-1.24");
    expect(round4("10.12345").toFixed(4)).toBe("10.1235");
    expect(toUnitCostString("45")).toBe("45.0000");

    expect(() => d(Number.NaN)).toThrow(RangeError);
    expect(() => d(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => d(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(() => d("not-a-number")).toThrow();

    expect(pctOf("50", "0")).toBe("0.00");
    expect(pctOf("1", "3")).toBe("33.33");
    expect(formatNGN("0")).toBe("₦0.00");
    expect(formatNGN("1234567.895")).toBe("₦1,234,567.90");
    expect(formatNGN("-987654.321")).toBe("-₦987,654.32");
  });

  it("extracts 7.5% VAT from inclusive prices without kobo drift across quantities and discounts", () => {
    for (const gross of ["1000.00", "26500.00", "19999.99", "0.00"]) {
      const split = extractVatFromInclusive(gross, "0.0750");
      expect(split.exVat.plus(split.vatAmount).toFixed(2)).toBe(gross);
    }

    const zeroRate = extractVatFromInclusive("25000.00", "0.0000");
    expect(zeroRate.exVat.toFixed(2)).toBe("25000.00");
    expect(zeroRate.vatAmount.toFixed(2)).toBe("0.00");

    expect(() => extractVatFromInclusive("-1.00", "0.0750")).toThrow(RangeError);

    const line = splitMerchandiseLineVat("29500.00", 3, "8500.00", "0.0750");
    expect(line.lineGrossVatIncl.toFixed(2)).toBe("88500.00");
    expect(line.lineNetVatIncl.toFixed(2)).toBe("80000.00");
    expect(line.lineGrossExVat.minus(line.lineDiscountExVat).toFixed(2)).toBe(
      line.lineNetExVat.toFixed(2)
    );
    expect(line.lineNetExVat.plus(line.lineVatAmount).toFixed(2)).toBe(
      line.lineNetVatIncl.toFixed(2)
    );

    expect(() => splitMerchandiseLineVat("10000.00", 0, "0.00", "0.0750")).toThrow(RangeError);
    expect(() => splitMerchandiseLineVat("10000.00", 1, "12000.00", "0.0750")).toThrow(RangeError);
  });

  it("routes all splitInputVat eligibility branches cleanly with exact total conservation", () => {
    const exempt = splitInputVat({
      grossAmountPaid: "500000.00",
      vatRate: "0.0750",
      supplierChargedVat: false,
      regimeAllowsRecovery: true,
      hasValidVatInvoice: false,
      isExemptOrZeroRated: true,
    });
    expect(exempt.eligibility).toBe("vat_exempt_or_zero_rated");
    expect(exempt.recoverableInputVat.toFixed(2)).toBe("0.00");
    expect(exempt.recognizedAmount.toFixed(2)).toBe("500000.00");

    const informal = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: false,
      regimeAllowsRecovery: true,
      hasValidVatInvoice: false,
    });
    expect(informal.eligibility).toBe("non_recoverable_no_tax_invoice");
    expect(informal.recoverableInputVat.toFixed(2)).toBe("0.00");
    expect(informal.nonRecoverableVatIncluded.toFixed(2)).toBe("0.00");
    expect(informal.recognizedAmount.toFixed(2)).toBe("107500.00");

    const pre2026Service = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: true,
      regimeAllowsRecovery: false,
      hasValidVatInvoice: true,
    });
    expect(pre2026Service.eligibility).toBe("non_recoverable_pre_2026_service");
    expect(pre2026Service.recoverableInputVat.toFixed(2)).toBe("0.00");
    expect(pre2026Service.nonRecoverableVatIncluded.toFixed(2)).toBe("7500.00");
    expect(pre2026Service.recognizedAmount.toFixed(2)).toBe("107500.00");

    const missingInvoice = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: true,
      regimeAllowsRecovery: true,
      hasValidVatInvoice: false,
    });
    expect(missingInvoice.eligibility).toBe("non_recoverable_no_tax_invoice");
    expect(missingInvoice.nonRecoverableVatIncluded.toFixed(2)).toBe("7500.00");
    expect(missingInvoice.recognizedAmount.toFixed(2)).toBe("107500.00");

    const validSupply = splitInputVat({
      grossAmountPaid: "107500.00",
      vatRate: "0.0750",
      supplierChargedVat: true,
      regimeAllowsRecovery: true,
      hasValidVatInvoice: true,
    });
    expect(validSupply.eligibility).toBe("recoverable_taxable_supply");
    expect(validSupply.recoverableInputVat.toFixed(2)).toBe("7500.00");
    expect(validSupply.nonRecoverableVatIncluded.toFixed(2)).toBe("0.00");
    expect(validSupply.recognizedAmount.toFixed(2)).toBe("100000.00");
  });

  it("evaluates Pre-2026 CITA tiers and NTA 2025 turnover + fixed-asset exemption thresholds", () => {
    const pre2026 = TAX_PROFILES[0]!;
    const nta2025 = TAX_PROFILES[1]!;

    const preSmall = illustrativeTaxCalculator.estimate({
      periodStart: "2025-01-01",
      periodEnd: "2025-01-31",
      accountingPbt: "1000000.00",
      annualizedOperatingTurnover: "25000000.00",
      assumedFixedAssetsValue: "500000000.00",
      taxProfile: pre2026,
    });
    expect(preSmall.turnoverTier).toBe("small_exempt");
    expect(preSmall.illustrativeTotalTaxProvision).toBe("0.00");

    const preMedium = illustrativeTaxCalculator.estimate({
      periodStart: "2025-01-01",
      periodEnd: "2025-01-31",
      accountingPbt: "1000000.00",
      annualizedOperatingTurnover: "100000000.00",
      assumedFixedAssetsValue: "65000000.00",
      taxProfile: pre2026,
    });
    expect(preMedium.turnoverTier).toBe("medium");
    expect(preMedium.illustrativeCorporateIncomeTax).toBe("200000.00");
    expect(preMedium.illustrativeTertiaryEducationTax).toBe("30000.00");

    const preStandard = illustrativeTaxCalculator.estimate({
      periodStart: "2025-01-01",
      periodEnd: "2025-01-31",
      accountingPbt: "1000000.00",
      annualizedOperatingTurnover: "100000000.01",
      assumedFixedAssetsValue: "65000000.00",
      taxProfile: pre2026,
    });
    expect(preStandard.turnoverTier).toBe("standard");
    expect(preStandard.illustrativeCorporateIncomeTax).toBe("300000.00");
    expect(preStandard.illustrativeTertiaryEducationTax).toBe("30000.00");

    const ntaSmall = illustrativeTaxCalculator.estimate({
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      accountingPbt: "2000000.00",
      annualizedOperatingTurnover: "90000000.00",
      assumedFixedAssetsValue: "250000000.00",
      taxProfile: nta2025,
    });
    expect(ntaSmall.turnoverTier).toBe("small_exempt");
    expect(ntaSmall.illustrativeTotalTaxProvision).toBe("0.00");

    // Exceeding NGN 250M fixed assets under NTA 2025 disqualifies small-company exemption even with <= NGN 100M turnover
    const ntaFixedAssetsDisqualified = illustrativeTaxCalculator.estimate({
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      accountingPbt: "2000000.00",
      annualizedOperatingTurnover: "80000000.00",
      assumedFixedAssetsValue: "260000000.00",
      taxProfile: nta2025,
    });
    expect(ntaFixedAssetsDisqualified.turnoverTier).toBe("standard");
    expect(ntaFixedAssetsDisqualified.illustrativeCorporateIncomeTax).toBe("600000.00");
    expect(ntaFixedAssetsDisqualified.illustrativeDevelopmentLevy).toBe("80000.00");
    expect(ntaFixedAssetsDisqualified.illustrativeTotalTaxProvision).toBe("680000.00");
  });
});
