import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";
import { EmptyState } from "@/components/feedback/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import type { WorkspaceNavItem } from "@/lib/navigation";

export interface ModuleFoundationViewProps {
  module: WorkspaceNavItem;
  metadata: WorkspaceMetadata;
}

/**
 * Refined Institutional Ledger foundation view presenting domain scope,
 * verified accounting rules, and module roadmap without mock financial figures.
 */
export function ModuleFoundationView({
  module,
  metadata,
}: ModuleFoundationViewProps) {
  return (
    <div className="space-y-6">
      {/* Primary Ledger Sheet: Executive Scope & Accounting Basis */}
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl space-y-1">
            <CardTitle as="h2">Executive Scope &amp; Accounting Basis</CardTitle>
            <CardDescription>{module.pageDescription}</CardDescription>
          </div>
          <CardAction>
            <Button variant="outline" size="sm" asChild>
              <Link href={module.id === "reports" ? "/dashboard" : "/reports"}>
                {module.id === "reports"
                  ? "Return to Overview"
                  : "Open Financial Reports"}
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border/80">
          <div className="space-y-3 md:pr-6">
            <h3 className="text-sm font-semibold text-ink">
              Key Business Questions
            </h3>
            <ul className="space-y-2.5 text-sm leading-relaxed text-ink-secondary">
              {module.ownerQuestions.map((question) => (
                <li key={question} className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-1 size-4 shrink-0 text-positive"
                    aria-hidden="true"
                  />
                  <span>{question}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 border-t border-border/80 pt-5 md:border-t-0 md:pl-6 md:pt-0">
            <h3 className="text-sm font-semibold text-ink">
              Accounting Guardrails &amp; Ledger Anchor
            </h3>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {module.accountingBasis}
            </p>
            <div className="space-y-1 pt-1 text-xs text-ink-muted">
              <p>
                Entity &amp; Currency:{" "}
                <span className="font-medium text-ink">
                  {metadata.businessName} · {metadata.currencyCode} (₦)
                </span>
              </p>
              <p>
                Reporting Anchor:{" "}
                {metadata.connected && metadata.asOfDate ? (
                  <span className="font-numeric font-medium text-ink">
                    {metadata.asOfDate} (WAT · UTC+1)
                  </span>
                ) : (
                  <span className="font-medium text-ink-secondary">
                    Dataset connection offline
                  </span>
                )}
              </p>
            </div>
          </div>
        </CardContent>

        <CardFooter>
          <span>
            Deterministic server calculations verified prior to live analytics connection.
          </span>
          <span className="font-medium text-bronze">{module.readinessNote}</span>
        </CardFooter>
      </Card>

      {/* Secondary Ledger Sheet: Planned Module Sections (flushed table prevents nested card frames) */}
      <Card>
        <CardHeader>
          <CardTitle as="h2">Planned Analytical Sections</CardTitle>
          <CardDescription>
            Verified reporting sections prepared for integration with the deterministic financial calculation engine.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table bordered={false}>
            <TableHeader>
              <TableRow variant="section">
                <TableHead>Section</TableHead>
                <TableHead>Accounting Rules &amp; Scope</TableHead>
                <TableHead numeric>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {module.plannedSections.map((row) => (
                <TableRow key={row.section}>
                  <TableCell className="font-medium text-ink sm:whitespace-nowrap">
                    {row.section}
                  </TableCell>
                  <TableCell className="text-ink-secondary">
                    {row.scopeSummary}
                  </TableCell>
                  <TableCell numeric>
                    <Badge variant="info">{row.status}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Editorial Empty State — Zero Mock Financial Figures */}
      <EmptyState
        as="h2"
        title="Live Analytics & Visualizations Awaiting Query Connection"
        description="Executive KPI figures, interactive charts, and AI query panels render strictly from verified ledger calculations once reporting queries are connected."
      />
    </div>
  );
}
