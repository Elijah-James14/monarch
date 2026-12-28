---
version: 1
slug: "src-app-workspace-analyst-page-tsx"
primary_target: "src/app/(workspace)/analyst/page.tsx"
related_targets: []
---

# Surface Brief: MONARCH AI Business Analyst (/analyst)

- **Scope**: Session-isolated Gemini AI analyst interface, rate-limit/turn disclosures, starter prompts, and inspectable read-only tool-call provenance (`src/app/(workspace)/analyst/page.tsx`).
- **Mode & Register**: Product register (`Operate` mode) — grounded analytical assistant embedded in the BI workbench; balanced density.
- **Audience & Job**: Ask plain-English executive questions about performance, margins, SKU drivers, campaign losses, and risk signals with verifiable links to retrieved numbers and graceful cooldown/error fallbacks.
- **Proof & Deterministic Sources**: Validated server-side Gemini function calling wired strictly to read-only Milestone 2 finance RPCs/services, rate-limited by PostgreSQL sliding windows.
- **Visual Direction Constraints**: Clean Premium Dark analytical conversation pane without generic chat bubbles/hero gradients; monospace citations strictly for tool arguments/codes/timestamps; expandable provenance drawer; concise actionable empty/error states.
- **Open Implementation Decisions**: Contextual "Explain this" handoff URL parameter integration from Overview/Sales/Inventory/Marketing/Reports modules and mobile drawer ergonomics.
