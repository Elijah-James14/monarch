# MONARCH Intelligence — Milestone 4 Intelligence Architecture

> **Status**: Architecture & Contract Specification (Stage 1). No Gemini SDK calls, API routes, or Milestone 2 calculation edits are implemented yet.
> **Baseline Verified Against**: `src/lib/analyst/`, `src/lib/finance/`, `src/lib/db/`, and `supabase/migrations/0001..0014`.

---

## 1. Architectural Purpose & Non-Negotiable Boundaries

MONARCH Intelligence introduces Google Gemini (`@google/genai` via Google AI Studio) strictly as an **orchestrated reasoning and explanation layer** over MONARCH's already-verified Milestone 2 deterministic financial and BI engine (`src/lib/finance/`) and PostgreSQL ledger.

### Core Separation of Responsibilities

```text
  Untrusted Browser Input ──▶ Next.js Validation, Session & Rate-Limit Guardrails
                                        │
                                        ▼
                            Gemini Reasoning & Orchestration
                        (Natural-Language Intent + Synthesis Only)
                                        │
                    Validated Tool Calls ▼ (Zod + Date/Row Bounds)
                            Tool Execution Dispatcher
                                        │
                                        ▼
                    Milestone 2 Deterministic Finance & BI Engine
                    (src/lib/finance/* + decimal.js ROUND_HALF_UP)
                                        │
                                        ▼
                  Read-Only Supabase Reporting RPCs & Guarded Tables
                  (anon SELECT / SECURITY INVOKER / service_role AI tables)
```

### Non-Negotiable Intelligence Rules

1. **Zero Direct SQL or DB Credentials for Gemini**: Gemini never receives SQL strings, table schemas as executable targets, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, or `GEMINI_API_KEY`.
2. **Backend Allowlisted Tools Only**: All business figures originate strictly from read-only backend TypeScript tool handlers registered in an explicit allowlist. Gemini cannot invoke arbitrary functions, mutations, exports, or filesystem/network tools.
3. **Zero LLM Financial Recalculation**: Gemini must never recalculate authoritative P&L subtotals, VAT extractions, effective-dated tax provisions, COGS, Moving Weighted Average Cost (MWAC), inventory valuations, or percentage/percentage-point variances. Where arbitrary cross-period comparisons are requested, a dedicated deterministic adapter (`compare_reporting_periods`) computes `computeMetricDelta` and margin-point differences in `decimal.js`.
4. **Accounting Regime Preservation**:
   - **Merchandise vs. Delivery**: Ex-VAT merchandise revenue (`7.5%` retail VAT extracted); Delivery Fee Income presented separately from Merchandise Gross Profit and above Operating Profit (`EBIT`).
   - **Inventory Costing**: Capitalized Moving Weighted Average Cost (`unit_capitalized_cost`, net of recoverable input VAT) recognized into COGS at sale via `unit_cost_snapshot`, with distinct accounting for `restocked`, `damaged_non_restock` (no duplicate write-off), and `goodwill_partial` returns.
   - **Tax Profiles**: Effective-dated Nigerian regimes (`PRE_2026_CITA_VATA` through `2025-12-31`, `NTA_2025` from `2026-01-01` onward, `assumed_fixed_assets_value = ₦65,000,000.00`), strictly labeled as illustrative management estimates.
   - **Attribution Convention**: Deterministic single-touch last-click attribution (`1 order -> <= 1 channel & optional campaign`), separating Period-Ledger metrics (`refund_date_wat`) from Order-Cohort efficiency metrics (refunds recorded through dataset `as_of_date = 2026-11-30`), explicitly labeled non-causal.
5. **Epistemic Discipline**: Output must cleanly separate verified facts, analytical interpretation, non-causal hypotheses, operational next checks, and dataset limitations/missing-data disclosures.

---

## 2. Actual Baseline Discovered in Workspace

