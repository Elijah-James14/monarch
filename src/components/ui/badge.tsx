import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-xs font-medium leading-4 whitespace-nowrap transition-colors motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default: "border-brand-border bg-brand-subtle text-brand-ink-subtle",
        secondary: "border-border bg-surface-muted text-ink-secondary",
        outline: "border-border-strong bg-surface-subtle text-ink-secondary",
        emerald: "border-brand-border bg-brand-subtle text-brand-ink-subtle",
        positive: "border-positive-border bg-positive-bg text-positive",
        warning: "border-warning-border bg-warning-bg text-warning",
        negative: "border-negative-border bg-negative-bg text-negative",
        info: "border-info-border bg-info-bg text-info",
        bronze: "border-bronze-border bg-bronze-subtle text-bronze",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />;
}
