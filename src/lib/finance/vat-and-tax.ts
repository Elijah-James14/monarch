import type Decimal from "decimal.js";
import { addDays, assertIsoDate } from "./period";
import { d, ONE, round2, toMoneyString, ZERO } from "./precision";

export type VatRecoveryEligibility =
  | "recoverable_taxable_supply"
  | "non_recoverable_pre_2026_service"
  | "non_recoverable_no_tax_invoice"
  | "vat_exempt_or_zero_rated";

export interface VatExtractionResult {
  grossInclusive: Decimal;
  exVat: Decimal;
  vatAmount: Decimal;
}

/**
 * Extracts VAT from a VAT-inclusive price such that exVat + vatAmount === grossInclusive
 * identically with zero 1-kobo rounding drift.
 */
export function extractVatFromInclusive(
  grossInclusiveInput: Decimal.Value,
  vatRateInput: Decimal.Value
): VatExtractionResult {
  const grossInclusive = round2(grossInclusiveInput);
  const vatRate = d(vatRateInput);
  if (grossInclusive.isNegative()) {
    throw new RangeError(`VAT-inclusive amount cannot be negative: ${grossInclusive.toFixed(2)}`);
  }
  if (vatRate.isZero()) {
    return { grossInclusive, exVat: grossInclusive, vatAmount: ZERO };
  }
  const exVat = round2(grossInclusive.div(ONE.plus(vatRate)));
  const vatAmount = grossInclusive.minus(exVat);
  return { grossInclusive, exVat, vatAmount };
}

export interface MerchandiseLineVatSplit {
  lineGrossVatIncl: Decimal;
  lineDiscountVatIncl: Decimal;
  lineNetVatIncl: Decimal;
  lineGrossExVat: Decimal;
  lineDiscountExVat: Decimal;
  lineNetExVat: Decimal;
  lineVatAmount: Decimal;
}

/**
 * Computes exact ex-VAT gross, discount, net, and Output VAT for a retail merchandise line.
 */
export function splitMerchandiseLineVat(
  unitRetailVatIncl: Decimal.Value,
  quantity: number,
  lineDiscountVatInclInput: Decimal.Value,
  vatRateInput: Decimal.Value
): MerchandiseLineVatSplit {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new RangeError(`Quantity must be a positive integer; got ${quantity}`);
  }
  const unitPrice = round2(unitRetailVatIncl);
  const lineGrossVatIncl = round2(unitPrice.mul(quantity));
  const lineDiscountVatIncl = round2(lineDiscountVatInclInput);
  if (lineDiscountVatIncl.isNegative() || lineDiscountVatIncl.gt(lineGrossVatIncl)) {
    throw new RangeError("Line discount must be between 0 and line gross inclusive total");
  }
  const lineNetVatIncl = lineGrossVatIncl.minus(lineDiscountVatIncl);
  const vatRate = d(vatRateInput);

  const grossSplit = extractVatFromInclusive(lineGrossVatIncl, vatRate);
  const netSplit = extractVatFromInclusive(lineNetVatIncl, vatRate);
  const lineDiscountExVat = grossSplit.exVat.minus(netSplit.exVat);

  return {
    lineGrossVatIncl,
    lineDiscountVatIncl,
    lineNetVatIncl,
    lineGrossExVat: grossSplit.exVat,
    lineDiscountExVat,
    lineNetExVat: netSplit.exVat,
    lineVatAmount: netSplit.vatAmount,
  };
}

export interface InputVatSplitResult {
  grossAmountPaid: Decimal;
  recoverableInputVat: Decimal;
  nonRecoverableVatIncluded: Decimal;
  recognizedAmount: Decimal;
  eligibility: VatRecoveryEligibility;
}

/**
 * Models recoverable vs non-recoverable input VAT on purchases and expenses
 * according to regime eligibility and invoice compliance.
 */
