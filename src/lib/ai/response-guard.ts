import type {
  AnalystChatApiResponse,
  GeminiNarrativeOutput,
} from "@/lib/analyst/analyst-contract";
import { d, round2 } from "@/lib/finance/precision";
import type { DispatchedToolOutcome } from "@/lib/ai/dispatcher";
import {
  ATTRIBUTION_CONVENTION_NOTICE,
  TAX_ESTIMATE_DISCLOSURE,
  VAT_MEMO_DISCLOSURE,
} from "@/lib/ai/evidence-builder";

export interface NumericFidelityResult {
  passed: boolean;
  verifiedClaims: string[];
  unverifiedClaims: string[];
}

export interface FidelityGuardOutput {
  narrative: GeminiNarrativeOutput;
  verifiedEvidence: AnalystChatApiResponse["verifiedEvidence"];
  fidelity: NumericFidelityResult;
}

const CURRENCY_LITERAL_RE =
  /(?:[+\-]\s*)?(?:₦|NGN\s*)[+\-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:(?:[MBKmk])\b|\s+(?:million|billion|thousand|mn|bn)\b)?/g;
const PCT_LITERAL_RE = /[+\-]?\s*\d+(?:\.\d+)?\s*(?:%|pp\b)/gi;
const ROAS_MULTIPLE_RE = /\b\d+(?:\.\d+)?x\b/gi;

// Static Nigerian statutory/dataset constants injected via system context
const KNOWN_POLICY_PCTS = new Set(["7.5", "30", "20", "25", "4", "3", "0"]);

function normalizeNumericValueCandidates(rawNumberStr: string): string[] {
  try {
    const num = d(rawNumberStr);
    const abs = num.abs();
    return [
      abs.toFixed(2),
      abs.toFixed(1),
      abs.toFixed(0),
      round2(abs).toFixed(2),
      // Also support percentage expression of ratios stored as decimals (e.g. 0.075 -> 7.50)
      round2(abs.mul(100)).toFixed(2),
      round2(abs.mul(100)).toFixed(1),
      round2(abs.mul(100)).toFixed(0),
    ];
  } catch {
    return [];
  }
}

/**
 * Recursively collects normalized numeric representations from all succeeded tool outputs
 * so Gemini narrative citations can be verified deterministically without guesswork.
 */
export function extractVerifiedToolNumericSet(
  outcomes: readonly DispatchedToolOutcome[]
): { exactStrings: Set<string>; numericMagnitudes: number[] } {
  const exactStrings = new Set<string>();
  const numericMagnitudes: number[] = [];

  const visit = (val: unknown, depth = 0): void => {
    if (depth > 10 || val === null || val === undefined) return;
    if (typeof val === "number" && Number.isFinite(val)) {
      numericMagnitudes.push(Math.abs(val));
      for (const c of normalizeNumericValueCandidates(String(val))) {
        exactStrings.add(c);
      }
      return;
    }
    if (typeof val === "string") {
      const cleaned = val.trim();
      if (/^[+\-]?\d+(?:\.\d+)?$/.test(cleaned)) {
        numericMagnitudes.push(Math.abs(Number(cleaned)));
        for (const c of normalizeNumericValueCandidates(cleaned)) {
          exactStrings.add(c);
        }
      } else {
        // Also extract formatted metric literals inside risk-signal strings (e.g. "-1.85 pp", "₦2,450,000.00")
        for (const cur of cleaned.match(CURRENCY_LITERAL_RE) ?? []) {
          const parsed = parseMonetaryClaimMagnitude(cur);
          if (parsed) {
            numericMagnitudes.push(parsed.magnitude);
            for (const c of normalizeNumericValueCandidates(parsed.decimalStr)) {
              exactStrings.add(c);
            }
          }
        }
        for (const pct of cleaned.match(PCT_LITERAL_RE) ?? []) {
          const numStr = pct.replace(/[%pP\s]/g, "").replace(/^\+/, "");
          if (/^-?\d+(?:\.\d+)?$/.test(numStr)) {
            numericMagnitudes.push(Math.abs(Number(numStr)));
            for (const c of normalizeNumericValueCandidates(numStr)) {
              exactStrings.add(c);
            }
          }
        }
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) visit(item, depth + 1);
      return;
    }
    if (typeof val === "object") {
      for (const v of Object.values(val as Record<string, unknown>)) {
        visit(v, depth + 1);
      }
    }
  };

  for (const tc of outcomes) {
    if (tc.succeeded) {
      visit(tc.resultPayload);
    }
  }

  return { exactStrings, numericMagnitudes };
}

