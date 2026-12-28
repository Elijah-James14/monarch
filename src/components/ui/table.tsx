import * as React from "react";
import { cn } from "@/lib/utils";

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  /** Disable outer border/radius when flushed cleanly inside a Card container. */
  bordered?: boolean;
  containerClassName?: string;
}

export function Table({
  className,
  containerClassName,
  bordered = true,
  ...props
}: TableProps) {
  return (
    <div
      className={cn(
        "relative w-full overflow-x-auto bg-surface print:overflow-visible",
        bordered && "rounded-md border border-border",
        containerClassName
      )}
    >
      <table
        className={cn("w-full caption-bottom border-collapse text-sm text-ink", className)}
        {...props}
      />
    </div>
  );
}

export interface TableHeaderProps
  extends React.HTMLAttributes<HTMLTableSectionElement> {
  stickyHeader?: boolean;
}

export function TableHeader({
  className,
  stickyHeader = false,
  ...props
}: TableHeaderProps) {
  return (
    <thead
      className={cn(
        "border-b border-border bg-surface-subtle text-ink-secondary",
        stickyHeader && "sticky top-0 z-20",
        className
      )}
      {...props}
    />
  );
}

export function TableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("divide-y divide-border/80", className)} {...props} />;
}

export function TableFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot
      className={cn(
        "border-t border-border-strong bg-surface-muted font-semibold text-ink ledger-total-rule",
        className
      )}
      {...props}
    />
  );
}

export type TableRowVariant =
  | "default"
  | "section"
  | "indent"
  | "subtotal"
  | "total";

export interface TableRowProps
  extends React.HTMLAttributes<HTMLTableRowElement> {
  variant?: TableRowVariant;
}

export function TableRow({
  className,
  variant = "default",
  ...props
}: TableRowProps) {
  const variantClasses: Record<TableRowVariant, string> = {
    default: "transition-colors motion-reduce:transition-none hover:bg-surface-muted/65",
    section: "border-y border-border bg-surface-subtle font-semibold text-ink",
    indent:
      "text-ink-secondary transition-colors motion-reduce:transition-none hover:bg-surface-muted/65 [&_td:first-child]:pl-7",
    subtotal:
      "border-t border-border-strong bg-surface-subtle font-semibold text-ink",
    total:
      "border-t border-border-strong bg-surface-muted font-semibold text-ink ledger-total-rule [&_td]:border-b-[3px] [&_td]:border-double [&_td]:border-ink-secondary",
  };

  return (
    <tr
      data-row-variant={variant}
      className={cn("group/row", variantClasses[variant], className)}
      {...props}
    />
  );
}

export interface TableHeadProps
  extends React.ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
  stickyColumn?: boolean;
}

export function TableHead({
  className,
  numeric = false,
  stickyColumn = false,
  scope = "col",
  ...props
}: TableHeadProps) {
  return (
    <th
      scope={scope}
      className={cn(
        "h-10 whitespace-nowrap px-4 align-middle text-xs font-semibold uppercase tracking-wide text-ink-muted",
        numeric ? "text-right font-numeric" : "text-left",
        stickyColumn && "sticky left-0 z-30 border-r border-border bg-surface-subtle print:static",
        className
      )}
      {...props}
    />
  );
}

export interface TableCellProps
  extends React.TdHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
  stickyColumn?: boolean;
}

export function TableCell({
  className,
  numeric = false,
  stickyColumn = false,
  ...props
}: TableCellProps) {
  return (
    <td
      className={cn(
        "px-4 py-3 align-top text-sm leading-relaxed",
        numeric && "whitespace-nowrap text-right font-numeric",
        stickyColumn &&
          "sticky left-0 z-10 border-r border-border bg-surface print:static group-hover/row:bg-surface-muted group-data-[row-variant=section]/row:bg-surface-subtle group-data-[row-variant=section]/row:group-hover/row:bg-surface-subtle group-data-[row-variant=subtotal]/row:bg-surface-subtle group-data-[row-variant=subtotal]/row:group-hover/row:bg-surface-subtle group-data-[row-variant=total]/row:bg-surface-muted group-data-[row-variant=total]/row:group-hover/row:bg-surface-muted",
        className
      )}
      {...props}
    />
  );
}

export function TableCaption({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption className={cn("px-4 py-3 text-left text-xs text-ink-muted", className)} {...props} />
  );
}
