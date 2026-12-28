"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, RotateCcw, Search } from "lucide-react";
import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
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
import type { ParsedOverviewParams } from "@/lib/dashboard/overview-params";
import type { MarketingChannelOption, SalesOrderSortKey } from "@/lib/db/queries/reporting";
import type { ResolvedReportingPeriod } from "@/lib/finance/period";
import { d, ZERO } from "@/lib/finance/precision";
import type { OrdersDrilldownPage } from "@/lib/finance/sales";
import {
  buildSalesHref,
  DEFAULT_ORDER_PAGE_SIZE,
  hasActiveExplorerFilters,
  ORDER_CUSTOMER_TYPE_OPTIONS,
  ORDER_PAGE_SIZE_OPTIONS,
  ORDER_SHIPPING_TYPE_OPTIONS,
  ORDER_SORT_OPTIONS,
  ORDER_STATUS_OPTIONS,
  toDeductionDisplay,
  type ExplorerFilterParams,
} from "@/lib/sales/sales-params";

export interface OrderExplorerSectionProps {
  ordersPage: OrdersDrilldownPage;
  explorer: ExplorerFilterParams;
  explorerNotices: string[];
  period: ResolvedReportingPeriod;
  parsedParams: ParsedOverviewParams;
  totalPages: number;
  isPageOutOfRange: boolean;
  channelOptions: MarketingChannelOption[];
  stateOptions: string[];
  asOfDate: string | null;
}

const ORDER_STATUS_META: Record<
  string,
  { label: string; variant: "positive" | "info" | "warning" | "negative" | "secondary" }
> = {
  delivered: { label: "Delivered", variant: "positive" },
  fulfilled: { label: "Fulfilled", variant: "info" },
  partially_refunded: { label: "Partial Refund", variant: "warning" },
  refunded: { label: "Refunded", variant: "negative" },
};

const DISPOSITION_LABELS: Record<string, string> = {
  restocked: "Restocked",
  damaged_non_restock: "Damaged / Non-Restock",
  goodwill_partial: "Goodwill Partial",
  mixed: "Mixed Disposition",
};

function formatDispositions(raw: string): string {
  if (!raw) return "";
  return raw
    .split(",")
    .map((part) => {
      const key = part.trim();
      return DISPOSITION_LABELS[key] ?? key;
    })
    .join(", ");
}