export function splitInputVat(params: {
  grossAmountPaid: Decimal.Value;
  vatRate: Decimal.Value;
  supplierChargedVat: boolean;
  regimeAllowsRecovery: boolean;
  hasValidVatInvoice: boolean;
  isExemptOrZeroRated?: boolean;
}): InputVatSplitResult {
  const grossAmountPaid = round2(params.grossAmountPaid);
  if (grossAmountPaid.isNegative()) {
    throw new RangeError("Gross amount paid cannot be negative");
  }

  if (params.isExemptOrZeroRated) {
    return {
      grossAmountPaid,
      recoverableInputVat: ZERO,
      nonRecoverableVatIncluded: ZERO,
      recognizedAmount: grossAmountPaid,
      eligibility: "vat_exempt_or_zero_rated",
    };
  }

  if (!params.supplierChargedVat) {
    return {
      grossAmountPaid,
      recoverableInputVat: ZERO,
      nonRecoverableVatIncluded: ZERO,
      recognizedAmount: grossAmountPaid,
      eligibility: "non_recoverable_no_tax_invoice",
    };
  }

  const { vatAmount } = extractVatFromInclusive(grossAmountPaid, params.vatRate);

  if (!params.regimeAllowsRecovery) {
    return {
      grossAmountPaid,
      recoverableInputVat: ZERO,
      nonRecoverableVatIncluded: vatAmount,
      recognizedAmount: grossAmountPaid,
      eligibility: "non_recoverable_pre_2026_service",
    };
  }

  if (!params.hasValidVatInvoice) {
    return {
      grossAmountPaid,
      recoverableInputVat: ZERO,
      nonRecoverableVatIncluded: vatAmount,
      recognizedAmount: grossAmountPaid,
      eligibility: "non_recoverable_no_tax_invoice",
    };
  }

  return {
    grossAmountPaid,
    recoverableInputVat: vatAmount,
    nonRecoverableVatIncluded: ZERO,
    recognizedAmount: grossAmountPaid.minus(vatAmount),
    eligibility: "recoverable_taxable_supply",
  };
}

export interface TaxProfileRecord {
  regimeCode: string;
  profileName: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD | null
  vatRate: string;
  vatInclusivePricing: boolean;
  inputVatRecoverableGoods: boolean;
  inputVatRecoverableServices: boolean;
  smallCompanyTurnoverThreshold: string;
  smallCompanyFixedAssetsThreshold: string | null;
  mediumCompanyTurnoverThreshold: string | null;
  mediumCitRate: string | null;
  standardCitRate: string;
  tertiaryEducationTaxRate: string;
  developmentLevyRate: string;
  methodologyNotes: string;
}

export interface TaxEstimationInput {
  periodStart: string;
  periodEnd: string;
  accountingPbt: Decimal.Value;
  annualizedOperatingTurnover: Decimal.Value;
  assumedFixedAssetsValue: Decimal.Value;
  taxProfile: TaxProfileRecord;
}

export interface TaxEstimationOutput {
  isIllustrativeEstimate: true;
  regimeCode: string;
  profileName: string;
  turnoverTier: "small_exempt" | "medium" | "standard";
  illustrativeCorporateIncomeTax: string;
  illustrativeTertiaryEducationTax: string;
  illustrativeDevelopmentLevy: string;
  illustrativeTotalTaxProvision: string;
  methodologyNotes: string;
  disclaimer: string;
}

export interface TaxProvisionCalculator {
  estimate(input: TaxEstimationInput): TaxEstimationOutput;
}

/**
 * Simplified illustrative management tax estimator using effective-dated tax_profiles.
 * Explicitly modular so a statutory tax engine (assessable profit adjustments, capital
 * allowances, loss reliefs) can replace this estimator later without changing callers.
 */
