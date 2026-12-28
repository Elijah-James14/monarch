import Link from "next/link";
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, Info } from "lucide-react";
import { ExplainTriggerButton } from "@/components/analyst/explain-metric-drawer";
import { formatAccountingNGN } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { buildRiskSignalExplainDescriptor } from "@/lib/analyst/explain-descriptors";
import type { RiskSignalSeverityGroup } from "@/lib/dashboard/get-dashboard-overview-data";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import type { RiskSeverity } from "@/lib/finance/risk-signals";
import { cn } from "@/lib/utils";

export interface RiskSignalsSectionProps {
  groups: RiskSignalSeverityGroup[];
  totalSignals: number;
  period?: ResolvedReportingPeriod;
}

const SEVERITY_BADGE_MAP: Record<
  RiskSeverity,
  { variant: "negative" | "warning" | "info"; label: string }
> = {
  high: { variant: "negative", label: "High Severity" },
  medium: { variant: "warning", label: "Medium Severity" },
  info: { variant: "info", label: "Informational Memo" },
};

const SIGNAL_ACCENT_STYLES: Record<RiskSeverity, string> = {
  high: "border-negative-border bg-negative-bg/35",
  medium: "border-warning-border bg-warning-bg/35",
  info: "border-info-border bg-info-bg/35",
};

/**
 * Normalizes raw ₦ strings returned by Milestone 2 risk-signals service
 * (e.g. "₦750000.00" or "₦-983530.82") into en-NG accounting formatting cleanly.
 */
export function formatRiskCurrencyText(text: string): string {
  return text.replace(/(-?)₦(-?\d+(?:\.\d+)?)/g, (_m, leadSign: string, rawNum: string) => {
    const signedRaw =
      leadSign === "-" && !rawNum.startsWith("-") ? `-${rawNum}` : rawNum;
    return formatAccountingNGN(signedRaw);
  });
}

function isTechnicalCodeLabel(label: string): boolean {
  return /^(MNR|CMP|ORD|REF)-/i.test(label.trim());
}

function SeverityIcon({ severity }: { severity: RiskSeverity }) {
  if (severity === "high") {
    return <AlertCircle className="size-4 shrink-0 text-negative" aria-hidden="true" />;
  }
  if (severity === "medium") {
    return <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />;
  }
  return <Info className="size-4 shrink-0 text-info" aria-hidden="true" />;
}

export function RiskSignalsSection({
  groups,
  totalSignals,
  period,
}: RiskSignalsSectionProps) {
  const countFor = (sev: RiskSeverity) =>
    groups.find((g) => g.severity === sev)?.signals.length ?? 0;

  return (
    <section aria-labelledby="risk-signals-heading" className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="risk-signals-heading"
              className="text-base font-semibold tracking-tight text-ink"
            >
              Business Attention &amp; Deterministic Risk Signals
            </h2>
            <Badge variant={totalSignals > 0 ? "outline" : "positive"}>
              {totalSignals} signal{totalSignals === 1 ? "" : "s"}
            </Badge>
          </div>
          <p className="max-w-[56ch] text-sm text-ink-muted">
            Rule-based profitability, stockout, return-drag, marketing breakeven, and courier recovery signals evaluated directly from ledger data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {countFor("high") > 0 ? (
            <Badge variant="negative">{countFor("high")} High</Badge>
          ) : null}
          {countFor("medium") > 0 ? (
            <Badge variant="warning">{countFor("medium")} Medium</Badge>
          ) : null}
          {countFor("info") > 0 ? (
            <Badge variant="info">{countFor("info")} Memo</Badge>
          ) : null}
        </div>
      </div>

      {groups.length === 0 ? (
        <Card className="border-positive-border bg-positive-bg/45">
          <CardContent className="flex items-start gap-3 py-5 text-sm text-ink-secondary">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-positive" aria-hidden="true" />
            <div>
              <p className="font-semibold text-ink">
                No profitability or inventory risk alerts breached thresholds in this window
              </p>
              <p className="mt-0.5 max-w-[65ch] text-xs text-ink-muted">
                All evaluated margins, active campaigns, courier recovery ratios, and stocked SKUs sit inside configured monitoring bounds.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <div key={group.severity} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
                <div className="flex items-center gap-2">
                  <SeverityIcon severity={group.severity} />
                  <h3 className="text-sm font-semibold text-ink">{group.label}</h3>
                  <Badge variant={SEVERITY_BADGE_MAP[group.severity].variant}>
                    {group.signals.length}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">{group.description}</p>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {group.signals.map((signal) => (
                  <Card
                    key={signal.id}
                    className={cn(SIGNAL_ACCENT_STYLES[signal.severity])}
                  >
                    <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={SEVERITY_BADGE_MAP[signal.severity].variant}>
                              {SEVERITY_BADGE_MAP[signal.severity].label}
                            </Badge>
                            <Badge variant="outline">{signal.categoryLabel}</Badge>
                          </div>
                          <span
                            className={cn(
                              "text-xs text-ink-muted",
                              isTechnicalCodeLabel(signal.affectedEntityLabel)
                                ? "font-mono"
                                : "font-medium"
                            )}
                          >
                            {signal.affectedEntityLabel}
                          </span>
                        </div>

                        <h4 className="text-sm font-semibold leading-snug text-balance text-ink">
                          {signal.title}
                        </h4>
                        <p className="max-w-[54ch] text-xs leading-relaxed text-ink-secondary">
                          {formatRiskCurrencyText(signal.summary)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border/80 pt-3">
                        <div className="space-y-0.5 text-xs">
                          <div>
                            <span className="text-ink-muted">Observed: </span>
                            <span className="font-numeric font-semibold text-ink">
                              {formatRiskCurrencyText(signal.metricValue)}
                            </span>
                          </div>
                          <div className="text-ink-muted">
                            Rule: {formatRiskCurrencyText(signal.thresholdOrBaseline)}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 print:hidden">
                          {period ? (
                            <ExplainTriggerButton
                              descriptor={buildRiskSignalExplainDescriptor(signal, period)}
                              variant="outline"
                            />
                          ) : null}
                          <Button asChild variant="outline" size="sm">
                            <Link href={signal.href}>
                              Open {signal.moduleLabel}
                              <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