export function OrderExplorerSection({
  ordersPage,
  explorer,
  explorerNotices,
  period,
  parsedParams,
  totalPages,
  isPageOutOfRange,
  channelOptions,
  stateOptions,
  asOfDate,
}: OrderExplorerSectionProps) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const navigateExplorer = (
    nextPartial: Partial<ExplorerFilterParams>,
    options?: { resetPage?: boolean }
  ) => {
    const nextExplorer: ExplorerFilterParams = {
      ...explorer,
      ...nextPartial,
      page: options?.resetPage ? 1 : (nextPartial.page ?? explorer.page),
    };
    const href = buildSalesHref({
      preset: parsedParams.preset,
      granularity:
        parsedParams.granularitySource === "explicit"
          ? parsedParams.granularity
          : undefined,
      compareMode: parsedParams.compareMode,
      startDate: parsedParams.preset === "custom" ? period.startDate : undefined,
      endDate: parsedParams.preset === "custom" ? period.endDate : undefined,
      explorer: nextExplorer,
      includePage: true,
    });
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  const handleResetFilters = () => {
    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }
    navigateExplorer(
      {
        status: "all",
        channel: undefined,
        state: undefined,
        customerType: "all",
        shippingType: "all",
        search: undefined,
        sortBy: "order_date_desc",
        pageSize: DEFAULT_ORDER_PAGE_SIZE,
      },
      { resetPage: true }
    );
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = (searchInputRef.current?.value ?? "").trim();
    navigateExplorer(
      { search: trimmed.length > 0 ? trimmed.slice(0, 64) : undefined },
      { resetPage: true }
    );
  };

  const filtersActive = hasActiveExplorerFilters(explorer);
  const startRow = ordersPage.totalCount === 0 ? 0 : ordersPage.offset + 1;
  const endRow = ordersPage.offset + ordersPage.rows.length;
  const canPrev = explorer.page > 1;
  const canNext = explorer.page < totalPages && ordersPage.totalCount > 0;

  return (
    <Card aria-labelledby="order-explorer-heading" id="order-explorer">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="order-explorer-heading">
              Order Explorer
            </CardTitle>
            <Badge variant="outline" className="font-numeric">
              {ordersPage.totalCount.toLocaleString("en-NG")} matching orders
            </Badge>
            <Badge variant="secondary">Server Paginated</Badge>
          </div>
          <CardDescription className="max-w-[56ch]">
            Order-level ledger inside{" "}
            <span className="font-numeric font-medium text-ink">
              {period.startDate} to {period.endDate}
            </span>
            . Shows gross merchandise value, checkout discounts, associated cohort refunds through{" "}
            <span className="font-numeric">{asOfDate ?? period.endDate}</span>, net sales after
            cohort refunds, and delivery fees (ex-VAT).
          </CardDescription>
        </div>

        {isPending ? (
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand"
          >
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Querying orders...
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4 p-0">
        {/* Filter & Sort Controls */}
        <div className="space-y-3 border-y border-border/80 bg-surface-subtle/60 px-6 py-4 print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="explorer-search"
                  className="text-xs font-medium text-ink-secondary"
                >
                  Search Order # / Customer Code
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    key={explorer.search ?? "__empty__"}
                    ref={searchInputRef}
                    id="explorer-search"
                    type="search"
                    defaultValue={explorer.search ?? ""}
                    placeholder="e.g. ORD-2026 or CUST-0001"
                    className="min-h-11 w-full rounded-md border border-border-control bg-surface py-1.5 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:w-64 lg:min-h-9"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" variant="secondary" disabled={isPending}>
                  Apply Search
                </Button>
                {filtersActive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isPending}
                    onClick={handleResetFilters}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </form>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:flex xl:flex-wrap xl:items-end">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="explorer-sort"
                  className="text-xs font-medium text-ink-secondary"
                >
                  Sort By
                </label>
                <select
                  id="explorer-sort"
                  value={explorer.sortBy}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateExplorer(
                      { sortBy: e.target.value as SalesOrderSortKey },
                      { resetPage: true }
                    )
                  }
                  className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
                >
                  {ORDER_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="explorer-page-size"
                  className="text-xs font-medium text-ink-secondary"
                >
                  Rows
                </label>
                <select
                  id="explorer-page-size"
                  value={String(explorer.pageSize)}
                  disabled={isPending}
                  onChange={(e) =>
                    navigateExplorer(
                      {
                        pageSize: Number(
                          e.target.value
                        ) as ExplorerFilterParams["pageSize"],
                      },
                      { resetPage: true }
                    )
                  }
                  className="font-numeric min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
                >
                  {ORDER_PAGE_SIZE_OPTIONS.map((sz) => (
                    <option key={sz} value={String(sz)}>
                      {sz} / page
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="explorer-status"
                className="text-xs font-medium text-ink-secondary"
              >
                Order Status
              </label>
              <select
                id="explorer-status"
                value={explorer.status}
                disabled={isPending}
                onChange={(e) =>
                  navigateExplorer(
                    { status: e.target.value as ExplorerFilterParams["status"] },
                    { resetPage: true }
                  )
                }
                className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
              >
                {ORDER_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="explorer-customer-type"
                className="text-xs font-medium text-ink-secondary"
              >
                Customer Type
              </label>
              <select
                id="explorer-customer-type"
                value={explorer.customerType}
                disabled={isPending}
                onChange={(e) =>
                  navigateExplorer(
                    {
                      customerType: e.target
                        .value as ExplorerFilterParams["customerType"],
                    },
                    { resetPage: true }
                  )
                }
                className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
              >
                {ORDER_CUSTOMER_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="explorer-shipping"
                className="text-xs font-medium text-ink-secondary"
              >
                Shipping Tier
              </label>
              <select
                id="explorer-shipping"
                value={explorer.shippingType}
                disabled={isPending}
                onChange={(e) =>
                  navigateExplorer(
                    {
                      shippingType: e.target
                        .value as ExplorerFilterParams["shippingType"],
                    },
                    { resetPage: true }
                  )
                }
                className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
              >
                {ORDER_SHIPPING_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="explorer-state"
                className="text-xs font-medium text-ink-secondary"
              >
                Shipping State
              </label>
              <select
                id="explorer-state"
                value={explorer.state ?? "all"}
                disabled={isPending}
                onChange={(e) =>
                  navigateExplorer(
                    { state: e.target.value === "all" ? undefined : e.target.value },
                    { resetPage: true }
                  )
                }
                className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
              >
                <option value="all">All states</option>
                {stateOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="explorer-channel"
                className="text-xs font-medium text-ink-secondary"
              >
                Attribution Channel
              </label>
              <select
                id="explorer-channel"
                value={explorer.channel ?? "all"}
                disabled={isPending}
                onChange={(e) =>
                  navigateExplorer(
                    {
                      channel: e.target.value === "all" ? undefined : e.target.value,
                    },
                    { resetPage: true }
                  )
                }
                className="min-h-11 rounded-md border border-border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:min-h-9"
              >
                <option value="all">All channels</option>
                {channelOptions.map((ch) => (
                  <option key={ch.slug} value={ch.slug}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {explorerNotices.length > 0 ? (
            <div
              role="status"
              className="rounded-md border border-info-border bg-info-bg/70 px-3 py-2 text-xs text-info"
            >
              {explorerNotices.join(" ")}
            </div>
          ) : null}
        </div>

        {/* Out-of-Range Page Recovery or Filtered Empty State */}
        {isPageOutOfRange ? (
          <div className="mx-6 my-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning-border bg-warning-bg/70 p-4 text-xs text-warning">
            <span>
              Requested page {explorer.page} exceeds available pages ({totalPages}) for the{" "}
              {ordersPage.totalCount.toLocaleString("en-NG")} matching orders.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => navigateExplorer({ page: 1 })}
            >
              Go to Page 1
            </Button>
          </div>
        ) : ordersPage.rows.length === 0 ? (
          <div className="mx-6 my-4 flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border bg-surface-subtle/50 px-4 py-10 text-center">
            <p className="text-sm font-medium text-ink">
              No orders match the active filter combination in this period.
            </p>
            <p className="max-w-md text-xs text-ink-muted">
              Try widening your search query or clearing status, customer, state, or channel
              filters.
            </p>
            {filtersActive ? (
              <Button type="button" size="sm" variant="outline" onClick={handleResetFilters}>
                Clear All Filters
              </Button>
            ) : null}
          </div>
        ) : (
          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn className="whitespace-nowrap">
                  Order
                </TableHead>
                <TableHead className="whitespace-nowrap">Date (WAT)</TableHead>
                <TableHead className="whitespace-nowrap">Customer</TableHead>
                <TableHead className="whitespace-nowrap">Status</TableHead>
                <TableHead numeric className="whitespace-nowrap">
                  Gross Merch.
                </TableHead>
                <TableHead numeric className="whitespace-nowrap">
                  Discounts
                </TableHead>
                <TableHead numeric className="whitespace-nowrap">
                  Refunds (Cohort)
                </TableHead>
                <TableHead numeric className="whitespace-nowrap">
                  Net Sales
                </TableHead>
                <TableHead numeric className="whitespace-nowrap">
                  Shipping / Delivery Fee
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordersPage.rows.map((row) => {
                const statusMeta = ORDER_STATUS_META[row.status] ?? {
                  label: row.status,
                  variant: "secondary" as const,
                };
                const hasRefund = d(row.refund_total_ex_vat).gt(ZERO);
                const isFreeShipping = d(row.delivery_fee_ex_vat).isZero();
                const hasDeliveryRefund = d(row.delivery_fee_refund_ex_vat).gt(ZERO);

                return (
                  <TableRow key={row.order_id}>
                    <TableCell
                      stickyColumn
                      className="max-w-[180px] sm:max-w-none"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="font-numeric font-semibold text-ink">
                          {row.order_number}
                        </span>
                        <span className="text-xs text-ink-muted">
                          {row.item_units} {row.item_units === 1 ? "unit" : "units"} ·{" "}
                          {row.channel_name}
                        </span>
                        {row.category_summary ? (
                          <span className="truncate text-xs text-ink-muted" title={row.category_summary}>
                            {row.category_summary}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="font-numeric whitespace-nowrap text-ink-secondary">
                      {row.order_date_wat}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-numeric font-medium text-ink">
                            {row.customer_code}
                          </span>
                          <Badge variant={row.is_first_customer_order ? "bronze" : "secondary"}>
                            {row.is_first_customer_order ? "New" : "Returning"}
                          </Badge>
                        </div>
                        <span className="text-xs text-ink-muted">{row.shipping_state}</span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                    </TableCell>
                    <TableCell numeric>
                      <Money value={row.gross_merchandise_ex_vat} />
                    </TableCell>
                    <TableCell numeric>
                      {d(row.discount_ex_vat).gt(ZERO) ? (
                        <Money
                          value={toDeductionDisplay(row.discount_ex_vat)}
                          accountingParens
                        />
                      ) : (
                        <span className="font-numeric text-ink-muted">₦0.00</span>
                      )}
                    </TableCell>
                    <TableCell numeric>
                      {hasRefund ? (
                        <div className="flex flex-col items-end gap-0.5">
                          <Money
                            value={toDeductionDisplay(row.refund_total_ex_vat)}
                            accountingParens
                            className="font-medium text-negative"
                          />
                          {row.refund_dispositions ? (
                            <span className="text-xs text-ink-muted">
                              {formatDispositions(row.refund_dispositions)}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="font-numeric text-ink-muted">₦0.00</span>
                      )}
                    </TableCell>
                    <TableCell numeric>
                      <div className="flex flex-col items-end gap-0.5">
                        <Money
                          value={row.net_after_refunds_ex_vat}
                          emphasizeNegative
                          className="font-semibold"
                        />
                        {hasRefund ? (
                          <span className="font-numeric text-xs text-ink-muted">
                            Invoiced: <Money value={row.net_merchandise_ex_vat} />
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">
                      <div className="flex flex-col items-end gap-0.5">
                        {isFreeShipping ? (
                          <>
                            <Badge variant="outline">Free Shipping</Badge>
                            <span className="font-numeric text-xs text-ink-muted">₦0.00</span>
                          </>
                        ) : (
                          <>
                            <Money value={row.delivery_fee_ex_vat} className="font-medium" />
                            <span className="text-xs text-ink-muted">
                              {row.shipping_state === "Lagos" ? "Lagos Paid" : "Interstate Paid"}
                            </span>
                            {hasDeliveryRefund ? (
                              <span className="font-numeric text-xs text-negative">
                                Refunded:{" "}
                                <Money
                                  value={toDeductionDisplay(row.delivery_fee_refund_ex_vat)}
                                  accountingParens
                                />
                              </span>
                            ) : null}
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* Server Pagination Footer */}
      <CardFooter className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-secondary">
        <div className="font-numeric">
          {ordersPage.totalCount > 0 ? (
            <>
              Showing <strong>{startRow.toLocaleString("en-NG")}</strong>–
              <strong>{endRow.toLocaleString("en-NG")}</strong> of{" "}
              <strong>{ordersPage.totalCount.toLocaleString("en-NG")}</strong> orders · Page{" "}
              <strong>{explorer.page}</strong> of <strong>{totalPages}</strong>
            </>
          ) : (
            "0 orders matched in selected window"
          )}
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canPrev || isPending}
            onClick={() => navigateExplorer({ page: Math.max(1, explorer.page - 1) })}
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canNext || isPending}
            onClick={() => navigateExplorer({ page: explorer.page + 1 })}
          >
            Next
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
