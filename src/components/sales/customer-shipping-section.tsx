import { Money } from "@/components/finance/money";
import { Badge } from "@/components/ui/badge";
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
import { d } from "@/lib/finance/precision";
import type { SalesAnalyticsReport } from "@/lib/finance/sales";
import { toDeductionDisplay } from "@/lib/sales/sales-params";
import { cn } from "@/lib/utils";

export interface CustomerShippingSectionProps {
  report: SalesAnalyticsReport;
  asOfDate: string | null;
}

export function CustomerShippingSection({
  report,
  asOfDate,
}: CustomerShippingSectionProps) {
  const { summary, courierZoneComparison, period } = report;
  const netRecoveryDec = d(summary.netDeliveryRecoveryOrSubsidy);
  const lagosNetDec = d(courierZoneComparison.lagos.netRecoveryOrSubsidy);
  const interstateNetDec = d(courierZoneComparison.interstate.netRecoveryOrSubsidy);

  return (
    <section
      aria-label="Customer composition and shipping economics"
      className="grid grid-cols-1 gap-6 xl:grid-cols-2"
    >
      {/* Section E: New vs Returning Customer Analysis */}
      <Card aria-labelledby="customer-analysis-heading" className="flex flex-col justify-between">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="customer-analysis-heading">
              Customer Acquisition vs. Returning Split
            </CardTitle>
            <Badge variant="outline">Order-Level Flag</Badge>
          </div>
          <CardDescription className="max-w-[54ch]">
            Contrasts first-time customer orders against repeat buyers across order volume,
            period-ledger net sales, and order-cohort net sales.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 p-0">
          {/* Quick Order Share Summary */}
          <div className="grid grid-cols-2 gap-4 border-y border-border/80 bg-surface-subtle/60 px-6 py-3.5">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                New Customer Orders
              </span>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                <span className="font-numeric text-lg font-semibold text-ink">
                  {summary.newCustomerOrders.toLocaleString("en-NG")}
                </span>
                <span className="font-numeric text-xs font-medium text-ink-secondary">
                  ({summary.newOrderSharePct}%)
                </span>
              </div>
            </div>

            <div className="border-l border-border/70 pl-4">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Returning Customer Orders
              </span>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                <span className="font-numeric text-lg font-semibold text-ink">
                  {summary.returningCustomerOrders.toLocaleString("en-NG")}
                </span>
                <span className="font-numeric text-xs font-medium text-ink-secondary">
                  ({summary.returningOrderSharePct}%)
                </span>
              </div>
            </div>
          </div>

          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn className="whitespace-nowrap">
                  Basis &amp; Metric (NGN)
                </TableHead>
                <TableHead numeric>New Customers</TableHead>
                <TableHead numeric>Returning</TableHead>
                <TableHead numeric>Period Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ink">Pre-Refund Invoiced Net</span>
                    <span className="text-xs text-ink-muted">order_date_wat · after discounts</span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.newCustomerNetBeforeRefunds} />
                    <span className="font-numeric text-xs text-ink-muted">
                      {summary.newCustomerPreRefundSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.returningCustomerNetBeforeRefunds} />
                    <span className="font-numeric text-xs text-ink-muted">
                      {summary.returningCustomerPreRefundSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric className="text-ink-secondary">
                  <Money
                    value={d(summary.newCustomerNetBeforeRefunds)
                      .plus(d(summary.returningCustomerNetBeforeRefunds))
                      .toFixed(2)}
                  />
                </TableCell>
              </TableRow>

              <TableRow>
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ink">Period Refunds Deducted</span>
                    <span className="text-xs text-ink-muted">refund_date_wat · P&amp;L basis</span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(summary.newCustomerPeriodRefunds)}
                    accountingParens
                  />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(summary.returningCustomerPeriodRefunds)}
                    accountingParens
                  />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(summary.merchandiseReturnsAndRefunds)}
                    accountingParens
                  />
                </TableCell>
              </TableRow>

              <TableRow variant="subtotal">
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span>Period-Ledger Net Sales</span>
                    <span className="text-xs font-normal text-ink-muted">
                      Reconciles to P&amp;L Net Sales
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.newCustomerPeriodNetSales} emphasizeNegative />
                    <span className="font-numeric text-xs font-normal text-ink-muted">
                      {summary.newCustomerPeriodNetSalesSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.returningCustomerPeriodNetSales} emphasizeNegative />
                    <span className="font-numeric text-xs font-normal text-ink-muted">
                      {summary.returningCustomerPeriodNetSalesSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.netMerchandiseSales} emphasizeNegative />
                </TableCell>
              </TableRow>

              <TableRow>
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ink">Order-Cohort Net Sales</span>
                    <span className="text-xs text-ink-muted">
                      Cohort refunds up to {asOfDate ?? period.endDate}
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.newCustomerCohortNetSales} emphasizeNegative />
                    <span className="font-numeric text-xs text-ink-muted">
                      {summary.newCustomerCohortNetSalesSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <div className="flex flex-col items-end">
                    <Money value={summary.returningCustomerCohortNetSales} emphasizeNegative />
                    <span className="font-numeric text-xs text-ink-muted">
                      {summary.returningCustomerCohortNetSalesSharePct}%
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric className="text-ink-secondary">
                  <Money
                    value={d(summary.newCustomerCohortNetSales)
                      .plus(d(summary.returningCustomerCohortNetSales))
                      .toFixed(2)}
                    emphasizeNegative
                  />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>

        <CardFooter className="text-xs text-ink-muted">
          <p className="max-w-[56ch]">{report.customerSplitBasisNote}</p>
        </CardFooter>
      </Card>

      {/* Section F: Shipping & Delivery Economics */}
      <Card aria-labelledby="shipping-analysis-heading" className="flex flex-col justify-between">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as="h2" id="shipping-analysis-heading">
              Shipping Mix &amp; Delivery Economics
            </CardTitle>
            <Badge variant={netRecoveryDec.lt(0) ? "warning" : "positive"}>
              {netRecoveryDec.lt(0) ? "Net Delivery Subsidy" : "Net Delivery Surplus"}
            </Badge>
          </div>
          <CardDescription className="max-w-[54ch]">
            Separates customer-paid Delivery Fee Income (Operating Revenue) from actual
            Fulfillment &amp; Courier Expense across free and paid shipments.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 p-0">
          {/* Free vs Paid Order Mix & Economics Strip */}
          <div className="grid grid-cols-1 gap-4 border-y border-border/80 bg-surface-subtle/60 px-6 py-3.5 sm:grid-cols-3">
            <div className="space-y-0.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Shipping Order Mix
              </span>
              <div className="font-numeric text-base font-semibold text-ink">
                {summary.freeShippingSharePct}% Free
              </div>
              <p className="font-numeric text-xs text-ink-secondary">
                {summary.freeShippingOrders.toLocaleString("en-NG")} free ·{" "}
                {summary.paidShippingOrders.toLocaleString("en-NG")} paid
              </p>
            </div>

            <div className="space-y-0.5 border-t border-border/70 pt-2.5 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Delivery Fee Income
              </span>
              <div className="font-numeric text-base font-semibold text-ink">
                <Money value={summary.deliveryFeeIncome} />
              </div>
              <p className="text-xs text-ink-muted">
                Ex-VAT · net of delivery fee refunds
              </p>
            </div>

            <div className="space-y-0.5 border-t border-border/70 pt-2.5 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Net Recovery / (Subsidy)
              </span>
              <div
                className={cn(
                  "font-numeric text-base font-semibold",
                  netRecoveryDec.lt(0) ? "text-negative" : "text-positive"
                )}
              >
                <Money value={summary.netDeliveryRecoveryOrSubsidy} accountingParens />
              </div>
              <p className="text-xs text-ink-muted">
                Income minus <Money value={summary.fulfillmentAndCourierExpense} /> courier cost
              </p>
            </div>
          </div>

          <Table bordered={false}>
            <TableHeader>
              <TableRow>
                <TableHead stickyColumn className="whitespace-nowrap">
                  Fulfillment Zone
                </TableHead>
                <TableHead numeric>Delivery Income (Ex-VAT)</TableHead>
                <TableHead numeric>Courier Expense</TableHead>
                <TableHead numeric>Net Recovery / (Subsidy)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ink">Lagos Zone</span>
                    <span className="text-xs text-ink-muted">Direct Lagos rider batches</span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <Money value={courierZoneComparison.lagos.deliveryFeeIncome} />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(courierZoneComparison.lagos.courierExpense)}
                    accountingParens
                  />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={courierZoneComparison.lagos.netRecoveryOrSubsidy}
                    accountingParens
                    emphasizeNegative
                    className={lagosNetDec.gte(0) ? "font-semibold text-positive" : "font-semibold"}
                  />
                </TableCell>
              </TableRow>

              <TableRow>
                <TableCell stickyColumn className="max-w-[185px] sm:max-w-none">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ink">Interstate Zone</span>
                    <span className="text-xs text-ink-muted">
                      Abuja, Rivers, Oyo, Kano, Ogun, Enugu
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>
                  <Money value={courierZoneComparison.interstate.deliveryFeeIncome} />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(courierZoneComparison.interstate.courierExpense)}
                    accountingParens
                  />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={courierZoneComparison.interstate.netRecoveryOrSubsidy}
                    accountingParens
                    emphasizeNegative
                    className={
                      interstateNetDec.gte(0) ? "font-semibold text-positive" : "font-semibold"
                    }
                  />
                </TableCell>
              </TableRow>

              <TableRow variant="total">
                <TableCell stickyColumn className="whitespace-nowrap">
                  Total Fulfillment Economics
                </TableCell>
                <TableCell numeric>
                  <Money value={summary.deliveryFeeIncome} />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={toDeductionDisplay(summary.fulfillmentAndCourierExpense)}
                    accountingParens
                  />
                </TableCell>
                <TableCell numeric>
                  <Money
                    value={summary.netDeliveryRecoveryOrSubsidy}
                    accountingParens
                    emphasizeNegative
                  />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>

        <CardFooter className="text-xs text-ink-muted">
          <p className="max-w-[56ch]">
            {courierZoneComparison.note} Free shipping generates ₦0.00 delivery income while
            incurring full courier dispatch cost in Operating Expenses.
          </p>
        </CardFooter>
      </Card>
    </section>
  );
}