function parseMonetaryClaimMagnitude(literal: string): {
  magnitude: number;
  decimalStr: string;
  hasCompactSuffix: boolean;
} | null {
  const trimmed = literal.trim();
  const suffixMatch = trimmed.match(
    /(?:([MBKmk])|\s+(million|billion|thousand|mn|bn))$/i
  );
  const rawSuffix = (suffixMatch?.[1] ?? suffixMatch?.[2] ?? "").toLowerCase();
  let multiplier = 1;
  if (rawSuffix === "k" || rawSuffix === "thousand") multiplier = 1_000;
  else if (rawSuffix === "m" || rawSuffix === "million" || rawSuffix === "mn")
    multiplier = 1_000_000;
  else if (rawSuffix === "b" || rawSuffix === "billion" || rawSuffix === "bn")
    multiplier = 1_000_000_000;

  const numericPart = trimmed
    .replace(/(?:₦|NGN)/gi, "")
    .replace(/(?:([MBKmk])|\s+(million|billion|thousand|mn|bn))$/i, "")
    .replace(/[,\s]/g, "")
    .replace(/^\+/, "");

  if (!/^-?\d+(?:\.\d+)?$/.test(numericPart)) return null;

  try {
    const scaled = d(numericPart).abs().mul(multiplier);
    return {
      magnitude: scaled.toNumber(),
      decimalStr: scaled.toFixed(2),
      hasCompactSuffix: rawSuffix.length > 0,
    };
  } catch {
    return null;
  }
}

function claimMatchesVerifiedTools(
  rawLiteral: string,
  kind: "currency" | "pct" | "roas",
  toolSet: { exactStrings: Set<string>; numericMagnitudes: number[] }
): boolean {
  if (kind === "currency") {
    const parsed = parseMonetaryClaimMagnitude(rawLiteral);
    if (!parsed) return false;
    if (parsed.decimalStr === "0.00" && toolSet.numericMagnitudes.includes(0)) {
      return true;
    }
    if (!parsed.hasCompactSuffix) {
      if (toolSet.exactStrings.has(parsed.decimalStr)) return true;
      // Also allow whole-naira rounded presentation of exact kobo strings (tolerance <= ₦1.00)
      return toolSet.numericMagnitudes.some(
        (m) => Math.abs(m - parsed.magnitude) <= 1.01
      );
    }
    // Compact notation (e.g. ₦21.87m -> 21,870,000 matches 21,870,380.42 within 1% / compact step)
    const relTolerance = Math.max(1000, parsed.magnitude * 0.012);
    return toolSet.numericMagnitudes.some(
      (m) => Math.abs(m - parsed.magnitude) <= relTolerance
    );
  }

  const numStr = rawLiteral
    .replace(/[%pPxX\s]/g, "")
    .replace(/^\+/, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(numStr)) return true;
  const absNum = d(numStr).abs();
  const absNumTwo = absNum.toFixed(2);
  const absNumOne = absNum.toFixed(1);
  const absNumZero = absNum.toFixed(0);

  if (
    kind === "pct" &&
    (KNOWN_POLICY_PCTS.has(absNumZero) || KNOWN_POLICY_PCTS.has(absNumOne))
  ) {
    return true;
  }

  if (
    toolSet.exactStrings.has(absNumTwo) ||
    toolSet.exactStrings.has(absNumOne) ||
    toolSet.exactStrings.has(absNumZero)
  ) {
    return true;
  }

  const val = absNum.toNumber();
  return toolSet.numericMagnitudes.some((m) => Math.abs(m - val) <= 0.11);
}

/**
 * Verifies every currency, percentage, pp, and ROAS numeric citation in Gemini's
 * narrative prose strictly against succeeded BI tool payloads.
 */
