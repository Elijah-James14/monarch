"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  FileSpreadsheet,
  LayoutDashboard,
  Megaphone,
  MessageSquareText,
  Package,
} from "lucide-react";
import {
  WORKSPACE_NAV_ITEMS,
  type WorkspaceNavGroup,
  type WorkspaceRouteId,
} from "@/lib/navigation";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import { cn } from "@/lib/utils";

const ROUTE_ICONS: Record<
  WorkspaceRouteId,
  React.ComponentType<{ className?: string }>
> = {
  dashboard: LayoutDashboard,
  sales: BarChart3,
  inventory: Package,
  marketing: Megaphone,
  reports: FileSpreadsheet,
  analyst: MessageSquareText,
};

const NAV_GROUPS: readonly { id: WorkspaceNavGroup; label: string }[] = [
  { id: "performance", label: "Performance" },
  { id: "statements", label: "Statements & Analysis" },
];

export interface WorkspaceSidebarContentProps {
  metadata: WorkspaceMetadata;
  onNavigate?: () => void;
}

export function WorkspaceSidebarContent({
  metadata,
  onNavigate,
}: WorkspaceSidebarContentProps) {
  const pathname = usePathname();
  const normalizedPath = pathname === "/" ? "/dashboard" : pathname;

  return (
    <div className="flex h-full flex-col bg-surface-subtle text-ink">
      {/* Brand Lockup — pr-12 clears mobile drawer close button without overlap */}
      <div className="border-b border-border px-5 py-4 pr-14 lg:pr-5">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="group flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle"
        >
          <div
            aria-hidden="true"
            className="flex size-9 shrink-0 flex-col items-center justify-center rounded-md border border-brand-border bg-brand-subtle text-brand-ink-subtle"
          >
            <span className="text-sm font-bold leading-none tracking-tight">M</span>
            <span className="mt-1 h-0.5 w-4 rounded-full bg-brand" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-ink">
              MONARCH
            </p>
            <p className="truncate text-xs font-medium text-ink-muted">
              {metadata.businessName}
            </p>
          </div>
        </Link>
      </div>

      {/* Chunked Navigation within Miller/Cowan Working-Memory Limits */}
      <nav
        aria-label="Workspace modules"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {NAV_GROUPS.map((group) => {
          const items = WORKSPACE_NAV_ITEMS.filter(
            (item) => item.navGroup === group.id
          );
          return (
            <div key={group.id} className="space-y-1">
              <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-ink-muted">
                {group.label}
              </p>
              {items.map((item) => {
                const Icon = ROUTE_ICONS[item.id];
                const isActive =
                  normalizedPath === item.href ||
                  normalizedPath.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-2.5 rounded-md border px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle lg:min-h-9",
                      isActive
                        ? "border-brand-border bg-brand-subtle text-brand-ink-subtle shadow-xs"
                        : "border-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        isActive ? "text-brand" : "text-ink-muted"
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.navLabel}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Synthetic Ledger Boundary Disclosure (>=12px font floor, AA contrast) */}
      <div className="border-t border-border bg-surface-subtle p-4">
        <div className="space-y-1.5 text-xs leading-relaxed text-ink-muted">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-ink-secondary">Ledger Access</span>
            <span className="font-semibold text-positive">Read-Only</span>
          </div>
          {metadata.connected && metadata.earliestDate && metadata.asOfDate ? (
            <p>
              Window:{" "}
              <span className="font-numeric text-ink-secondary">
                {metadata.earliestDate} – {metadata.asOfDate}
              </span>
            </p>
          ) : (
            <p className="text-ink-secondary">Dataset connection offline</p>
          )}
          <p>
            Accounting:{" "}
            <span className="font-medium text-ink-secondary">
              {metadata.currencyCode} (₦)
            </span>{" "}
            · WAT (UTC+1)
          </p>
        </div>
      </div>
    </div>
  );
}