export class IllustrativeTaxProvisionCalculator implements TaxProvisionCalculator {
  estimate(input: TaxEstimationInput): TaxEstimationOutput {
    const pbt = d(input.accountingPbt);
    const turnover = d(input.annualizedOperatingTurnover);
    const fixedAssets = d(input.assumedFixedAssetsValue);
    const profile = input.taxProfile;

    const smallTurnoverCap = d(profile.smallCompanyTurnoverThreshold);
    const smallAssetsCap =
      profile.smallCompanyFixedAssetsThreshold !== null
        ? d(profile.smallCompanyFixedAssetsThreshold)
        : null;
    const mediumTurnoverCap =
      profile.mediumCompanyTurnoverThreshold !== null
        ? d(profile.mediumCompanyTurnoverThreshold)
        : null;

    const qualifiesSmallByTurnover = turnover.lte(smallTurnoverCap);
    const qualifiesSmallByAssets = smallAssetsCap === null || fixedAssets.lte(smallAssetsCap);
    const isSmallExempt = qualifiesSmallByTurnover && qualifiesSmallByAssets;

    let turnoverTier: "small_exempt" | "medium" | "standard" = "standard";
    let appliedCitRate = d(profile.standardCitRate);
    let appliedTetRate = d(profile.tertiaryEducationTaxRate);
    let appliedDevLevyRate = d(profile.developmentLevyRate);

    if (isSmallExempt) {
      turnoverTier = "small_exempt";
      appliedCitRate = ZERO;
      appliedTetRate = ZERO;
      appliedDevLevyRate = ZERO;
    } else if (
      mediumTurnoverCap !== null &&
      profile.mediumCitRate !== null &&
      turnover.lte(mediumTurnoverCap)
    ) {
      turnoverTier = "medium";
      appliedCitRate = d(profile.mediumCitRate);
    }

    const positiveBase = pbt.gt(ZERO) ? pbt : ZERO;
    const cit = round2(positiveBase.mul(appliedCitRate));
    const tet = round2(positiveBase.mul(appliedTetRate));
    const devLevy = round2(positiveBase.mul(appliedDevLevyRate));
    const total = cit.plus(tet).plus(devLevy);

    return {
      isIllustrativeEstimate: true,
      regimeCode: profile.regimeCode,
      profileName: profile.profileName,
      turnoverTier,
      illustrativeCorporateIncomeTax: toMoneyString(cit),
      illustrativeTertiaryEducationTax: toMoneyString(tet),
      illustrativeDevelopmentLevy: toMoneyString(devLevy),
      illustrativeTotalTaxProvision: toMoneyString(total),
      methodologyNotes: profile.methodologyNotes,
      disclaimer:
        "Illustrative estimated management provision only. Accounting Profit Before Tax is not equivalent to statutory assessable profit for CIT, TET, or Development Levy; not statutory tax compliance or a tax filing.",
    };
  }
}

export const illustrativeTaxCalculator: TaxProvisionCalculator =
  new IllustrativeTaxProvisionCalculator();

/**
 * Annualizes an operating revenue amount over an observed day count on a 365-day year basis.
 */
export function annualizeRevenue(amount: Decimal.Value, daysCovered: number): Decimal {
  const safeDays = Math.max(1, Math.trunc(daysCovered));
  return d(amount).mul(365).div(safeDays);
}

export interface TaxProfilePeriodSlice {
  taxProfile: TaxProfileRecord;
  sliceStart: string;
  sliceEnd: string;
}

/**
 * Splits [startDate, endDate] into contiguous active tax-profile slices and throws explicitly
 * if any reporting day lacks tax-profile coverage or profiles overlap.
 */
