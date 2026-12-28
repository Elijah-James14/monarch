import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorState } from "../../../src/components/feedback/error-state";
import { EmptyState } from "../../../src/components/feedback/state-blocks";
import {
  Money,
  VarianceBadge,
  formatAccountingNGN,
  formatCompactNGN,
} from "../../../src/components/finance/money";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../src/components/ui/table";
import {
  WORKSPACE_NAV_ITEMS,
  findNavigationItemByPath,
  getNavigationItemById,
  getNavigationItemByPath,
} from "../../../src/lib/navigation";
import { cn } from "../../../src/lib/utils";

describe("MONARCH Milestone 3 Refined Foundation", () => {
  it("defines six canonical routes grouped cleanly across Performance and Statements", () => {
    expect(WORKSPACE_NAV_ITEMS.map((item) => item.href)).toEqual([
      "/dashboard",
      "/sales",
      "/inventory",
      "/marketing",
      "/reports",
      "/analyst",
    ]);

    const ids = new Set(WORKSPACE_NAV_ITEMS.map((item) => item.id));
    expect(ids.size).toBe(6);

    const performanceCount = WORKSPACE_NAV_ITEMS.filter(
      (i) => i.navGroup === "performance"
    ).length;
    const statementsCount = WORKSPACE_NAV_ITEMS.filter(
      (i) => i.navGroup === "statements"
    ).length;
    expect(performanceCount).toBe(4);
    expect(statementsCount).toBe(2);

    for (const item of WORKSPACE_NAV_ITEMS) {
      expect(item.pageTitle.length).toBeGreaterThan(3);
      expect(item.plannedSections.length).toBeGreaterThanOrEqual(3);
      expect(item.ownerQuestions.length).toBeGreaterThanOrEqual(2);
      expect(item.accountingBasis.length).toBeGreaterThan(10);
    }
  });

  it("resolves root, known, and unknown paths deterministically", () => {
    expect(getNavigationItemByPath("/").id).toBe("dashboard");
    expect(getNavigationItemByPath("/dashboard").id).toBe("dashboard");
    expect(getNavigationItemByPath("/sales").id).toBe("sales");
    expect(getNavigationItemByPath("/inventory").id).toBe("inventory");
    expect(getNavigationItemByPath("/marketing").id).toBe("marketing");
    expect(getNavigationItemByPath("/reports").id).toBe("reports");
    expect(getNavigationItemByPath("/analyst").id).toBe("analyst");
    expect(getNavigationItemByPath("/unknown-path").id).toBe("dashboard");
    expect(findNavigationItemByPath("/unknown-path")).toBeNull();

    expect(getNavigationItemById("reports").pageTitle).toBe("Financial Reports & P&L");
    expect(() => getNavigationItemById("invalid" as never)).toThrow(RangeError);
  });

  it("formats Nigerian Naira deterministically with tabular numeric semantics", () => {
    expect(formatCompactNGN("14820500.00")).toBe("₦14.82M");
    expect(formatCompactNGN("-2450000000.00")).toBe("-₦2.45B");
    expect(formatCompactNGN("85420.50")).toBe("₦85.4K");
    expect(formatCompactNGN("950.25")).toBe("₦950.25");
    expect(formatAccountingNGN("-1415744.17")).toBe("(₦1,415,744.17)");
    expect(formatAccountingNGN("500")).toBe("₦500.00");

    const compactHtml = renderToStaticMarkup(
      React.createElement(Money, { value: "14820500", compact: true })
    );
    expect(compactHtml).toContain("font-numeric");
    expect(compactHtml).toContain("₦14.82M");
    expect(compactHtml).toContain('title="₦14,820,500.00"');

    const negativeHtml = renderToStaticMarkup(
      React.createElement(Money, {
        value: "-1415744.17",
        accountingParens: true,
      })
    );
    expect(negativeHtml).toContain("(₦1,415,744.17)");
    expect(negativeHtml).toContain("text-negative");
  });

  it("renders explicit directional signs on VarianceBadge and ledger Table primitives", () => {
    const favorableDropHtml = renderToStaticMarkup(
      React.createElement(VarianceBadge, {
        valuePct: "-12.4",
        direction: "negative-good",
      })
    );
    expect(favorableDropHtml).toContain("-12.4%");
    expect(favorableDropHtml).toContain("text-positive");

    const unfavorableDropHtml = renderToStaticMarkup(
      React.createElement(VarianceBadge, {
        valuePct: "-12.4",
        direction: "positive-good",
      })
    );
    expect(unfavorableDropHtml).toContain("-12.4%");
    expect(unfavorableDropHtml).toContain("text-negative");

    const tableHtml = renderToStaticMarkup(
      React.createElement(
        Table,
        { bordered: false },
        React.createElement(
          TableHeader,
          { stickyHeader: true },
          React.createElement(
            TableRow,
            { variant: "section" },
            React.createElement(TableHead, null, "Line Item"),
            React.createElement(TableHead, { numeric: true }, "Amount (NGN)")
          )
        ),
        React.createElement(
          TableBody,
          null,
          React.createElement(
            TableRow,
            { variant: "total" },
            React.createElement(TableCell, { stickyColumn: true }, "Total"),
            React.createElement(
              TableCell,
              { numeric: true },
              React.createElement(Money, { value: "494853.54" })
            )
          )
        )
      )
    );
    expect(tableHtml).toContain("ledger-total-rule");
    expect(tableHtml).toContain("text-right font-numeric");
    expect(tableHtml).toContain("group/row");
    expect(tableHtml).toContain("data-row-variant=\"total\"");
    expect(tableHtml).toContain("₦494,853.54");
  });

  it("handles signed-zero rounding and scale promotion boundaries cleanly", () => {
    expect(formatAccountingNGN("-0.001")).toBe("₦0.00");
    expect(formatCompactNGN("999999.99")).toBe("₦1.00M");
    expect(formatCompactNGN("999999999.99")).toBe("₦1.00B");

    const tinyNegMoneyHtml = renderToStaticMarkup(
      React.createElement(Money, { value: "-0.001" })
    );
    expect(tinyNegMoneyHtml).toContain("₦0.00");
    expect(tinyNegMoneyHtml).not.toContain("-₦0.00");
    expect(tinyNegMoneyHtml).not.toContain("text-negative");

    const compactMoneyHtml = renderToStaticMarkup(
      React.createElement(Money, { value: "2540000", compact: true })
    );
    expect(compactMoneyHtml).toContain('aria-label="₦2.54M (₦2,540,000.00)"');

    const tinyVarianceHtml = renderToStaticMarkup(
      React.createElement(VarianceBadge, { valuePct: "-0.01" })
    );
    expect(tinyVarianceHtml).toContain("0.0%");
    expect(tinyVarianceHtml).not.toContain("-0.0%");
  });

  it("renders accessible ErrorState alert and clean EmptyState semantics", () => {
    const errorHtml = renderToStaticMarkup(
      React.createElement(ErrorState, { errorDigest: "ERR-42" })
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("<h2");
    expect(errorHtml).toContain("Reference: ERR-42");

    const emptyHtml = renderToStaticMarkup(
      React.createElement(EmptyState, {
        as: "h3",
        title: "Empty ledger",
        description: "No entries available.",
      })
    );
    expect(emptyHtml).toContain("<h3");
    expect(emptyHtml).toContain("Empty ledger");
  });

  it("merges Tailwind classes cleanly via cn helper", () => {
    expect(cn("px-2 py-1 text-xs", false && "hidden", "px-4")).toBe("py-1 text-xs px-4");
  });
});
