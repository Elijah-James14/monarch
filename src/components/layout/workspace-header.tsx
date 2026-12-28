"use client";

import * as React from "react";
import { Calendar, ChevronDown, Clock3, Menu, ShieldCheck } from "lucide-react";
import { usePathname } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import { getNavigationItemByPath } from "@/lib/navigation";

export interface WorkspaceHeaderProps {
  metadata: WorkspaceMetadata;
  onOpenMobileMenu: () => void;
}

type ActiveDisclosure = "demo" | "period" | null;

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function getPeriodAnchorSummary(metadata: WorkspaceMetadata): {
  monthLabel: string;
  windowRange: string;
} {
  const iso = metadata.asOfDate;
  if (!metadata.connected || !iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { monthLabel: "Period pending", windowRange: "Awaiting dataset anchor" };
  }
  const [yearStr, monthStr] = iso.split("-");
  const monthName = SHORT_MONTHS[Number(monthStr) - 1];
  if (!monthName) {
    return { monthLabel: "Period pending", windowRange: iso };
  }
  return {
    monthLabel: `${monthName} ${yearStr}`,
    windowRange: `${yearStr}-${monthStr}-01 – ${iso}`,
  };
}

export function WorkspaceHeader({
  metadata,
  onOpenMobileMenu,
}: WorkspaceHeaderProps) {
  const pathname = usePathname();
  const activeRoute = getNavigationItemByPath(pathname);
  const periodAnchor = getPeriodAnchorSummary(metadata);
  const [openState, setOpenState] = React.useState<{
    pathname: string;
    panel: Exclude<ActiveDisclosure, null>;
  } | null>(null);
  const openPanel: ActiveDisclosure =
    openState && openState.pathname === pathname ? openState.panel : null;
  const headerRef = React.useRef<HTMLDivElement>(null);
  const lastTriggerRef = React.useRef<HTMLButtonElement | null>(null);

  const closePanel = React.useCallback((restoreFocus: boolean) => {
    setOpenState(null);
    if (restoreFocus) {
      const trigger = lastTriggerRef.current;
      requestAnimationFrame(() => {
        trigger?.focus();
      });
    }
  }, []);

  React.useEffect(() => {
    if (!openPanel) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePanel(true);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (
        headerRef.current &&
        !headerRef.current.contains(event.target as Node)
      ) {
        closePanel(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [closePanel, openPanel]);

  const togglePanel = (
    target: Exclude<ActiveDisclosure, null>,
    triggerEl: HTMLButtonElement
  ) => {
    lastTriggerRef.current = triggerEl;
    setOpenState((current) =>
      current && current.pathname === pathname && current.panel === target
        ? null
        : { pathname, panel: target }
    );
  };

  return (
    <div ref={headerRef} className="print:hidden">
      {/* Compact Sticky Top Bar (<64px on mobile; full horizontal bar on lg+) */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface-subtle/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={onOpenMobileMenu}
              className="shrink-0 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="size-4" aria-hidden="true" />
            </Button>

            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight text-ink sm:text-xl">
                {activeRoute.pageTitle}
              </h1>
              {/* Desktop inline dataset anchor strip */}
              <div className="mt-0.5 hidden items-center gap-2 text-xs text-ink-muted lg:flex">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
                  <Clock3 className="size-3.5 text-ink-muted" aria-hidden="true" />
                  {metadata.connected && metadata.asOfDate ? (
                    <>
                      Data as of{" "}
                      <span className="font-numeric">{metadata.asOfDate}</span>
                    </>
                  ) : (
                    "Dataset offline"
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span>Currency: {metadata.currencyCode} (₦)</span>
                <span aria-hidden="true">·</span>
                <span>Timezone: WAT (UTC+1)</span>
              </div>
            </div>
          </div>

          {/* Desktop interactive disclosures (keyboard, hover/click, >=24px target) */}
          <div className="hidden shrink-0 items-center gap-2 lg:flex">
            <button
              type="button"
              aria-expanded={openPanel === "demo"}
              aria-controls="header-disclosure-panel"
              onClick={(e) => togglePanel("demo", e.currentTarget)}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-bronze-border bg-bronze-subtle px-2.5 py-1 text-xs font-medium text-bronze transition-colors motion-reduce:transition-none hover:bg-bronze-subtle/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle"
            >
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Synthetic Demo Data</span>
              <ChevronDown
                className={`size-3.5 transition-transform motion-reduce:transition-none ${
                  openPanel === "demo" ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              aria-expanded={openPanel === "period"}
              aria-controls="header-disclosure-panel"
              onClick={(e) => togglePanel("period", e.currentTarget)}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-xs transition-colors motion-reduce:transition-none hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle"
            >
              <Calendar className="size-3.5 text-ink-muted" aria-hidden="true" />
              <span>
                Dataset Anchor ·{" "}
                <span className="font-numeric">{periodAnchor.monthLabel}</span>
              </span>
              <Badge variant="secondary" className="font-numeric px-1.5 py-0">
                As of {metadata.asOfDate ?? "pending"}
              </Badge>
              <ChevronDown
                className={`size-3.5 text-ink-muted transition-transform motion-reduce:transition-none ${
                  openPanel === "period" ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>

      {/* Non-sticky Mobile Context Bar — prevents sticky header crowding on narrow screens */}
      <div className="border-b border-border bg-surface-subtle/80 px-4 py-3 sm:px-6 lg:hidden">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
              <Clock3 className="size-3.5 text-ink-muted" aria-hidden="true" />
              {metadata.connected && metadata.asOfDate ? (
                <>
                  Data as of{" "}
                  <span className="font-numeric">{metadata.asOfDate}</span>
                </>
              ) : (
                "Dataset offline"
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span>{metadata.currencyCode} (₦)</span>
            <span aria-hidden="true">·</span>
            <span>WAT (UTC+1)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={openPanel === "period"}
              aria-controls="header-disclosure-panel"
              onClick={(e) => togglePanel("period", e.currentTarget)}
              className="inline-flex min-h-11 flex-1 items-center justify-between gap-2 rounded-md border border-border-control bg-surface px-3 py-2 text-xs font-medium text-ink shadow-xs transition-colors motion-reduce:transition-none hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle"
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <Calendar className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                <span className="truncate">
                  <span className="font-numeric">{periodAnchor.monthLabel}</span> ·{" "}
                  <span className="text-ink-secondary">Anchor</span>
                </span>
              </span>
              <ChevronDown
                className={`size-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${
                  openPanel === "period" ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              aria-expanded={openPanel === "demo"}
              aria-controls="header-disclosure-panel"
              onClick={(e) => togglePanel("demo", e.currentTarget)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-bronze-border bg-bronze-subtle px-3 py-2 text-xs font-medium text-bronze transition-colors motion-reduce:transition-none hover:bg-bronze-subtle/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle"
            >
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Synthetic Demo</span>
            </button>
          </div>
        </div>
      </div>

      {/* Shared Accessible Disclosure Panel (works on keyboard, tap, and click) */}
      {openPanel ? (
        <div
          id="header-disclosure-panel"
          role="region"
          aria-label={
            openPanel === "demo"
              ? "Demonstration dataset disclosure"
              : "Reporting period disclosure"
          }
          className="border-b border-border bg-surface px-4 py-3 text-sm text-ink-secondary sm:px-6"
        >
          <div className="mx-auto flex max-w-[1440px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {openPanel === "demo" ? (
              <p className="max-w-3xl text-xs leading-relaxed sm:text-sm">
                <strong className="font-semibold text-ink">
                  Synthetic Retail Ledger ({metadata.businessName}):
                </strong>{" "}
                24 complete calendar months of deterministic accounting records anchored to{" "}
                <span className="font-numeric font-medium text-ink">
                  {metadata.asOfDate ?? "2026-11-30"}
                </span>
                . Public portfolio demo with read-only financial access and zero external store webhooks.
              </p>
            ) : (
              <p className="max-w-3xl text-xs leading-relaxed sm:text-sm">
                <strong className="font-semibold text-ink">
                  Reporting Window Anchor:
                </strong>{" "}
                Defaults to Latest Complete Calendar Month (
                <span className="font-numeric font-medium text-ink">
                  {periodAnchor.windowRange}
                </span>
                , Previous-Period comparison).{" "}
                {pathname === "/analyst"
                  ? "Ask questions anchored to live MONARCH reporting boundaries inside the AI Business Analyst workspace."
                  : "Use the Period Selection bar below to switch presets, granularity, comparison mode, or custom ranges within dataset bounds."}
              </p>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => closePanel(true)}
              className="self-start sm:self-center"
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
