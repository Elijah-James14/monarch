---
version: 1
slug: "src-app-workspace-sales-page-tsx"
primary_target: "src/app/(workspace)/sales/page.tsx"
related_targets: ["src/components/sales"]
---

# Surface Brief: Sales & Revenue Analytics (/sales)

- **Scope**: Gross-to-net merchandise sales, trends, regional demand, customer/shipping split, and paginated Order Explorer (`src/app/(workspace)/sales/page.tsx` and `src/components/sales/*`).
- **Mode & Register**: Product register (`Operate` mode) — high-clarity revenue and transaction analytics; balanced density.
- **Audience & Job**: Track Gross vs. Net Merchandise Sales, separate `refund_date_wat` P&L refunds from `order_date_wat` cohort refunds, verify delivery recovery vs. courier cost, and inspect filtered/sorted individual orders server-side.
- **Proof & Deterministic Sources**: `getSalesAnalyticsReport`, `getOrdersDrilldownPage`, and `get_sales_orders_page`/`get_sales_orders_count`.
- **Visual Direction Constraints**: Apply Premium Dark hierarchy cleanly across KPI strip, dual-series Gross/Net & Order/AOV Recharts canvas, sticky-column horizontal scroll tables on mobile (`>= 44px` filter/pagination targets), Emerald active pills, and clear parentheses `(₦...)` deductions.
- **Open Implementation Decisions**: Native `<select>` styling contrast (`color-scheme: dark`) and dark sticky column backdrop tokens in `table.tsx`.
