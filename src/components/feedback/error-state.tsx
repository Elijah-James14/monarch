"use client";

import * as React from "react";
import { AlertTriangle, Check, Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  title?: string;
  description?: string;
  errorDigest?: string;
  onRetry?: () => void;
  action?: React.ReactNode;
  as?: "h2" | "h3";
  className?: string;
}

/** Accessible recoverable error card for route error boundaries and query fallbacks. */
export function ErrorState({
  title = "Unable to load workspace module",
  description = "An unexpected error prevented this view from rendering. No underlying financial or database records were modified.",
  errorDigest,
  onRetry,
  action,
  as = "h2",
  className,
}: ErrorStateProps) {
  const [copied, setCopied] = React.useState(false);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const Heading = as;

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyDigest = async () => {
    if (!errorDigest || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(errorDigest);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard denial */
    }
  };

  return (
    <Card
      role="alert"
      className={cn("border-negative-border bg-negative-bg/45", className)}
    >
      <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div
            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-negative-border bg-surface text-negative"
            aria-hidden="true"
          >
            <AlertTriangle className="size-4" />
          </div>
          <div className="space-y-1.5">
            <Heading className="text-base font-semibold tracking-tight text-ink">
              {title}
            </Heading>
            <p className="max-w-xl text-sm leading-relaxed text-ink-secondary">
              {description}
            </p>
            {errorDigest ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="font-mono text-xs text-ink-muted">
                  Reference: {errorDigest}
                </span>
                <button
                  type="button"
                  onClick={handleCopyDigest}
                  className="inline-flex min-h-11 items-center gap-1 rounded px-2 text-xs font-medium text-ink-secondary hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 lg:min-h-8"
                >
                  {copied ? (
                    <>
                      <Check className="size-3.5 text-positive" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      Copy reference
                    </>
                  )}
                </button>
                <span className="sr-only" aria-live="polite">
                  {copied ? "Reference copied to clipboard." : ""}
                </span>
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Try again
            </Button>
          ) : null}
          {action}
        </div>
      </CardContent>
    </Card>
  );
}
