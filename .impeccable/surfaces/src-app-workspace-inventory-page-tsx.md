---
version: 1
slug: "src-app-workspace-inventory-page-tsx"
primary_target: "src/app/(workspace)/inventory/page.tsx"
related_targets: []
---

# Surface Brief: Product & Inventory Intelligence (/inventory)

- **Scope**: 7-category merchandising rollup, filterable 120-variant inventory grid, 30/90-day velocity, stock alerts, and variant stock movement drawer (`src/app/(workspace)/inventory/page.tsx`).
- **Mode & Register**: Product register (`Operate` mode) — working-capital and merchandising control table; balanced density.
- **Audience & Job**: Identify high-margin vs. high-return categories, spot out-of-stock/low-stock/slow-moving SKUs tie-ups, distinguish period vs. cohort return rates, and audit immutable Moving Weighted Average Cost movements.
- **Proof & Deterministic Sources**: `getProductInventoryReport`, `getVariantMovementLedger`, and `get_inventory_valuation_as_of`.
- **Visual Direction Constraints**: Continuous dark ledger tables without per-SKU card clutter; semantic Amber/Crimson/Emerald stock badges with icon+text dual cues; accessible slide-over movement sheet; zero fabricated stock projections.
- **Open Implementation Decisions**: Dark slide-over drawer border/backdrop contrast and compact table column priorities below `1024px`.