export function slicePeriodByTaxProfiles(
  startDate: string,
  endDate: string,
  taxProfiles: readonly TaxProfileRecord[]
): TaxProfilePeriodSlice[] {
  assertIsoDate(startDate, "startDate");
  assertIsoDate(endDate, "endDate");
  if (startDate > endDate) {
    throw new RangeError(`Invalid tax slice period: startDate ${startDate} > endDate ${endDate}`);
  }
  if (taxProfiles.length === 0) {
    throw new Error(
      `Missing active tax profile coverage for period ${startDate} to ${endDate}: no tax profiles supplied`
    );
  }

  const intersecting: TaxProfilePeriodSlice[] = [];
  for (const profile of taxProfiles) {
    const sliceStart = startDate > profile.effectiveFrom ? startDate : profile.effectiveFrom;
    const sliceEnd =
      profile.effectiveTo === null
        ? endDate
        : endDate < profile.effectiveTo
          ? endDate
          : profile.effectiveTo;
    if (sliceStart <= sliceEnd) {
      intersecting.push({ taxProfile: profile, sliceStart, sliceEnd });
    }
  }

  if (intersecting.length === 0) {
    throw new Error(
      `Uncovered reporting period ${startDate} to ${endDate}: no tax profile intersects this date range`
    );
  }

  intersecting.sort((a, b) => a.sliceStart.localeCompare(b.sliceStart));

  const first = intersecting[0]!;
  if (first.sliceStart > startDate) {
    const uncoveredEnd = addDays(first.sliceStart, -1);
    throw new Error(
      `Uncovered tax profile gap from ${startDate} to ${uncoveredEnd} within reporting period ${startDate} to ${endDate}`
    );
  }

  for (let i = 1; i < intersecting.length; i += 1) {
    const prev = intersecting[i - 1]!;
    const cur = intersecting[i]!;
    const expectedNext = addDays(prev.sliceEnd, 1);
    if (cur.sliceStart < expectedNext) {
      throw new Error(
        `Overlapping tax profiles detected between ${prev.taxProfile.regimeCode} and ${cur.taxProfile.regimeCode} around ${cur.sliceStart}`
      );
    }
    if (cur.sliceStart > expectedNext) {
      const gapEnd = addDays(cur.sliceStart, -1);
      throw new Error(
        `Uncovered tax profile gap from ${expectedNext} to ${gapEnd} between ${prev.taxProfile.regimeCode} and ${cur.taxProfile.regimeCode}`
      );
    }
  }

  const last = intersecting[intersecting.length - 1]!;
  if (last.sliceEnd < endDate) {
    const uncoveredStart = addDays(last.sliceEnd, 1);
    throw new Error(
      `Uncovered tax profile gap from ${uncoveredStart} to ${endDate} within reporting period ${startDate} to ${endDate}`
    );
  }

  return intersecting;
}

/** Converts a rounded 2-decimal MonetaryDecimal value to exact integer kobo. */
export function decimalToKoboBigInt(value: Decimal.Value): bigint {
  return BigInt(round2(value).mul(100).toFixed(0));
}

/** Converts exact integer kobo back into a Decimal naira amount. */
export function koboBigIntToDecimal(kobo: bigint): Decimal {
  return d(kobo.toString()).div(100);
}

/**
 * Allocates a non-negative integer kobo total across buckets in proportion to signed integer kobo
 * weights using Euclidean largest-remainder rounding so:
 * - SUM(result) === totalKobo identically (when totalWeight > 0)
 * - Zero-weight buckets strictly receive 0n
 * - Negative-weight buckets receive proportional negative offsets when totalWeight > 0
 */
export function allocateKoboBySignedWeights(
  totalKobo: bigint,
  weightsKobo: readonly bigint[]
): bigint[] {
  const result = weightsKobo.map(() => 0n);
  if (totalKobo === 0n || weightsKobo.length === 0) {
    return result;
  }

  const totalWeight = weightsKobo.reduce((sum, w) => sum + w, 0n);
  if (totalWeight <= 0n) {
    return result;
  }

  interface BucketRemainder {
    idx: number;
    remNum: bigint;
    absWeight: bigint;
  }
  const remainders: BucketRemainder[] = [];
  let sumBase = 0n;

  for (let i = 0; i < weightsKobo.length; i += 1) {
    const w = weightsKobo[i]!;
    if (w === 0n) {
      continue;
    }
    const num = totalKobo * w;
    const truncQ = num / totalWeight;
    const rawRem = num % totalWeight;

    let base: bigint;
    let remNum: bigint;
    if (num < 0n && rawRem !== 0n) {
      base = truncQ - 1n;
      remNum = rawRem + totalWeight;
    } else {
      base = truncQ;
      remNum = rawRem;
    }

    result[i] = base;
    sumBase += base;
    remainders.push({
      idx: i,
      remNum,
      absWeight: w < 0n ? -w : w,
    });
  }

  const leftover = Number(totalKobo - sumBase);
  if (leftover > 0) {
    remainders.sort((a, b) => {
      if (b.remNum !== a.remNum) return b.remNum > a.remNum ? 1 : -1;
      if (b.absWeight !== a.absWeight) return b.absWeight > a.absWeight ? 1 : -1;
      return a.idx - b.idx;
    });
    for (let k = 0; k < leftover; k += 1) {
      const target = remainders[k];
      if (!target) break;
      result[target.idx] = (result[target.idx] ?? 0n) + 1n;
    }
  }

  return result;
}
