import { Scale, ShieldAlert } from "lucide-react";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ProfitAndLossReport } from "@/lib/finance/pnl";
import { d, toMoneyString } from "@/lib/finance/precision";

export interface TaxAndVatDisclosuresProps {
  report: ProfitAndLossReport;
}

const TIER_LABEL: Record<"small_exempt" | "medium" | "standard", string> = {
  small_exempt: "Small Company Tier (0% CIT)",
  medium: "Medium Turnover Tier (20% CIT)",
  standard: "Standard Rate Tier (30% CIT)",
};

export function TaxAndVatDisclosures({ report }: TaxAndVatDisclosuresProps) {
  const { summary, datasetContext, disclosures } = report;
  const { taxBreakdownByRegime, vatReconciliationMemo } = summary;

  return (
    <section
      aria-labelledby="tax-vat-disclosures-heading"
      className="grid grid-cols-1 gap-6 xl:grid-cols-12"
    >
      <h2 id="tax-vat-disclosures-heading" className="sr-only">
        Illustrative Nigerian Tax Regimes and Simplified VAT Reconciliation
      </h2>

      {/* Effective-Dated Tax Regimes Card */}
      <Card className="xl:col-span-7" data-slot="ledger-card">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle as="h3" className="flex items-center gap-2">
              <Scale className="size-4 text-brand" aria-hidden="true" />
              Illustrative Nigerian Tax Regime Slices
            </CardTitle>
            <Badge variant="bronze">Non-Statutory Estimate</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Effective-dated corporate income tax (PRE_2026_CITA_VATA through 2025-12-31; NTA_2025
            effective from 2026-01-01), tertiary education tax, and development levy profiles
            evaluated against each slice&apos;s trailing-12-month turnover and assumed fixed assets
            of{" "}
            <span className="font-numeric font-medium text-ink">
              <Money value={datasetContext.assumedFixedAssetsValue} />
            </span>
            .
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {taxBreakdownByRegime.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-ink-secondary">
              No tax regime slices found for this window.
            </div>
          ) : (
            <div className="space-y-3">
              {taxBreakdownByRegime.map((slice) => (
                <div
                  key={`${slice.regimeCode}-${slice.sliceStart}`}
                  className="rounded-md border border-border/80 bg-surface-subtle/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-2.5">
                    <div>
                      <p className="text-sm font-semibold text-ink">{slice.profileName}</p>
                      <p className="font-numeric text-xs text-ink-muted">
                        {slice.regimeCode} · Slice window {slice.sliceStart} → {slice.sliceEnd}
                      </p>
                    </div>
                    <Badge
                      variant={slice.turnoverTier === "small_exempt" ? "positive" : "info"}
                    >
                      {TIER_LABEL[slice.turnoverTier]}
                    </Badge>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-ink-muted">Slice Trailing 12M Turnover</dt>
                      <dd className="mt-0.5 font-numeric font-semibold text-ink">
                        <Money value={slice.sliceAnnualizedOperatingTurnover} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Accounting Slice PBT</dt>
                      <dd className="mt-0.5 font-numeric font-semibold text-ink">
                        <Money value={slice.slicePbt} emphasizeNegative />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Total Illustrative Tax</dt>
                      <dd className="mt-0.5 font-numeric font-semibold text-ink">
                        <Money value={slice.illustrativeTotalTaxProvision} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Illustrative CIT</dt>
                      <dd className="mt-0.5 font-numeric text-ink-secondary">
                        <Money value={slice.illustrativeCorporateIncomeTax} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Tertiary Education Tax</dt>
                      <dd className="mt-0.5 font-numeric text-ink-secondary">
                        <Money value={slice.illustrativeTertiaryEducationTax} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Development Levy</dt>
                      <dd className="mt-0.5 font-numeric text-ink-secondary">
                        <Money value={slice.illustrativeDevelopmentLevy} />
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-2.5 max-w-[66ch] text-xs leading-relaxed text-ink-muted">
                    {slice.methodologyNotes}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>

        <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <p className="max-w-[66ch]">{disclosures.taxMethodology}</p>
          </div>
        </CardFooter>
      </Card>

      {/* Simplified VAT Reconciliation Memo Card */}
      <Card className="xl:col-span-5" data-slot="ledger-card">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle as="h3">Simplified VAT Reconciliation Memo</CardTitle>
            <Badge variant="outline">Outside Revenue</Badge>
          </div>
          <CardDescription className="max-w-[46ch]">
            7.5% VAT extracted from VAT-inclusive merchandise and taxable delivery charges;
            recoverable input VAT requires qualifying supplier tax invoices.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <dl className="divide-y divide-border/75 rounded-md border border-border/80 bg-surface-subtle/45 px-4 text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-ink-secondary">Output VAT Collected (Sales + Delivery)</dt>
              <dd className="shrink-0 font-numeric font-medium text-ink">
                <Money value={vatReconciliationMemo.outputVatCollected} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-ink-secondary">Less: Output VAT Reversed on Refunds</dt>
              <dd className="shrink-0 font-numeric text-ink-secondary">
                <Money
                  value={toMoneyString(d(vatReconciliationMemo.outputVatReversed).negated())}
                  accountingParens
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-ink-secondary">Less: Recoverable Input VAT (Inventory)</dt>
              <dd className="shrink-0 font-numeric text-ink-secondary">
                <Money
                  value={toMoneyString(
                    d(vatReconciliationMemo.recoverableInputVatInventory).negated()
                  )}
                  accountingParens
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-ink-secondary">
                Less: Recoverable Input VAT (OpEx &amp; Marketing)
              </dt>
              <dd className="shrink-0 font-numeric text-ink-secondary">
                <Money
                  value={toMoneyString(
                    d(vatReconciliationMemo.recoverableInputVatExpensesAndMarketing).negated()
                  )}
                  accountingParens
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5 font-medium">
              <dt className="text-ink">Total Recoverable Input VAT</dt>
              <dd className="shrink-0 font-numeric text-ink">
                <Money
                  value={toMoneyString(
                    d(vatReconciliationMemo.totalRecoverableInputVat).negated()
                  )}
                  accountingParens
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3 ledger-total-rule">
              <dt className="font-semibold text-ink">Illustrative Net VAT Position</dt>
              <dd className="shrink-0 font-numeric font-bold text-ink">
                <Money
                  value={vatReconciliationMemo.illustrativeNetVatPosition}
                  emphasizeNegative
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5 text-xs">
              <dt className="text-ink-muted">
                Non-Recoverable Input VAT (Embedded in Inventory &amp; OpEx)
              </dt>
              <dd className="shrink-0 font-numeric font-medium text-ink-secondary">
                <Money value={vatReconciliationMemo.nonRecoverableVatIncludedInCosts} />
              </dd>
            </div>
          </dl>
        </CardContent>

        <CardFooter className="border-t border-border/80 bg-surface-subtle/40 text-xs text-ink-muted">
          <p className="max-w-[54ch]">{vatReconciliationMemo.disclosure}</p>
        </CardFooter>
      </Card>
    </section>
  );
}
