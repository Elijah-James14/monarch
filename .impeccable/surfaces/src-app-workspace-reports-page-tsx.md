---
version: 1
slug: "src-app-workspace-reports-page-tsx"
primary_target: "src/app/(workspace)/reports/page.tsx"
related_targets: []
---

# Surface Brief: Financial Reports & P&L (/reports)

- **Scope**: Standardized multi-period Operating P&L statement, effective-dated Nigerian tax disclosures, simplified VAT reconciliation memo, CSV/Excel exports, and print-ready PDF view (`src/app/(workspace)/reports/page.tsx`).
- **Mode & Register**: Product register (`Operate` mode) — formal accounting statement workbench; balanced financial density.
- **Audience & Job**: Audit Daily/Weekly/Monthly/Quarterly P&L columns from Gross Merchandise Sales through Delivery Fee Income, OpEx, EBIT, PBT, Illustrative Tax Provisions (`Pre-2026 CITA/TET` vs. `NTA 2025`), and NPAT, then export matching CSV/XLSX/Print statements.
- **Proof & Deterministic Sources**: `getProfitAndLossReport`, `evaluateVatAndTaxForPeriod`, and server-generated CSV/XLSX builders using `decimal.js`.
- **Visual Direction Constraints**: Crisp dark-mode financial statement grid on screen (double-ruled total borders, indented OpEx lines, explicit illustrative tax labels and signed column allocation notes) with automatic `@media print` inversion to black ink on white paper for PDF saving.
- **Open Implementation Decisions**: Verification of sticky line-item readability in dark mode and print stylesheet border/background contrast across Chrome Save-as-PDF.
