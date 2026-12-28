import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="ledger-card"
      className={cn(
        "rounded-lg border border-border bg-surface text-ink shadow-xs",
        className
      )}
      {...props}
    />
  );
}

export interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  bordered?: boolean;
}

export function CardHeader({
  className,
  bordered = true,
  ...props
}: CardHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 px-5 py-4",
        bordered && "border-b border-border",
        className
      )}
      {...props}
    />
  );
}

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  as?: "h2" | "h3" | "h4";
}

export function CardTitle({
  as = "h2",
  className,
  ...props
}: CardTitleProps) {
  const Tag = as;
  const scaleClass =
    as === "h2"
      ? "text-base font-semibold tracking-tight text-ink"
      : "text-sm font-semibold tracking-tight text-ink";

  return <Tag className={cn(scaleClass, className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn("text-sm leading-relaxed text-ink-muted", className)} {...props} />
  );
}

export function CardAction({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex shrink-0 items-center gap-2", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function CardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-b-lg border-t border-border bg-surface-subtle/90 px-5 py-3 text-xs text-ink-muted",
        className
      )}
      {...props}
    />
  );
}
