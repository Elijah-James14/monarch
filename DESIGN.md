---
name: MONARCH Intelligence
description: Product-register Premium Dark design system with Emerald accent and balanced financial BI density for MONARCH MENSWEAR (Operate mode).
colors:
  canvas: "#0b0f13"
  surface-subtle: "#10161d"
  surface: "#141b24"
  surface-muted: "#1b2430"
  surface-elevated: "#1e2733"
  ink: "#f1f5f9"
  ink-secondary: "#cbd5e1"
  ink-muted: "#94a3b8"
  border: "#232d3b"
  border-strong: "#344254"
  border-control: "#475569"
  brand: "#10b981"
  brand-hover: "#34d399"
  brand-ink: "#031d14"
  brand-subtle: "#0d2b22"
  brand-ink-subtle: "#6ee7b7"
  bronze: "#d6ad78"
  positive: "#34d399"
  warning: "#fbbf24"
  negative: "#f87171"
  info: "#93c5fd"
typography:
  sans:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
  page-title:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.brand-ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  card-surface:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px 24px"
---

# Design System: MONARCH Intelligence

## Overview

- **Product Type & Register**: Business Intelligence SaaS / Executive Workbench operating in **Product register (`Operate` mode)** for MONARCH MENSWEAR owners and financial analysts.
- **Visual Direction**: **Premium Dark** — deep low-glare charcoal-obsidian tonal planes (`#0b0f13` canvas, `#10161d` chrome, `#141b24` primary panels, `#1e2733` elevated tooltips/overlays), hairline `1px` borders, and crisp off-white typography (`#f1f5f9`).
- **Primary Accent**: **Emerald (`#10b981`)** — applied selectively for active navigation states, primary CTAs, focus indicators, and key trajectory series, paired with muted champagne-bronze (`#d6ad78`) for dataset-provenance metadata.
- **Information Density**: **Balanced** — multi-column accounting statements, channel/variant ledgers, and comparative KPI cards without visual noise, glassmorphism, or decorative gradients.
- **Unified Six-Module System**: Applied consistently across `/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, and `/analyst`.

## Colors

- **Dark Surface Planes**: Canvas `#0b0f13`, navigation/subtle bands `#10161d`, card/panel surfaces `#141b24`, interactive/hover rows `#1b2430`, floating tooltips/drawers `#1e2733`.
- **Contrast & Semantics**: Primary ink `#f1f5f9`, secondary `#cbd5e1`, muted `#94a3b8` against `#0b0f13`/`#141b24` surfaces; Emerald positive (`#34d399`), Amber warning (`#fbbf24`), Coral negative (`#f87171`), and Steel Blue supporting/attribution info (`#93c5fd`).
- **Chart Palette**: Steel Blue `#60a5fa` for top-line merchandise/paid revenue, Emerald `#10b981` and Soft Emerald `#34d399` for profit trajectories, Champagne Bronze `#d6ad78` for illustrative NPAT, Coral `#f87171` for negative balances/deductions, and Slate `#64748b` for owned/secondary segments.
- **Dual-Cue Sign Convention**: Financial polarity combines color with explicit `+`, `-`, accounting parentheses `(₦...)`, and directional cues.
- **Print Override (`@media print`)**: Automatically transitions `:root` to white paper (`#ffffff`) and dark slate ink (`#111827`) with `print:hidden` chrome so financial reports save cleanly to PDF.

## Typography

- **Workhorse Stack**: `IBM Plex Sans` (`400`, `500`, `600`, `700`) with `IBM Plex Mono` (`400`, `500`, `600`) configured in `src/app/layout.tsx`.
- **Tabular Numerals**: `.font-numeric` applies `font-variant-numeric: tabular-nums lining-nums` across all NGN (`₦`) currency cells, variances, percentages, and counts.
- **Hierarchy & Measure**: Strict `12px` functional text floor (`text-xs`), `14px` body prose (`max-w-[56ch]`–`66ch` measure caps), balanced headings (`text-wrap: balance`), and monospace restricted strictly to SKUs, codes, identifiers, and backend tool names.

## Layout

- **Operate Shell**: Sticky `256px` desktop sidebar (`Performance` and `Statements & Analysis`) alongside a centered workspace container collapsing below `1024px` into a sticky mobile bar and slide-over navigation drawer.
- **Period Controls**: URL-driven `PeriodControlBar` (`Latest Complete Month`, `Last 30 Days`, `QTD`, `YTD`, `Last 12 Months`, `All 24 Months`, `Custom Range`, granularity, and `PoP`/`YoY`/`None` comparisons) synchronized across modules.

## Elevation & Depth

- Tonal surface steps paired with `1px` borders (`#232d3b` hairline rules, `#344254` strong dividers, `#475569` input controls). Subtle dark shadows (`--monarch-shadow-xs`, `--monarch-shadow-sm`) apply strictly to popovers, drawers, and floating tooltips without neon halos or outer glows.

## Shapes

- Sharp institutional radii (`4px` badges/tags, `6px` buttons/selects/inputs, `8px` cards/drawers) with zero nested-card chrome.

## Components

- Reusable primitives under `src/components/ui/`, `src/components/charts/`, and `src/components/finance/` (`<Money>`, `<VarianceBadge>`, `<CompositionDonutChart>`, `<RankedHorizontalBarChart>`, `<PnlWaterfallChart>`, `<SelectControl>`, `<InputControl>`, `<Table stickyColumn numeric>`).

## Do's and Don'ts

### Do:
- **Do** compute all monetary, tax, inventory MWAC, and attribution numbers exclusively in `src/lib/finance/` server services and render through `<Money>` / `<VarianceBadge>`.
- **Do** enforce `44px` minimum mobile touch targets, keyboard focus indicators, `role="status"` loading skeletons, and clean `EmptyState`/`ErrorState` recovery paths.
- **Do** keep `Order-Cohort` vs. `Period-Ledger`, point-in-time inventory vs. period activity, and non-statutory illustrative tax/VAT disclosures visibly distinct.

### Don't:
- **Don't** introduce nested bordered toggle boxes inside cards, text smaller than `12px`, raw internal fetch/SQL errors in UI alerts, or fabricated AI responses.
- **Don't** hardcode financial numbers or break `@media print` paper readability on financial statements.
