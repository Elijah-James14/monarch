export type WorkspaceRouteId =
  | "dashboard"
  | "sales"
  | "inventory"
  | "marketing"
  | "reports"
  | "analyst";

export type WorkspaceNavGroup = "performance" | "statements";

export interface WorkspaceNavItem {
  id: WorkspaceRouteId;
  href: `/${string}`;
  navLabel: string;
  navGroup: WorkspaceNavGroup;
  pageTitle: string;
  pageDescription: string;
  accountingBasis: string;
  readinessNote: string;
  ownerQuestions: readonly string[];
  plannedSections: readonly {
    section: string;
    scopeSummary: string;
    status: string;
  }[];
}

/** Single canonical route specification for navigation, header titles, and module boundaries. */
export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = [
  {
    id: "dashboard",
    href: "/dashboard",
    navLabel: "Overview",
    navGroup: "performance",
    pageTitle: "Business Overview",
    pageDescription:
      "Executive performance metrics, profitability trajectory, gross-to-net waterfall, and prioritized operating risks.",
    accountingBasis:
      "Ex-VAT merchandise revenue separated from Delivery Fee Income above EBIT; historical Moving Weighted Average COGS; transaction-date refunds.",
    readinessNote: "Live deterministic overview",
    ownerQuestions: [
      "How is the business performing overall across revenue, orders, and margins?",
      "How much net profit remains after COGS, fulfillment, marketing, overhead, and tax estimates?",
      "What is putting profitability at risk right now, and what requires attention next?",
    ],
    plannedSections: [
      {
        section: "Executive Performance Strip",
        scopeSummary:
          "Net Merchandise Sales, Merchandise Gross Profit & Margin %, Operating Profit (EBIT), Net Profit After Tax, Orders, Net AOV, and Inventory Valuation with baseline comparisons.",
        status: "Calculation verified",
      },
      {
        section: "Profitability Trend & Margin Bridge",
        scopeSummary:
          "Multi-period revenue and profitability series paired with a Gross-to-Net P&L margin waterfall excluding non-operating distortion.",
        status: "Calculation verified",
      },
      {
        section: "Prioritized Risk & Attention Signals",
        scopeSummary:
          "Active margin compression alerts, stockout priorities, slow-moving stock traps, unprofitable campaigns, and courier subsidy tracking.",
        status: "Calculation verified",
      },
    ],
  },
  {
    id: "sales",
    href: "/sales",
    navLabel: "Sales & Revenue",
    navGroup: "performance",
    pageTitle: "Sales & Revenue Analytics",
    pageDescription:
      "Gross-to-net merchandise revenue, refund-date vs. order-cohort returns, delivery fee recovery, and Nigerian state distribution.",
    accountingBasis:
      "Financial series anchor refunds to refund_date_wat matching the P&L, while cohort return diagnostics map back to original order dates.",
    readinessNote: "Live sales & order explorer",
    ownerQuestions: [
      "How is net merchandise revenue trending across daily, weekly, monthly, and quarterly horizons?",
      "How much revenue is absorbed by discounts and returns under refund-date vs. cohort timing?",
      "Do customer-paid delivery fees recover actual courier and rider fulfillment expenses?",
    ],
    plannedSections: [
      {
        section: "Gross-to-Net Bridge & Timing Split",
        scopeSummary:
          "Reconciles Gross Merchandise Sales, Discounts, and Refund-Date Returns to Net Merchandise Sales alongside Order-Cohort Return Rate.",
        status: "Calculation verified",
      },
      {
        section: "Delivery Recovery vs. Courier Expense",
        scopeSummary:
          "Compares ex-VAT Delivery Fee Income (net of delivery fee refunds) against Lagos and interstate courier costs and free-shipping share.",
        status: "Calculation verified",
      },
      {
        section: "Customer Split, State Rollup & Order Ledger",
        scopeSummary:
          "Separates new vs. repeat buyer net sales, ranks top Nigerian states, and provides paginated read-only order drill-downs.",
        status: "Calculation verified",
      },
    ],
  },
  {
    id: "inventory",
    href: "/inventory",
    navLabel: "Inventory",
    navGroup: "performance",
    pageTitle: "Product & Inventory Intelligence",
    pageDescription:
      "Category profitability, SKU and variant margins, Moving Weighted Average Cost valuation, 30/90-day velocity, and stock alerts.",
    accountingBasis:
      "Inventory purchases capitalize at landed cost net of recoverable VAT and expense strictly as COGS at sale; restocked returns reverse historical cost.",
    readinessNote: "Live inventory & movement ledger",
    ownerQuestions: [
      "Which menswear categories and size/color variants deliver the strongest net sales and gross profit?",
      "Where is working capital tied up in slow-moving or zero-velocity stock?",
      "Which active variants face stockouts or elevated damaged and restocked return rates?",
    ],
    plannedSections: [
      {
        section: "Seven-Category Merchandising Rollup",
        scopeSummary:
          "Margins, return rates, and asset valuation across Shirts, Trousers, Chinos, Jackets, Traditional Outfits, Shoes, and Accessories.",
        status: "Calculation verified",
      },
      {
        section: "Filterable SKU & Variant Grid",
        scopeSummary:
          "Filters by category, collection, season, size, color, and alert state with cohort vs. period return distinction and 30d/90d cover.",
        status: "Calculation verified",
      },
      {
        section: "Immutable Stock Movement Ledger Drawer",
        scopeSummary:
          "Per-variant chronological audit trail across purchase receipts, sale deductions, restocked returns, and warehouse write-offs.",
        status: "Calculation verified",
      },
    ],
  },
  {
    id: "marketing",
    href: "/marketing",
    navLabel: "Marketing",
    navGroup: "performance",
    pageTitle: "Marketing Performance Analytics",
    pageDescription:
      "Single-touch last-click attribution, paid vs. blended ROAS, acquisition cost, channel trends, and net contribution after fees.",
    accountingBasis:
      "Each paid order attributes to at most one channel and campaign (including ₦0-spend Organic and Direct), preventing multi-touch revenue double-counting.",
    readinessNote: "Live attribution & cohort views",
    ownerQuestions: [
      "How efficiently is paid advertising converting into net merchandise sales and gross profit?",
      "Which active paid campaigns fall below breakeven after product COGS and payment fees?",
    ],
    plannedSections: [
      {
        section: "Attribution Disclosure & Efficiency Summary",
        scopeSummary:
          "Single-Touch Last-Click convention notice plus Paid Spend, Blended ROAS, Paid ROAS, CPA, and Net Contribution After Fees.",
        status: "Calculation verified",
      },
      {
        section: "Channel Spend & Contribution Time Series",
        scopeSummary:
          "Multi-period channel breakdown comparing Meta, TikTok, Google Search, Influencers, Email/SMS, and Organic/Direct.",
        status: "Calculation verified",
      },
      {
        section: "Campaign Profitability Drill-Down",
        scopeSummary:
          "Status-filtered campaign table (active, completed, paused) flagged against dynamic contribution breakeven thresholds.",
        status: "Calculation verified",
      },
    ],
  },
  {
    id: "reports",
    href: "/reports",
    navLabel: "Financial Reports",
    navGroup: "statements",
    pageTitle: "Financial Reports & P&L",
    pageDescription:
      "Standardized operating Profit & Loss statement, effective-dated Nigerian tax disclosure, VAT memorandum, and exports.",
    accountingBasis:
      "Pre-2026 CITA/TET tiers (through 2025-12-31) vs. Nigeria Tax Act 2025 assumptions (effective 2026-01-01), explicitly marked as illustrative management estimates.",
    readinessNote: "Live P&L statement & exports",
    ownerQuestions: [
      "What is the exact line-by-line operating profit (EBIT) and illustrative net profit after tax?",
      "How do pre-2026 tax regime tiers compare against Nigeria Tax Act 2025 assumptions?",
      "Are CSV, typed Excel workbooks, and print-ready PDF statements identically reconciled?",
    ],
    plannedSections: [
      {
        section: "Operating P&L Statement Grid",
        scopeSummary:
          "Daily, Weekly, Monthly, and Quarterly columns from Gross Merchandise Sales through Delivery Fee Income, OpEx, EBIT, PBT, Tax, and NPAT.",
        status: "Calculation verified",
      },
      {
        section: "Tax Regime & VAT Reconciliation Disclosures",
        scopeSummary:
          "Effective-dated regime breakdown, signed kobo-reconciled column tax allocation notes, and simplified VAT memorandum.",
        status: "Calculation verified",
      },
      {
        section: "CSV, Excel (.xlsx) & Print Statement Actions",
        scopeSummary:
          "UTF-8 BOM-safe CSV, typed Excel spreadsheets, and print-ready statement formatting matching ledger figures identically.",
        status: "Print styles active",
      },
    ],
  },
  {
    id: "analyst",
    href: "/analyst",
    navLabel: "AI Analyst",
    navGroup: "statements",
    pageTitle: "MONARCH AI Business Analyst",
    pageDescription:
      "Conversational business intelligence grounded strictly in validated, read-only reporting functions with tool provenance.",
    accountingBasis:
      "Gemini retrieves authoritative totals exclusively from verified backend functions with session isolation and sliding-window rate limits.",
      readinessNote: "Analyst workspace standby",
      ownerQuestions: [
      "Why did gross margin or operating margin move relative to the prior period?",
      "Which SKUs, campaigns, or expense categories explain the latest profitability shifts?",
    ],
    plannedSections: [
      {
        section: "Session-Isolated Analyst Workspace",
        scopeSummary:
          "Multi-turn inquiry interface backed by signed HttpOnly anonymous sessions and configurable IP/session rate limiting.",
        status: "Access controls active",
      },
      {
        section: "Tool-Call Provenance Inspector",
        scopeSummary:
          "Expandable view of invoked backend functions, validated parameters, latency, and retrieved figures with zero LLM arithmetic.",
        status: "Ledger specification active",
      },
      {
        section: "Graceful Quota & Availability Fallbacks",
        scopeSummary:
          "Clear cooldown notices and direct report fallbacks whenever rate limits trigger or upstream AI services pause.",
        status: "Ledger specification active",
      },
    ],
  },
] as const;

export function getNavigationItemById(id: WorkspaceRouteId): WorkspaceNavItem {
  const matched = WORKSPACE_NAV_ITEMS.find((item) => item.id === id);
  if (!matched) {
    throw new RangeError(`Unknown workspace route id: ${id}`);
  }
  return matched;
}

export function findNavigationItemByPath(pathname: string): WorkspaceNavItem | null {
  const normalized = pathname === "/" ? "/dashboard" : pathname;
  return (
    WORKSPACE_NAV_ITEMS.find(
      (item) => normalized === item.href || normalized.startsWith(`${item.href}/`)
    ) ?? null
  );
}

export function getNavigationItemByPath(pathname: string): WorkspaceNavItem {
  return findNavigationItemByPath(pathname) ?? WORKSPACE_NAV_ITEMS[0]!;
}
