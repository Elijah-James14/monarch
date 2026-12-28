---
version: 1
slug: "src-app-workspace-dashboard-page-tsx"
primary_target: "src/app/(workspace)/dashboard/page.tsx"
related_targets: ["src/components/dashboard"]
---

# Surface Brief: Business Overview (/dashboard)

- **Scope**: Primary executive workspace overview (`src/app/(workspace)/dashboard/page.tsx` and `src/components/dashboard/*`).
- **Mode & Register**: Product register (`Operate` mode) — Business Intelligence SaaS / Executive Dashboard; balanced density.
- **Audience & Job**: MONARCH MENSWEAR owners and portfolio evaluators auditing period momentum, Operating Profit (EBIT), Net Profit After Tax (illustrative), and top inventory/marketing/risk signals on first load.
- **Proof & Deterministic Sources**: Reconciles 1:1 with `getBusinessOverviewReport`, `getProfitAndLossReport`, `getProductInventoryReport`, `getMarketingAnalyticsReport`, and `evaluateDeterministicRiskSignals`.
- **Visual Direction Constraints**: Redesign onto Premium Dark layered charcoal/obsidian planes with restrained Emerald accent for primary selection and positive variance cues (paired with +/- signage), dark-calibrated Recharts trajectories, P&L waterfall table without nested cards, and zero decorative gradients or filler tiles.
- **Open Implementation Decisions**: Exact dark surface contrast ramp, Emerald chart series vs muted baseline stroke contrast, and shared dark token cutover in `globals.css`.