export function verifyNarrativeNumbersAgainstTools(
  narrative: GeminiNarrativeOutput,
  outcomes: readonly DispatchedToolOutcome[]
): NumericFidelityResult {
  const succeededCount = outcomes.filter((o) => o.succeeded).length;
  const toolSet = extractVerifiedToolNumericSet(outcomes);

  const proseSegments = [
    narrative.directAnswer,
    narrative.executiveSummary ?? "",
    narrative.periodComparisonSummary ?? "",
    narrative.interpretation,
    ...narrative.possibleExplanations,
  ].join("\n");

  const verifiedClaims: string[] = [];
  const unverifiedClaims: string[] = [];

  const recordMatch = (literal: string, ok: boolean) => {
    const clean = literal.trim();
    if (!clean) return;
    if (ok) {
      if (!verifiedClaims.includes(clean)) verifiedClaims.push(clean);
    } else if (!unverifiedClaims.includes(clean)) {
      unverifiedClaims.push(clean);
    }
  };

  for (const m of proseSegments.match(CURRENCY_LITERAL_RE) ?? []) {
    const ok =
      succeededCount > 0 && claimMatchesVerifiedTools(m, "currency", toolSet);
    recordMatch(m, ok);
  }

  for (const m of proseSegments.match(PCT_LITERAL_RE) ?? []) {
    const numOnly = m.replace(/[%pP\s+\-]/g, "");
    if (succeededCount === 0 && !KNOWN_POLICY_PCTS.has(numOnly)) {
      recordMatch(m, false);
    } else {
      const ok = claimMatchesVerifiedTools(m, "pct", toolSet);
      recordMatch(m, ok);
    }
  }

  for (const m of proseSegments.match(ROAS_MULTIPLE_RE) ?? []) {
    const ok =
      succeededCount > 0 && claimMatchesVerifiedTools(m, "roas", toolSet);
    recordMatch(m, ok);
  }

  return {
    passed: unverifiedClaims.length === 0,
    verifiedClaims,
    unverifiedClaims,
  };
}

export function normalizeRecommendations(
  recs: GeminiNarrativeOutput["recommendations"]
): GeminiNarrativeOutput["recommendations"] {
  return recs.map((rec) => {
    let href: GeminiNarrativeOutput["recommendations"][number]["href"] = rec.href;
    if ((rec.href as string) === "/products") href = "/inventory";
    if ((rec.href as string) === "/reports/pnl") href = "/reports";
    return { ...rec, href };
  });
}

function appendUnique(items: string[], text: string): void {
  const cleaned = text.trim();
  if (!cleaned) return;
  if (!items.includes(cleaned)) {
    items.push(cleaned);
  }
}

/**
 * Post-generation fidelity & accounting disclosure guard.
 * Ensures unverified figures can never pose as verified facts and mandatory
 * Nigerian tax, VAT, attribution, and partial-failure disclosures stay intact.
 */
