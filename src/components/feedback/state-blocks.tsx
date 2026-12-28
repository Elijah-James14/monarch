import type * as React from "react";
import { BookOpenCheck } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface LoadingStateProps {
  title?: string;
  description?: string;
  variant?: "overview" | "table" | "statement" | "analyst";
  rows?: number;
  cards?: number;
  className?: string;
}

/** Structural skeleton state matching financial cards, statement rows, or analyst threads. */
export function LoadingState({
  title = "Loading workspace module",
  description = "Preparing deterministic reporting view.",
  variant = "overview",
  rows = 5,
  cards = 4,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={title}
      className={cn("space-y-5", className)}
    >
      <div className="sr-only">
        {title}. {description}
      </div>

      {variant === "overview" && cards > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: cards }).map((_, idx) => (
            <Card key={idx} className="p-5">
              <div className="space-y-3">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-7 w-36" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {variant === "analyst" ? (
        <Card>
          <CardHeader bordered={false} className="gap-2 border-b border-border/80">
            <Skeleton className="h-4 w-52" />
            <Skeleton className="h-3.5 w-80 max-w-full" />
          </CardHeader>
          <CardContent className="space-y-4 py-5">
            <Skeleton className="h-16 w-4/5" />
            <Skeleton className="ml-auto h-12 w-3/5" />
            <Skeleton className="h-11 w-full" />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader bordered={false} className="flex-row items-center justify-between border-b border-border/80">
            <div className="space-y-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
            <Skeleton className="h-9 w-28" />
          </CardHeader>
          <CardContent className="space-y-3.5 py-5">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 border-b border-border/50 pb-3 last:border-b-0 last:pb-0">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  as?: "h2" | "h3";
  className?: string;
}

/**
 * Editorial ledger empty state using an inline icon-and-title flow without
 * decorative centered icon boxes.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  as = "h2",
  className,
}: EmptyStateProps) {
  const Heading = as;

  return (
    <Card className={cn("bg-surface-subtle", className)}>
      <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0 text-bronze" aria-hidden="true">
            {icon ?? <BookOpenCheck className="size-5" />}
          </span>
          <div className="max-w-2xl space-y-1">
            <Heading className="text-base font-semibold tracking-tight text-ink">
              {title}
            </Heading>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {description}
            </p>
          </div>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </CardContent>
    </Card>
  );
}
