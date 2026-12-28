---
version: 1
slug: "src-app-workspace-marketing-page-tsx"
primary_target: "src/app/(workspace)/marketing/page.tsx"
related_targets: []
---

# Surface Brief: Marketing Performance Analytics (/marketing)

- **Scope**: Single-touch last-click attribution summary, channel spend/ROAS time series, and campaign contribution profitability table (`src/app/(workspace)/marketing/page.tsx`).
- **Mode & Register**: Product register (`Operate` mode) — marketing capital allocation and campaign unit economics; balanced density.
- **Audience & Job**: Compare Paid ROAS vs. Blended ROAS, evaluate campaign contribution after COGS, Ad Spend, and Payment Fees against breakeven thresholds, and separate active losses from historical ended campaigns and cross-month cohort refunds.
- **Proof & Deterministic Sources**: `getMarketingAnalyticsReport` (`Period-Ledger` and `Order-Cohort` metrics anchored to `as_of_date = 2026-11-30`).
- **Visual Direction Constraints**: Clear non-causal attribution disclosure banner, restrained Emerald highlights for above-breakeven ROAS alongside neutral muted Organic/Direct baseline contrast on dark charts, and flat structured campaign status filters (`active`, `completed`, `paused`).
- **Open Implementation Decisions**: Multi-channel stacked dark bar/line color discrimination preserving WCAG 3:1 non-text contrast without neon saturation.