export function applyPostGenerationFidelityGuard(params: {
  narrative: GeminiNarrativeOutput;
  outcomes: readonly DispatchedToolOutcome[];
  verifiedEvidence: AnalystChatApiResponse["verifiedEvidence"];
  incompleteInvestigationNotice?: string | null;
}): FidelityGuardOutput {
  const succeededTools = params.outcomes.filter((o) => o.succeeded);
  const fidelity = verifyNarrativeNumbersAgainstTools(
    params.narrative,
    params.outcomes
  );

  const normalizedRecs = normalizeRecommendations(params.narrative.recommendations);
  const nextUncertainties = [...params.narrative.uncertaintiesAndLimitations];
  const nextDisclosures = params.verifiedEvidence
    ? [...params.verifiedEvidence.disclosures]
    : [];

  let guardedDirectAnswer = params.narrative.directAnswer;
  let guardedExecutiveSummary = params.narrative.executiveSummary;
  let guardedComparisonSummary = params.narrative.periodComparisonSummary;
  let guardedInterpretation = params.narrative.interpretation;
  let guardedExplanations = [...params.narrative.possibleExplanations];

  if (!fidelity.passed) {
    const sample = fidelity.unverifiedClaims.slice(0, 4).join(", ");
    const warning =
      succeededTools.length === 0
        ? `No deterministic ledger tools executed for this prompt; narrative figures (${sample}) could not be verified and were excluded from authoritative metrics.`
        : `Fidelity check note: One or more figures mentioned in prose (${sample}) did not directly match returned tool outputs and must not be treated as verified ledger facts.`;

    appendUnique(nextUncertainties, warning);
    if (params.verifiedEvidence) {
      appendUnique(nextDisclosures, warning);
    }

    if (succeededTools.length === 0) {
      guardedDirectAnswer =
        "No verified financial tool outputs were retrieved for those figures, so numeric claims have been withheld. Re-run with a specific reporting period or topic to inspect authoritative MONARCH ledger numbers.";
      guardedExecutiveSummary = null;
      guardedComparisonSummary = null;
      guardedInterpretation =
        "Authoritative figures in MONARCH Intelligence are emitted strictly from validated read-only PostgreSQL BI tools.";
      guardedExplanations = [];
    } else {
      // Tag unverified monetary tokens inline so readers clearly see they are outside tool provenance
      const annotateUnverified = (txt: string): string => {
        let out = txt;
        for (const claim of fidelity.unverifiedClaims) {
          if (claim && out.includes(claim) && !out.includes(`${claim} [unverified]`)) {
            out = out.split(claim).join(`${claim} [unverified]`);
          }
        }
        return out;
      };
      guardedDirectAnswer = annotateUnverified(guardedDirectAnswer);
      guardedExecutiveSummary = guardedExecutiveSummary
        ? annotateUnverified(guardedExecutiveSummary)
        : null;
      guardedComparisonSummary = guardedComparisonSummary
        ? annotateUnverified(guardedComparisonSummary)
        : null;
      guardedInterpretation = annotateUnverified(guardedInterpretation);
      guardedExplanations = guardedExplanations.map(annotateUnverified);
    }
  }

  if (params.incompleteInvestigationNotice) {
    appendUnique(nextUncertainties, params.incompleteInvestigationNotice);
    if (params.verifiedEvidence) {
      appendUnique(nextDisclosures, params.incompleteInvestigationNotice);
    }
  }

  // Enforce mandatory domain disclosures based on executed tools or prose discussion
  const calledNames = new Set(succeededTools.map((t) => t.toolName));
  const combinedProse = `${guardedDirectAnswer} ${guardedInterpretation}`.toLowerCase();

  if (
    calledNames.has("get_profit_and_loss") ||
    calledNames.has("get_business_overview") ||
    calledNames.has("compare_reporting_periods") ||
    /\b(tax|npat|net profit|cita|nta|development levy)\b/.test(combinedProse)
  ) {
    appendUnique(nextUncertainties, TAX_ESTIMATE_DISCLOSURE);
    if (params.verifiedEvidence) appendUnique(nextDisclosures, TAX_ESTIMATE_DISCLOSURE);
  }

  if (/\bvat\b/.test(combinedProse) || calledNames.has("get_profit_and_loss")) {
    if (params.verifiedEvidence) appendUnique(nextDisclosures, VAT_MEMO_DISCLOSURE);
  }

  if (
    calledNames.has("get_marketing_performance") ||
    calledNames.has("get_campaign_contribution") ||
    /\b(roas|attribution|campaign|ad spend)\b/.test(combinedProse)
  ) {
    appendUnique(nextUncertainties, ATTRIBUTION_CONVENTION_NOTICE);
    if (params.verifiedEvidence) appendUnique(nextDisclosures, ATTRIBUTION_CONVENTION_NOTICE);
  }

  const guardedNarrative: GeminiNarrativeOutput = {
    ...params.narrative,
    directAnswer: guardedDirectAnswer,
    executiveSummary: guardedExecutiveSummary,
    periodComparisonSummary: guardedComparisonSummary,
    interpretation: guardedInterpretation,
    possibleExplanations: guardedExplanations.slice(0, 5),
    recommendations: normalizedRecs.slice(0, 4),
    uncertaintiesAndLimitations: nextUncertainties.slice(0, 5),
  };

  const guardedEvidence: AnalystChatApiResponse["verifiedEvidence"] =
    params.verifiedEvidence
      ? {
          ...params.verifiedEvidence,
          disclosures: nextDisclosures,
        }
      : null;

  return {
    narrative: guardedNarrative,
    verifiedEvidence: guardedEvidence,
    fidelity,
  };
}
