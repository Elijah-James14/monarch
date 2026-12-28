import * as React from "react";
import { cn } from "@/lib/utils";

export const FIELD_CONTROL_BASE =
  "min-h-11 rounded-md border border-border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors motion-reduce:transition-none placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9";

export const SelectControl = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function SelectControl({ className, ...props }, ref) {
  return <select ref={ref} className={cn(FIELD_CONTROL_BASE, className)} {...props} />;
});

export const InputControl = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function InputControl({ className, ...props }, ref) {
  return <input ref={ref} className={cn(FIELD_CONTROL_BASE, className)} {...props} />;
});