Inspecting the live repository before designing Milestone 4 surfaced key verified assets and existing gaps relative to earlier Milestone 0 docs:

| Layer | Verified Current State in Codebase | Notes / Gaps for Milestone 4 |
|---|---|---|
| **Frontend Workspace** | `src/app/(workspace)/analyst/page.tsx`, `src/components/analyst/analyst-workspace.tsx`, `analyst-response-card.tsx`, `analyst-context-controls.tsx` | Redesigned conversation-first UI (`max-w-[780px]`). Already posts to `/api/ai/chat` using `AnalystChatRequestSchema` when `runtime.geminiRuntimeImplemented` becomes `true`. |
| **Route Paths** | `/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, `/analyst` (`src/lib/navigation.ts`) | Note: `risk-signals.ts` still emits legacy internal route strings (`/products`, `/reports/pnl`). An AI tool adapter must normalize these to `/inventory` and `/reports`. |
| **Contextual Explain Entry** | `src/components/reports/reports-toolbar.tsx` links to `/analyst?prompt=...` | Dashboard KPIs, Risk Signals, Inventory rows, Sales, and Marketing do not yet expose `"Explain this"` buttons or an inline `/api/ai/explain` drawer. |
| **Deterministic BI Engine** | `src/lib/finance/`: `period.ts`, `precision.ts`, `vat-and-tax.ts`, `pnl.ts`, `overview.ts`, `sales.ts`, `inventory.ts`, `marketing.ts`, `risk-signals.ts` | Missing: (a) compact token-bounded AI serializers (`all_24_months` + `daily` P&L returns `730` columns, `getProductInventoryReport` returns all `120` variants), (b) reusable `buildProductRollups` inside `src/lib/finance/`, (c) arbitrary two-window `compare_reporting_periods` aggregator. |
| **Database Schema & Security** | `supabase/migrations/0001..0014` (`ai_sessions`, `ai_messages`, `ai_tool_calls`, `rate_limit_windows`, `check_and_increment_rate_limit()`) | All 4 AI/rate-limit tables locked to `service_role`; all 16+ functions hardened with `SET search_path = ''`. Note: `check_and_increment_rate_limit` increments one bucket per RPC call (needs multi-window wrapper or ordered quota logic). |
| **Environment & Packages** | `npm run env:check` passed Supabase + PG connectivity; `.env.local` has Supabase + `AI_RATE_LIMIT_*` values | Missing in `.env.local` and `src/lib/config/env.ts`: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `SESSION_SIGNING_SECRET`, `IP_HASH_SALT`. `@google/genai` not yet in `package.json`. |

---

## 3. Component Responsibilities

| # | Component | Module Boundary (Target) | Exact Responsibilities |
|---|---|---|---|
| **1** | **User Request & Conversation Context** | `src/app/api/ai/chat/route.ts`, `src/lib/analyst/analyst-contract.ts`, `src/lib/ai/context.ts` | Parses and size-bounds HTTP JSON against `AnalystChatRequestSchema` (`message` trimmed `1..1200` chars, valid `period`, optional `threadId` / contextual metadata). Resolves authoritative dataset bounds (`fetchDatasetContext()`) and loads prior turns from **server-persisted `ai_messages`** for the verified `session_id` rather than trusting unverified client-supplied numeric claims. |
| **2** | **Anonymous Session & Rate-Limit Guardrails** | `src/lib/ai/session.ts`, `src/lib/ai/rate-limit.ts` | Reads/issues HMAC-SHA256 signed `HttpOnly` cookie (`monarch_ai_session`) verified with `crypto.timingSafeEqual`. Validates `ai_sessions` row via `createServiceRoleAdminClient()`, enforces `AI_MAX_TURNS_PER_SESSION` (`20`), extracts platform-trusted client IP (`x-vercel-forwarded-for` / `x-real-ip`), hashes with `IP_HASH_SALT`, and calls PostgreSQL `check_and_increment_rate_limit` across session (`15/hr`, `40/day`) and IP (`60/hr`, `200/day`) windows. |
| **3** | **Gemini Model & NLU** | `src/lib/ai/client.ts`, `src/lib/config/ai-models.ts` | Server-only `@google/genai` client reading `GEMINI_API_KEY`, `GEMINI_MODEL`, and optional `GEMINI_FALLBACK_MODEL` from validated server env. Interprets natural-language questions, maps business entities/dates onto tool declarations, requests single or multi-step tool calls, and produces structured JSON synthesis grounded strictly in tool results. |
| **4** | **Tool Registry & Declarations** | `src/lib/ai/tools.ts`, `src/lib/ai/tool-schemas.ts` | Defines the allowlisted read-only tool catalog (Gemini `FunctionDeclaration` specs paired 1:1 with strict Zod input schemas), parameter clamping (`[earliest_date, as_of_date]`), bounded limits (`limit <= 20`), and token-safe response shape types. |
| **5** | **Tool Argument Validation** | `src/lib/ai/tool-validator.ts` | Parses every model-emitted `functionCall` argument payload with the matching Zod schema, clamps out-of-range dates to dataset bounds (`2024-12-01`..`2026-11-30`), rejects unknown tool names or non-finite values, and converts validation failures into safe structured `TOOL_VALIDATION_ERROR` payloads so Gemini can self-correct without crashing the turn. |
| **6** | **Tool Execution Dispatcher** | `src/lib/ai/dispatcher.ts` | Executes validated read-only handlers with per-turn deduplication cache (`toolName + canonicalArgs`), bounded concurrency (`max 4` concurrent calls per round), per-call timeout (`8,000ms`), and total turn budget (`max 4 rounds`, `max 8 unique calls`), recording exact `execution_ms`, `validated_args_json`, `result_payload_json`, `succeeded`, and `error_code` for provenance. |
| **7** | **Deterministic BI Services & AI Adapters** | `src/lib/finance/*` + `src/lib/ai/adapters/` | Executes authoritative `decimal.js` queries using `createReadOnlyAnonClient()` (`SELECT`-only RLS). Thin AI adapters translate raw reports into compact, precision-preserving JSON payloads (e.g., capping daily columns, routing `/inventory` & `/reports` links cleanly, rolling variants into 50 products, and running arbitrary two-window P&L comparisons). |
| **8** | **Evidence Collection & Provenance Ledger** | `src/lib/ai/provenance.ts`, `ai_messages`, `ai_tool_calls` | Aggregates verified `AnalystEvidenceMetric[]`, optional primary `AnalystEvidenceTable` / `AnalystStructuredChart`, and accounting `disclosures` directly from deterministic tool payloads (never from LLM prose). Persists user prompt, assistant turn, and ordered `ai_tool_calls` (`sequence_no >= 1`) atomically via `service_role`. |
| **9** | **Grounded Answer Generation & Serialization** | `src/lib/ai/orchestrator.ts`, `src/lib/ai/response-guard.ts` | Enforces Gemini structured JSON output matching the Reasoning Contract, injects verified deterministic evidence attachments alongside the narrative, runs a numeric/citation sanity check flagging any mismatch, handles graceful fallback if Gemini fails/times out, and returns `AnalystChatApiResponse` cleanly to the UI. |

---

## 4. End-to-End Request Lifecycle

```mermaid
sequenceDiagram
    actor User as Business Owner
    participant UI as "AnalystWorkspace (/analyst)"
    participant API as "POST /api/ai/chat"
    participant Guard as "Session & Rate Limiter"
    participant DBAdmin as "Supabase (service_role)"
    participant LLM as "Gemini (@google/genai)"
    participant Disp as "Tool Dispatcher (Zod)"
    participant BI as "Milestone 2 BI Services"

    User->>UI: Submits question + active Period
    UI->>API: POST JSON (message, contextType, period, threadId)
    API->>API: Validate schema + verify server AI env ready
    API->>Guard: Verify/create signed HttpOnly cookie + hash IP
    Guard->>DBAdmin: Check ai_sessions.turn_count (< 20) & rate_limit_windows RPC
    alt Over quota or turn limit
        DBAdmin-->>Guard: allowed = false
        Guard-->>API: Rate limit status + retryAfterSeconds
        API->>DBAdmin: Log status='rate_limited' attempt (if session valid)
        API-->>UI: HTTP 429 AnalystChatApiResponse
    end

    API->>DBAdmin: Fetch server history (ai_messages for session_id + threadId)
    API->>DBAdmin: Insert user row into ai_messages
    API->>BI: Fetch dataset bounds (earliest_date, as_of_date)

    loop Investigation Loop (max 4 rounds, max 8 tool calls)
        API->>LLM: System Contract + Dataset Anchor + Server History + Tool Declarations
        alt Gemini requests FunctionCall(s)
            LLM-->>API: functionCall[]
            API->>Disp: Validate toolName + Zod schema + clamp dates
            Disp->>BI: Execute read-only BI service / thin adapter
            BI-->>Disp: Exact decimal strings & verified structures
            Disp-->>API: Append sanitized result + record provenance telemetry
        else Gemini returns final structured JSON (or final round reached)
            LLM-->>API: Structured Reasoning Output
        end
    end

    API->>API: Build verifiedEvidence from tool payloads + run fidelity check
    API->>DBAdmin: Persist assistant ai_message + ai_tool_calls[] + increment turn_count
    API-->>UI: HTTP 200 AnalystChatApiResponse (narrative + verifiedEvidence + toolCalls)
    UI-->>User: Render open-canvas prose, single table/chart, disclosures, provenance
```

### Lifecycle Step Details & Failure Modes

1. **Pre-Flight Configuration Gate**: If `GEMINI_API_KEY` or `GEMINI_MODEL` is missing on the server, `/api/ai/chat` immediately returns HTTP `503` with `status: "unavailable"` without deducting rate-limit quota or modifying `ai_sessions`.
2. **Signed Cookie & Session Initialization**:
   - First-time visitor arrives without `monarch_ai_session`: server creates a new `ai_sessions` row (`session_token_hash = SHA-256(rawSecretToken)`), signs `<sessionId>.<hmac>`, and sets cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when HTTPS/prod).
   - Existing cookie with invalid HMAC signature or missing DB row: rejected cleanly and replaced only after safe re-issuance (no leaked partial state).
3. **Turn-Count & Quota Guard**:
   - Checks `turn_count < AI_MAX_TURNS_PER_SESSION` (`20`) and sliding/fixed windows (`15/hr/session`, `40/day/session`, `60/hr/ip`, `200/day/ip`).
   - Returns HTTP `429` with `status: "rate_limited"`, human-readable explanation, and `retryAfterSeconds`.
4. **Authoritative Conversation Hydration**:
   - Client-side `conversationHistory` in `AnalystChatRequestSchema` is **never trusted as authoritative financial truth** when a server session exists; the server reads the last `N` turns (e.g., `10` messages) from `ai_messages` filtered strictly by `(session_id, context_payload_json->>'threadId')`. (If `threadId` is absent, uses the default active server thread.)
   - **Thread vs. Session Boundary**: `+ New chat` on `/analyst` rotates a client `threadId` (clearing conversational prompt history sent to Gemini) while remaining bound to the same signed `monarch_ai_session` cookie so rate-limit and turn-cap controls cannot be bypassed via UI thread resets.
5. **Bounded Investigation & Tool Execution**:
   - Default active reporting period from the UI (`preset`, `startDate`, `endDate`, `compareMode`, plus proposed `granularity`) is injected into the turn context as the **default period** unless the user's question specifies another date range inside `[2024-12-01, 2026-11-30]`.
   - Every Gemini `functionCall` runs sequentially or in a small bounded `Promise.all` batch (`<= 4`), timing each execution (`executionMs`) and capturing any Zod or runtime error safely.
6. **Model Fallback & Graceful Degradation**:
   - If `GEMINI_MODEL` fails on transient HTTP `429`/`503`/timeout and `GEMINI_FALLBACK_MODEL` is configured, retry once on the fallback model.
   - If Gemini remains unavailable **after** deterministic tools have already retrieved evidence (or for an initial turn whose prompt maps deterministically via `resolveAnalystTopicFromPrompt`), the server may optionally return `status: "unavailable"` alongside non-null `verifiedEvidence` and `toolCalls` so `AnalystResponseCard` still surfaces verified ledger numbers cleanly!

---

## 5. Session Persistence & Data Access Boundaries

### Database Role & Table Isolation

| Resource | Role Used at Runtime | RLS / Privilege Enforcement | Sensitive Data Rules |
|---|---|---|---|
| `dataset_metadata`, `tax_profiles`, `orders`, `order_items`, `refunds`, `refund_items`, `product_variants`, `inventory_movements`, `marketing_*`, `operating_expenses`, `non_operating_entries` & reporting RPCs | `anon` (`createReadOnlyAnonClient`) inside Next.js server modules | `SELECT`-only policies (`USING (true)`); `SECURITY INVOKER` + `SET search_path = ''` | Synthetic read-only business data only; zero browser writes. |
| `ai_sessions`, `ai_messages`, `ai_tool_calls`, `rate_limit_windows` | `service_role` (`createServiceRoleAdminClient`) inside `src/lib/ai/*` only | Zero `anon`/`authenticated` policies; `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated` | Server queries **always** filter `ai_messages` / `ai_tool_calls` by HMAC-verified `session_id`; never trust client `session_id` inputs. |
| `public.check_and_increment_rate_limit(...)` | `service_role` | `SECURITY DEFINER`, `SET search_path = ''`, executable only by `postgres` & `service_role` | Receives hashed IP (`SHA-256(ip + IP_HASH_SALT)`) or `session_id`; raw IP addresses are never stored. |

### Exact Alignment With Existing Migration `0006` Constraints

- `ai_messages.status` permits strictly `('completed', 'rate_limited', 'error')`. Server persistence maps UI/API status `"unavailable"` -> DB `"error"`.
- `ai_messages.context_type` permits strictly `('analyst_chat', 'explain_metric')`.
- `ai_tool_calls.sequence_no` requires `sequence_no >= 1` (`1`-indexed order matching `AnalystToolProvenance.sequenceNo`).
- `ai_tool_calls.result_payload_json` stores the **bounded** JSON payload actually returned to Gemini (preserving exact auditability while keeping row size bounded, e.g., `< 64 KB` per tool call).

---

## 6. Next.js Server Configuration & Secret Management

- **Next.js App Router Conventions (`next@^16.5.3`)**:
  - Use dynamic Node.js Route Handlers (`export const runtime = "nodejs"`, `export const dynamic = "force-dynamic"`, `export const maxDuration = 45`) under `src/app/api/ai/...`.
  - Read cookies and headers via async `await cookies()` / `await headers()` from `next/headers` cleanly per Next.js 15/16 specifications.
  - Validate environment config lazily on server-only calls using explicit server runtime checks (`typeof window !== "undefined"` guard + validated parsers in `src/lib/config/env.ts`) without requiring extra packages so `next build` succeeds even when `GEMINI_API_KEY` is intentionally unset in CI/standby builds.
- **No Unnecessary Dependencies**:
  - Install only `@google/genai` (official Google Gen AI SDK) when entering Stage 2.
  - Use Node's built-in `node:crypto` (`createHmac`, `createHash`, `randomBytes`, `timingSafeEqual`) for session signing and IP hashing rather than adding third-party JWT/crypto packages.
