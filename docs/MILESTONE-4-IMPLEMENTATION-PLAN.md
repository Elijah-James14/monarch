# MONARCH Intelligence — Milestone 4 Implementation Plan

> **Status**: Architecture & Planning Sign-Off Document (Stage 1 Complete).
> **Development Rule 10 Compliance**: Build incrementally, verify each stage with unit/integration/security tests before proceeding to the next stage.

---

## 1. Current Readiness Inventory vs. Milestone 4 Target

### Already Implemented & Verified
- **Database Schema (`supabase/migrations/0006` & `0007`)**:
  - `ai_sessions`, `ai_messages`, `ai_tool_calls`, `rate_limit_windows` deployed with RLS enabled and public access revoked (`service_role` only).
  - `check_and_increment_rate_limit(p_scope_type, p_identifier_hash, p_window_start, p_max_requests)` hardened with `SECURITY DEFINER` + `SET search_path = ''` + `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated`.
- **Deterministic BI Core (`src/lib/finance/*`)**:
  - Complete `decimal.js` (`ROUND_HALF_UP`) calculation engines: `period.ts`, `precision.ts`, `vat-and-tax.ts`, `pnl.ts`, `overview.ts`, `sales.ts`, `inventory.ts`, `marketing.ts`, `risk-signals.ts`.
  - Complete read-only PostgreSQL RPCs (`supabase/migrations/0008..0014`) with `SET search_path = ''` and exact numeric string (`::text`) transport.
- **Analyst Frontend & Request Schema (`src/components/analyst/*`, `src/lib/analyst/*`)**:
  - Conversation-first `/analyst` workspace (`AnalystWorkspace`, `AnalystResponseCard`, `AnalystContextControls`).
  - Shared `AnalystChatRequestSchema`, `AnalystChatApiResponse`, `ANALYST_SAFEGUARDS`, and `getAnalystWorkspaceData()` standby detection.
  - Deep link from Financial Reports (`src/components/reports/reports-toolbar.tsx` -> `/analyst?prompt=...`).

