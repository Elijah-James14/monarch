import * as React from "react";
import { cn } from "@/lib/utils";

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded border border-border/70 bg-surface-muted motion-reduce:animate-none",
        className
      )}
      aria-hidden="true"
      {...props}
    />
  );
}
