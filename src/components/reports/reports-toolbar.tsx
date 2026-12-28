"use client";

import Link from "next/link";
import { Download, FileSpreadsheet, Printer, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PERIOD_PRESET_OPTIONS, type ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";

export interface ReportsToolbarProps {
  params: ParsedOverviewParams;
  period: ResolvedReportingPeriod;
}

function buildExportHref(
  format: "csv" | "xlsx",
  params: ParsedOverviewParams,
  period: ResolvedReportingPeriod
): string {
  const qs = new URLSearchParams();
  qs.set("format", format);
  qs.set("preset", params.preset);
  if (params.preset === "custom") {
    qs.set("start", period.startDate);
    qs.set("end", period.endDate);
  }
  if (params.granularitySource === "explicit") {
    qs.set("granularity", params.granularity);
  }
  if (params.compareMode !== "pop") {
    qs.set("compare", params.compareMode);
  }
  return `/api/reports/export?${qs.toString()}`;
}

export function ReportsToolbar({ params, period }: ReportsToolbarProps) {
  const csvHref = buildExportHref("csv", params, period);
  const xlsxHref = buildExportHref("xlsx", params, period);
  const presetLabel =
    PERIOD_PRESET_OPTIONS.find((opt) => opt.value === period.preset)?.label ??
    "Selected Period";
  const analystHref = `/analyst?prompt=${encodeURIComponent(
    `Summarize the ${presetLabel} (${period.startDate} to ${period.endDate}) Operating P&L, tax provisions, and margin drivers.`
  )}`;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 print:hidden">
      <div className="space-y-0.5">
        <p className="text-sm font-semibold text-ink">Statement Actions &amp; Exports</p>
        <p className="text-xs text-ink-muted">
          Deterministic decimal-safe exports and print-ready high-contrast light statement layout.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="size-3.5" aria-hidden="true" />
          Print / Save PDF
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href={csvHref} download>
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </a>
        </Button>
        <Button asChild variant="default" size="sm">
          <a href={xlsxHref} download>
            <FileSpreadsheet className="size-3.5" aria-hidden="true" />
            Export Excel (.xlsx)
          </a>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={analystHref}>
            <Sparkles className="size-3.5 text-brand" aria-hidden="true" />
            Explain in AI Analyst
          </Link>
        </Button>
      </div>
    </div>
  );
}