### Not Yet Implemented (Scope of Milestone 4 Stages 2–5)
1. **Dependencies & Server Env Validation**: `@google/genai` package and Zod getters for `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `SESSION_SIGNING_SECRET`, `IP_HASH_SALT`, and `AI_RATE_LIMIT_*` / `AI_MAX_*` overrides in `src/lib/config/env.ts` & `.env.local`.
2. **AI BI Adapters (`src/lib/ai/adapters/`)**: `buildProductRollups` promotion into `src/lib/finance/inventory.ts`, `compare_reporting_periods` two-window deterministic comparator, `risk-signals` UI route normalizer (`/inventory`, `/reports`), and token-bounded AI payload serializers.
3. **Tool Registry, Validator & Dispatcher (`src/lib/ai/tools.ts`, `tool-schemas.ts`, `tool-validator.ts`, `dispatcher.ts`)**: Gemini `FunctionDeclaration` catalog + Zod validation + date clamping + per-turn deduplication + timeout/round caps.
4. **Anonymous Session & Rate Limiting (`src/lib/ai/session.ts`, `rate-limit.ts`)**: Signed `HttpOnly` cookie using Node `node:crypto`, salted SHA-256 IP hashing from platform-trusted headers, session turn tracking, and multi-window quota enforcement.
5. **Gemini Orchestrator, Persistence & API Routes (`src/lib/ai/orchestrator.ts`, `src/app/api/ai/*`)**: `/api/ai/chat`, `/api/ai/history`, `/api/ai/explain`, `ai_messages`/`ai_tool_calls` logging, post-generation fidelity guard, and graceful fallback behavior.
6. **Incremental Frontend & Contextual Wiring**: Dynamic activation of live AI mode in `getAnalystWorkspaceData()`, server-persisted history hydration, adaptive reasoning sections in `AnalystResponseCard`, and non-intrusive `"Explain"` triggers across modules.

---

## 2. Incremental Implementation Stages

### Stage 1 — Architecture, Tool Registry & Reasoning Contract *(Current Stage — Complete)*
- Deliverables:
  - `docs/MILESTONE-4-INTELLIGENCE-ARCHITECTURE.md`
  - `docs/MILESTONE-4-TOOL-REGISTRY.md`
  - `docs/MILESTONE-4-REASONING-CONTRACT.md`
  - `docs/MILESTONE-4-IMPLEMENTATION-PLAN.md`
- Gate: User review and explicit approval of open architectural decisions (Section 4 below).

---

### Stage 2 — Deterministic AI Adapters, Tool Layer, Session Security & Rate Limiter
**Goal**: Build and unit-test every server security boundary and deterministic tool contract **before** calling Gemini externally.

**Planned Work**:
1. **Dependencies & Config**:
   - Install `@google/genai` (only new runtime dependency).
   - Add server-only AI configuration parser (`src/lib/config/ai-models.ts` and helpers in `src/lib/config/env.ts`) reading `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `SESSION_SIGNING_SECRET`, `IP_HASH_SALT`, and configurable `AI_*` safeguard limits cleanly without failing `next build` when unset.
2. **Deterministic Finance & BI Adapters**:
   - Promote `buildProductRollups` from `src/lib/inventory/get-inventory-data.ts` into `src/lib/finance/inventory.ts` (reused identically by `/inventory` UI and `get_product_profitability`).
   - Implement canonical risk-signal route normalizer (`RISK_ROUTE_MAP` shared with `src/lib/dashboard/get-dashboard-overview-data.ts`).
   - Build `compare_reporting_periods` deterministic comparator and token-bounded AI serializers in `src/lib/ai/adapters/` (capping P&L columns `<= 24`, inventory/product/campaign lists `<= 20`, states `<= 37` with default `10`).
3. **Tool Registry, Zod Validation & Dispatcher**:
   - Implement `src/lib/ai/tool-schemas.ts`, `src/lib/ai/tools.ts`, `src/lib/ai/tool-validator.ts`, and `src/lib/ai/dispatcher.ts` for all 10 approved tools with date clamping, per-tool `8,000ms` timeouts, and per-turn deduplication memoization.
4. **Anonymous Signed Session & Rate Limiter**:
   - Implement `src/lib/ai/session.ts` (`node:crypto` HMAC-SHA256 cookie `monarch_ai_session`, constant-time verification, `createServiceRoleAdminClient()` session lookup/creation).
   - Implement `src/lib/ai/rate-limit.ts` (platform IP extraction + `IP_HASH_SALT`, UTC/WAT bucket window truncation, checks across `session_hourly`, `session_daily`, `ip_hourly`, `ip_daily`, plus turn cap check against `ai_sessions.turn_count`).

**Stage 2 Verification Gate**:
- Unit tests (`tests/unit/ai/`):
  - Schema validation & rejection (malformed dates, negative limits, `limit > 20`, injection strings).
  - Date clamping to `[2024-12-01, 2026-11-30]`.
  - Parity tests asserting every AI tool output matches underlying `src/lib/finance/*` calculations to the exact kobo.
  - HMAC cookie tampering detection & constant-time signature checks.
  - Dispatcher caps (max rounds, max tool calls, timeout error handling, deduplication hit).
- Run `npm run typecheck`, `npm run lint`, and `npm run test:unit`.

---

### Stage 3 — Gemini Orchestrator, Persistence, API Routes & Mocked + Live Integration Tests
**Goal**: Implement Gemini tool-calling orchestration, PostgreSQL provenance persistence, and `/api/ai/*` endpoints while keeping the frontend functional in both live AI and standby modes.

**Planned Work**:
1. **Gemini Client & System Contract (`src/lib/ai/client.ts`, `prompts.ts`, `orchestrator.ts`, `response-guard.ts`)**:
   - Initialize `@google/genai` strictly server-side using `GEMINI_API_KEY` + `GEMINI_MODEL`.
   - Implement bounded multi-step loop (`MAX_INVESTIGATION_ROUNDS = 4`, `MAX_TOOL_CALLS_PER_TURN = 8`), single retry on `GEMINI_FALLBACK_MODEL` for transient `429`/`503`/timeout failures, structured `GeminiNarrativeOutputSchema` parsing, deterministic `verifiedEvidence` attachment from executed tools, and `response-guard.ts` disclosure/route enforcement.
2. **PostgreSQL Persistence (`src/lib/ai/provenance.ts`)**:
   - Hydrate prior conversation turns strictly from `ai_messages` filtered by verified `session_id` (and `threadId` stored in `context_payload_json`).
   - Persist user prompt row (`ai_messages`), assistant reply (`status: "completed" | "rate_limited" | "error"`), and ordered `ai_tool_calls` (`sequence_no >= 1`), atomically updating `ai_sessions.turn_count` and `last_active_at`.
3. **API Route Handlers (`src/app/api/ai/`)**:
   - `POST /api/ai/chat`: Main conversational analyst endpoint matching `AnalystChatRequestSchema` & `AnalystChatApiResponse` (sets signed cookie if new session, enforces quotas, runs orchestrator, persists provenance).
   - `GET /api/ai/history`: Returns session-scoped conversation history & persisted provenance for the verified cookie (`401`/empty if no cookie; strictly isolated so Session A cannot access Session B).
   - `POST /api/ai/explain`: Focused single-metric explanation endpoint (`contextType = "explain_metric"`) supporting session-level memoization for identical metric + period requests.
4. **Dynamic Readiness Detection (`src/lib/analyst/get-analyst-data.ts`)**:
   - Set `runtime.geminiRuntimeImplemented` dynamically (`true` only when `GEMINI_API_KEY`, `GEMINI_MODEL`, and `SESSION_SIGNING_SECRET` are configured AND `/api/ai/chat` runtime is active; gracefully falls back to Guided Brief Mode when keys are absent).

**Stage 3 Verification Gate**:
- Integration tests (`tests/integration/ai-analyst.test.ts`):
  - Mocked `@google/genai` multi-round investigation verifying tool validation, provenance rows written to `ai_messages` and `ai_tool_calls`, and exact match between tool evidence and Milestone 2 P&L/Inventory/Marketing services.
  - RLS & session-isolation tests proving `anon` cannot `SELECT` from `ai_sessions`, `ai_messages`, `ai_tool_calls`, or `rate_limit_windows`, and Session A `/api/ai/history` never leaks Session B.
  - Rate-limit `429` enforcement test against live PostgreSQL `check_and_increment_rate_limit` (using synthetic test identifiers cleaned up afterward).
  - Real `GEMINI_API_KEY` smoke test against Google AI Studio once credentials are added by user to `.env.local`.

---

### Stage 4 — Incremental Frontend Wiring & Contextual `"Explain"` Entry Points
**Goal**: Connect the existing Milestone 3 Analyst UI cleanly to live `/api/ai/chat` & `/api/ai/history` responses without redesigning the established interface.

**Planned Work**:
1. **Minimal Analyst UI Extensions (`src/lib/analyst/analyst-contract.ts`, `src/components/analyst/*`)**:
   - Extend `AnalystChatRequestSchema.period` to include optional `granularity` (defaulting safely) and `threadId`.
   - Hydrate persisted turns from `GET /api/ai/history` when active session turns exist on reload.
   - Render optional structured sections (`executiveSummary`, `periodComparisonSummary`, `uncertaintiesAndLimitations`) inside `AnalystResponseCard` cleanly for `diagnostic` / `executive_brief` turns while keeping `concise` turns compact.
   - Wire `Snapshot & Sources` drawer readiness checklist cleanly (`cap-orchestrator`, `cap-api-routes`, `cap-env` reflecting actual server state).
2. **Contextual `"Explain this"` Entry Points**:
   - Add subtle, accessible contextual triggers on `/dashboard` executive KPIs and Risk Signals (either slide-over drawer calling `POST /api/ai/explain` or deep link to `/analyst?prompt=...` respecting user approval).

**Stage 4 Verification Gate**:
- Unit/SSR tests in `tests/unit/analyst/analyst-ui.test.ts` updated and passing.
- `npm run build` (`next build` zero warnings/errors).
- Desktop (`1440×900`) and mobile (`390×844`) Playwright/browser verification across `/analyst`, `/dashboard`, and `/reports`.

---

### Stage 5 — Security Hardening, Financial Reconciliation & Final Sign-Off
**Goal**: End-to-end verification before deployment.

**Checks**:
- Prompt-injection test matrix (SQL requests, prompt leaks, fake historical assistant injection, out-of-range dates, `> 1200` char messages).
- Cross-surface financial parity check comparing `/reports`, `/dashboard`, CSV/XLSX exports, and live Gemini tool provenance citations on identical reporting periods.
- Rate-limit stress check (`429` cooldown UI + fallback rendering when `GEMINI_API_KEY` fails/times out).
- Full CI gate: `npm run env:check`, `npm run typecheck`, `npm run lint`, `npm run test:unit`, sequential `npx vitest run tests/integration --fileParallelism=false`, `npm run build`.

---

## 3. Dependency & Environment Plan

| Item | Action Required | Timing | Scope / Notes |
|---|---|---|---|
| `@google/genai` | Add via `npm install @google/genai` | Start of Stage 2 | Only new package required; avoids extra SDK bloat. |
| `GEMINI_API_KEY` | User configures in `.env.local` & Vercel Env | Before Stage 3 live test | Server-only (`never NEXT_PUBLIC_`). |
| `GEMINI_MODEL` | User configures in `.env.local` & Vercel Env | Before Stage 3 live test | Configurable primary Gemini model ID (e.g. from Google AI Studio). |
| `GEMINI_FALLBACK_MODEL` | Optional user config in `.env.local` | Before Stage 3 live test | Used strictly on transient primary model errors/timeouts. |
| `SESSION_SIGNING_SECRET` | Generate random 32+ byte secret in `.env.local` | Stage 2/3 setup | HMAC-SHA256 signing for `monarch_ai_session` cookie. |
| `IP_HASH_SALT` | Generate random 32+ byte salt in `.env.local` | Stage 2/3 setup | Non-reversible `SHA-256(ip + IP_HASH_SALT)` hashing. |

---

## 4. Architectural Decisions Requiring Approval Before Stage 2

Please confirm your preference on these 6 concrete engineering decisions:

1. **Tool Registry Granularity (10 Focused Tools vs. 7 Legacy Names)**:
   - *Recommendation*: Adopt the **10 purpose-built tools** in `MILESTONE-4-TOOL-REGISTRY.md` (adding `compare_reporting_periods` and separating `get_product_profitability` / `get_inventory_health` and `get_marketing_performance` / `get_campaign_contribution`), updating `AUTHORIZED_ANALYST_TOOLS` and `analyst-ui.test.ts` cleanly in Stage 2.
   - *Alternative*: Keep the exact `7` legacy names in `AUTHORIZED_ANALYST_TOOLS` and pass sub-mode flags (`focus` / `compare_windows`).
2. **Authoritative Conversation History (`ai_messages` vs. Client `conversationHistory`)**:
   - *Recommendation*: In live AI mode, hydrate Gemini conversation context from **server-persisted `ai_messages` scoped by HMAC-verified `session_id` + `threadId`** so tampered client payloads cannot spoof prior financial numbers. Keep `conversationHistory` only for optional initial-prompt transition.
3. **Atomic Multi-Window Rate Limiting (`4` sequential RPC calls vs. `1` additive PL/pgSQL wrapper RPC)**:
   - *Recommendation*: Add one small, additive PL/pgSQL migration (`check_and_increment_all_rate_limits`) in Stage 2/3 so session hourly/daily and IP hourly/daily caps verify & increment atomically in one transaction (avoiding hourly counter burn when a daily IP cap rejects).
   - *Alternative*: Call existing `check_and_increment_rate_limit` sequentially in TypeScript (`4` RPC roundtrips) with zero DB migrations.
4. **Adding `granularity` & `threadId` to `AnalystChatRequestSchema`**:
   - *Recommendation*: Add optional `granularity` (default `"monthly"`) and `threadId` (default `"thread-1"`) to `AnalystChatRequestSchema` so switching granularity or clicking `+ New chat` cleanly isolates server conversation turns while remaining bound to the same rate-limited session cookie.
5. **Drilldown Tools (`get_orders_drilldown_page`, `get_variant_movement_ledger`)**:
   - *Recommendation*: Defer both granular lookup tools from the Stage 2 initial 10-tool set; evaluate adding them as Stage 4/Phase 2 tools only if order-number (`ORD-*`) or receipt-audit prompts are desired.
6. **Contextual `"Explain this"` Presentation on Other Modules**:
   - *Recommendation*: Preserve the clean existing `/analyst?prompt=...` link pattern on `/reports`, and optionally add a reusable slide-over Explain drawer backed by `POST /api/ai/explain` on `/dashboard` KPIs/Risk Signals in Stage 4—without changing overall page layouts.
