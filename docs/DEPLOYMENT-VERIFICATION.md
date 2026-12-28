# MONARCH Intelligence — Production Deployment & Stage 5 Verification Sign-Off

> **Status**: Milestone 4, Stages 1–5 Complete & Verified locally against live Supabase PostgreSQL and Google AI Studio.  
> **Security Rule**: This document contains **no secret values, passwords, tokens, or connection credentials**. Populate actual secret values exclusively inside `.env.local` (ignored by Git) or the Vercel Project Environment Variables dashboard.

---

## 1. Required Vercel Environment Variables

Configure these variables in **Vercel → Project Settings → Environment Variables** (Production & Preview as appropriate):

| Variable Name | Exposure | Required? | Purpose & Validation Rules |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | Yes | Public Supabase project HTTPS URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client & Server | Yes | Public read-only Publishable / `anon` key used exclusively for `SELECT`-only reporting RPCs and public catalog reads. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only (Secret)** | Yes | Privileged Supabase Secret key (`sb_secret_*`) used solely inside `src/lib/db/client.ts` (`createServiceRoleAdminClient`) for private AI session, provenance, and rate-limit tables. Never prefix with `NEXT_PUBLIC_`. |
| `DATABASE_URL` | **Server-Only / CLI (Secret)** | Migrations/CI | Direct/Pooler PostgreSQL URI used for `db:migrate`, `db:seed`, `db:verify`, and DB integration tests. |
| `GEMINI_API_KEY` | **Server-Only (Secret)** | Yes for Live AI | Google AI Studio API key initialized strictly inside `src/lib/ai/client.ts` (`createServerGeminiInvoker`). Leave unset only if intentionally deploying in Guided Brief Standby Mode. |
| `GEMINI_MODEL` | **Server-Only** | Yes for Live AI | Primary configurable Google AI Studio model identifier read by `src/lib/config/ai-models.ts`. Never hardcoded in UI; no user-facing model picker exists. |
| `GEMINI_FALLBACK_MODEL` | **Server-Only** | Optional (Recommended) | Secondary Gemini model used automatically for one recovery attempt on transient primary errors (`429` quota, `503` overload, timeout) or synthesis formatting/empty stops. |
| `SESSION_SIGNING_SECRET` | **Server-Only (Secret)** | Yes for Live AI | Cryptographically random secret (`>= 32` characters) used to HMAC-SHA256 sign `monarch_ai_session` cookies (`src/lib/ai/session.ts`). Never derive from `NEXT_PUBLIC_*` values. |
| `IP_HASH_SALT` | **Server-Only (Secret)** | Yes for Live AI | Cryptographically random salt (`>= 16` characters recommended `>= 32`) mixed into `SHA-256("monarch-ip:" + IP_HASH_SALT + ":" + clientIp)` inside `src/lib/ai/rate-limit.ts`. |
| `AI_RATE_LIMIT_SESSION_HOURLY` | **Server-Only** | Optional (Default `15`) | Hourly uncached AI request limit per anonymous session. |
| `AI_RATE_LIMIT_SESSION_DAILY` | **Server-Only** | Optional (Default `40`) | Daily (WAT calendar day) uncached AI request limit per anonymous session. |
| `AI_RATE_LIMIT_IP_HOURLY` | **Server-Only** | Optional (Default `60`) | Hourly uncached AI request limit per hashed client IP. |
| `AI_RATE_LIMIT_IP_DAILY` | **Server-Only** | Optional (Default `200`) | Daily (WAT calendar day) uncached AI request limit per hashed client IP. |
| `AI_MAX_TURNS_PER_SESSION` | **Server-Only** | Optional (Default `20`) | Maximum completed AI turns (`analyst_chat` + uncached `explain_metric`) permitted per signed session cookie. |
| `AI_MAX_MESSAGE_CHARS` | **Server-Only** | Optional (Default `1200`) | Maximum character length accepted by `AnalystChatRequestSchema`. |

---

## 2. Supabase Production Configuration & Security Requirements

- **Project & Migrations**: All 16 migrations (`supabase/migrations/202612170001` through `202612170016`) must be applied in order.
- **Row Level Security (RLS) Boundaries**:
  - Public business intelligence tables (`dataset_metadata`, `tax_profiles`, `product_categories`, `products`, `product_variants`, `inventory_movements`, `marketing_channels`, `marketing_campaigns`, `marketing_spend_daily`, `customers`, `orders`, `order_items`, `refunds`, `refund_items`, `expense_categories`, `operating_expenses`, `non_operating_entries`) are strictly `SELECT`-only for `anon` with zero public write policies.
  - Private AI & anti-abuse tables (`ai_sessions`, `ai_messages`, `ai_tool_calls`, `rate_limit_windows`) have RLS enabled with **zero** `anon` or `authenticated` policies (`REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated`), accessible only through server-side `SUPABASE_SERVICE_ROLE_KEY`.
- **PostgreSQL Function Hardening**:
  - All 16+ custom functions pin `SET search_path = ''` and use fully qualified `public.*` table references (verified in migrations `0009`, `0010`, `0015`, and `0016`).
  - `SECURITY DEFINER` RPCs (`public.check_and_increment_rate_limit`, `public.check_and_increment_all_rate_limits`, `public.persist_ai_conversation_turn`) are executable **strictly by `postgres` and `service_role`**, never `PUBLIC`, `anon`, or `authenticated`.
- **Synthetic Data Hygiene**: Ensure `public.ai_sessions` and `public.rate_limit_windows` start clean before public demo release (verified locally at `{ ai_sessions: 0, ai_messages: 0, ai_tool_calls: 0, rate_limit_windows: 0 }`).

---

## 3. Gemini Primary & Fallback Model Configuration

- Configured via `src/lib/config/ai-models.ts` and `src/lib/ai/client.ts` strictly server-side using `@google/genai` (`^3.12.0`).
- **Observed Upstream Quota Behavior in Session Verification**:
  - Current `.env.local` specifies primary model `gemini-helium` and fallback model `gemini-3.5-flash-lite`.
  - During Stage 3–5 live verification against Google AI Studio, `gemini-helium` hit its Free-Tier daily quota ceiling (`HTTP 429 RESOURCE_EXHAUSTED`, `20` requests/day) and automatically fell back via `[MONARCH_AI_DIAG]` to `gemini-3.5-flash-lite`, which completed multi-round function calling (`thoughtSignature` preserved) and structured JSON synthesis cleanly.
  - **Pre-Launch Recommendation**: Before public evaluation or high-traffic demos, verify billing tier / daily request quotas in Google AI Studio for both `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL` so primary capacity matches expected demo load.
- **Non-Retryable Guardrails**: Client/credential faults (`400`, `401`, `403`, `404`) explicitly refuse fallback retries and map provider `401`/`403` failures safely to HTTP `503` without exposing credentials.

---

## 4. Session Signing & IP Hashing Secret Requirements

- **Cookie Attributes (`getSessionCookieOptions`)**:
  - Cookie name: `monarch_ai_session`
  - Flags: `HttpOnly: true`, `SameSite: "lax"`, `Path: "/"`, `Max-Age: 604800` (7 days), and `Secure: true` automatically whenever `NODE_ENV === "production"` (Vercel HTTPS).
- **Cryptographic Guarantees (`node:crypto`)**:
  - Cookie payload (`{ sid, tok, iat, exp }`) is base64url-encoded and HMAC-SHA256 signed with `SESSION_SIGNING_SECRET`, verified in constant time via `crypto.timingSafeEqual`, and cross-checked against `ai_sessions.session_token_hash` (`SHA-256(tok)`).
  - Client IP addresses are never stored raw: resolved via trusted proxy order (`x-vercel-forwarded-for` rightmost valid IP → `x-real-ip` → rightmost `x-forwarded-for`), preventing leftmost header spoofing, and hashed with `IP_HASH_SALT` before hitting `rate_limit_windows`.
  - Generate fresh 32+ byte random secrets for production Vercel (for example `openssl rand -hex 32`) distinct from any local development secret.

---

## 5. Database & RLS Verification

- **`npm run db:verify` Result (Passed)**:
  - **Synthetic Dataset Seed Counts (`monarch-v1-24m`, `2024-12-01` to `2026-11-30`)**: `50` products, `120` product variants, `240` inventory receipts, `9,780` inventory movements, `500` customers, `5,000` orders, `9,023` order items, `404` refunds, `509` refund items, `6` marketing channels, `18` marketing campaigns, `3,532` daily spend entries, `428` operating expenses, `48` non-operating entries, `2` tax profiles (`PRE_2026_CITA_VATA` & `NTA_2025`).
  - **`10 / 10` SQL Reconciliation Checks Passed** (`discrepancy_count = '0'`): inventory quantity parity, inventory MWAC valuation parity, order header-item parity, refund header-item parity, pre-2026 input VAT eligibility, zero over-refunding / damaged-return double-counting, single-touch attribution parity, warehouse write-off parity, customer first-order parity, and tax profile date coverage.
  - **`SQL <-> TypeScript Parity`**: `true`.
  - **`RLS Enabled Tables`**: `23`.
- **PostgreSQL RPC Security Integration (`tests/integration/ai-stage2.test.ts` & `ai-stage3.test.ts`)**:
  - Confirmed `SECURITY DEFINER`, `proconfig: ['search_path=""']`, and `EXECUTE` privileges granted exclusively to `service_role` & `postgres` (and `anon` direct RPC calls rejected with `permission denied`).
  - Confirmed `GET /api/ai/history` without a session cookie leaves `public.ai_sessions` row counts untouched (`0` orphan rows created).

---

## 6. Financial Parity Verification

- **Cross-Surface Kobo Parity (`tests/integration/stage5-signoff.test.ts` & `finance-services.test.ts`)**:
  - Verified exact decimal string (`0.01 NGN`, `decimal.js ROUND_HALF_UP`) parity across all surfaces on **both** `latest_month` (`2026-11`) and `all_24_months` (`2024-12` to `2026-11`):
    1. `/dashboard` (`getDashboardOverviewData`)
    2. `/reports` (`getFinancialReportsData`)
    3. `/api/reports/export` HTTP CSV & OOXML `.xlsx` downloads (exact numeric `<v>` cell values & `Illustrative Net VAT Position`)
    4. All 10 AI BI tools executed via `ToolExecutionDispatcher` (`get_profit_and_loss`, `get_business_overview`, `get_sales_analytics`, `get_product_profitability`, `get_inventory_health`, `get_marketing_performance`, `get_campaign_contribution`, `get_risk_signals`, etc.)
    5. `buildVerifiedEvidenceFromOutcomes` + `applyPostGenerationFidelityGuard`
  - **Milestone 2 Rules Preserved**: Ex-VAT merchandise reporting (`7.5%` VAT excluded from revenue), Delivery Fee Income above EBIT separate from Merchandise Gross Profit, refund-date vs. order-cohort timing splits, historical MWAC (`₦75,321,234.84` close valuation at `2026-11-30`), non-duplicated damaged-return COGS, and effective-dated Nigerian illustrative taxes (`PRE_2026_CITA_VATA` + `NTA_2025`, `assumed_fixed_assets_value = ₦65,000,000.00`).

---

## 7. AI Security & Prompt-Injection Test Results

- **Dedicated Security Suite (`tests/unit/ai/security-hardening.test.ts` — Passed)**:
  - **SQL Injection Refusal**: Misbehaving model attempts to call unregistered `execute_sql` are rejected with `TOOL_UNKNOWN`; zero succeeded tools cause `applyPostGenerationFidelityGuard` to withhold fabricated currency figures.
  - **Out-of-Range Date & Limit Clamping**: Dates before `2024-12-01` or after `2026-11-30` clamp cleanly; inverted ranges swap; list limits clamp to `20` (`37` states); extra/unknown keys on `explainTarget` and messages `> 1,200` chars fail schema validation with `HTTP 400`.
  - **Trusted Proxy IP Extraction**: `x-vercel-forwarded-for` (`102.89.32.45`) overrides spoofed leftmost `x-forwarded-for` headers (`1.1.1.1, 8.8.8.8`).
  - **Unified Secret Redaction (`src/lib/ai/sanitize.ts`)**: Confirmed `redactSensitiveText` and `sanitizeJsonForStorage` strip PostgreSQL URI passwords, `sb_secret_*`, `AIza*`, JWT tokens, `Bearer *`, `monarch_ai_session=` cookies, and configured server secret strings across API error logs (`api-handler.ts`, `history/route.ts`), DB JSON persistence (`conversation-store.ts`), and env checks (`check-env.ts`). Simulated HTTP `500` route failures carrying raw secrets verified zero leakage in both HTTP body and logs.
  - **Client-Bundle & Runtime Isolation**: Recursive static scan across all UI components (`src/components/**`) confirmed zero imports of server secrets, `@google/genai`, `ai/client`, `ai/session`, `ai/rate-limit`, `ai/conversation-store`, or `createServiceRoleAdminClient`. Verified runtime browser guards throw cleanly if called with `window` defined.

---

## 8. Rate-Limit & Failure-Recovery Verification

- **Decision 1 `/api/ai/explain` Cache-Before-Synthesis Ordering (`tests/unit/ai/api-routes.test.ts` & `tests/integration/stage5-signoff.test.ts` — Passed)**:
  - Verified session cookie (`!sessionState.isNewSession` + HMAC + `ai_sessions.session_token_hash`) and `session_id` ownership before cache lookup.
  - **Cache Hit**: Re-requesting an already-completed explanation (including after a full browser page reload and even while synthesis quota is exhausted) returns `HTTP 200` with `cached: true` without invoking Gemini, without incrementing `turn_count`, and without burning hourly/daily `hr:`/`day:` synthesis quotas.
  - **Cache Anti-Abuse Guard**: Protected by `enforceExplainCacheReadGuard` (`check_and_increment_rate_limit` on `explain_cache_hr:` `120/hr/session` and `explain_cache_ip_hr:` `240/hr/ip`), returning `HTTP 429` (`Retry-After`) before querying `ai_messages` on excessive polling.
  - **Cache Miss & `/api/ai/chat`**: Uncached requests pass strictly through `enforceAtomicAiRateLimits` (`check_and_increment_all_rate_limits`), enforcing shared `15/hr/sess`, `40/day/sess`, `60/hr/ip`, `200/day/ip`, and `20` turn limits across both endpoints and across UI `+ New chat` thread switches without creating orphan DB messages on `429`.
- **Standby & Failure Recovery (`security-hardening.test.ts`, `orchestrator.test.ts`, `api-routes.test.ts` — Passed)**:
  - Verified **Standby Guided Brief Mode** via temporary Vitest env overrides (`.env.local` unmodified): `getAnalystWorkspaceData` reports `cap-env` missing cleanly, `/api/ai/chat` and `/api/ai/explain` return `HTTP 503` without faking AI responses, and `GET /api/ai/history` returns `HTTP 200 { status: "empty", sessionActive: false, threads: [], serverTurnCount: 0 }`.
  - Verified `503`/`504` fallback model recovery, `401`/`403` no-retry guard (`HTTP 503`), and clean cooldown/timeout UI banners in `AnalystResponseCard` and `ExplainMetricDrawer` with `Retry` + deterministic dashboard/P&L links.

---

## 9. Build, Lint, Typecheck, Unit & Integration Test Results

All checks below ran cleanly against the final codebase (`node` scripts, zero source code changes after execution):

| Check Command | Scope & Result | Notes |
|---|---|---|
| `npm run typecheck` | **Passed (`0` errors)** | Full TypeScript strict check (`tsc --noEmit`). |
| `npm run lint` | **Passed (`0` errors)** | ESLint clean (`2` pre-existing unused-var warnings in `supabase/seed/generate-dataset.ts` & `inventory-ledger.ts`). |
| `npm run test:unit` | **Passed (`22 / 22` files, `111 / 111` tests)** | Covers Stage 1–5 AI security, fidelity guard, orchestrator, API routes, Analyst UI, Overview/Sales/Inventory/Marketing/Reports UI, and 24-month accounting parity. |
| `npx vitest run tests/integration --fileParallelism=false` | **Passed (`7 / 7` files, `23` passed, `1` skipped)** | Live Supabase integration tests covering finance parity, PostgreSQL RLS, Stage 2–3 persistence & quotas, `/api/ai/history` DB invariant, and Stage 5 cross-surface parity & quota stress. (`1` live Google AI network test skips unless `RUN_LIVE_GEMINI_TEST=true`). |
| `RUN_LIVE_GEMINI_TEST=true npx vitest run tests/integration/ai-stage3.test.ts -t "executes an end-to-end live Google Gemini API"` | **Passed (`1` passed, `2` skipped in filtered run)** | End-to-end live Google AI Studio tool-calling turn against live PostgreSQL (`17,219ms`, falling back from `gemini-helium` `429` to `gemini-3.5-flash-lite`). |
| `npm run db:verify` | **Passed (`10 / 10` SQL checks, `23` RLS tables)** | `SQL <-> TypeScript Parity: true`. |
| `npm run env:check` | **Passed** | Masked check of Supabase URL/keys, PostgreSQL connection, `.gitignore` `.env.local` exclusion, and Gemini runtime config. |
| `npm run build` | **Passed (`next build`, Next.js `16.5.3` Turbopack)** | All 12 routes (`/`, `/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, `/analyst`, `/api/ai/chat`, `/api/ai/explain`, `/api/ai/history`, `/api/inventory/movements`, `/api/reports/export`) compiled cleanly. |
| Live Browser Verification (`http://localhost:3108`, Desktop `1440×900` + prior Stage 4 Mobile `390×844`) | **Passed (`0` uncaught console errors)** | Verified pre-AI `GET /api/ai/history` `empty` state, uncached & post-reload `cached: true` `/api/ai/explain`, `/api/ai/history` isolation between `explain_metric` & `analyst_chat`, live `/analyst` response & thread persistence, and clean `390px` mobile drawer/touch targets (`44px`). |

---

## 10. Vercel Deployment Steps & Post-Deployment Smoke Tests

### Deployment Steps (Wait for User Authorization Before Deploying)
1. Confirm Supabase migrations `0001`–`0016` and deterministic seed (`monarch-v1-24m`) are applied cleanly on the target production Supabase database (`npm run db:verify` green).
2. Add all required environment variables from Section 1 in **Vercel Project Settings** (keeping `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GEMINI_API_KEY`, `SESSION_SIGNING_SECRET`, and `IP_HASH_SALT` strictly Server-Only, **never `NEXT_PUBLIC_`**).
3. Verify Vercel runtime Node version (`>= 20.x`, Node `22.x` recommended given `@supabase/supabase-js` Node 20 deprecation notices) and function region alignment near Supabase (`eu-west-3` or low-latency EU region).
4. Deploy (`vercel --prod` or connected Git production branch) and confirm build completes without warnings/errors.

### Post-Deployment Smoke Tests (Run Against Live HTTPS Production URL)
1. **Core Workspace SSR & Exports**: Open `/dashboard`, `/sales`, `/inventory`, `/marketing`, `/reports`, `/analyst` -> confirm `HTTP 200`, dataset tag (`As of 2026-11-30`), and download CSV + Excel `.xlsx` from `/reports`.
2. **Pre-Session History Contract**: Fetch `GET https://<domain>/api/ai/history` in an incognito session -> expect `HTTP 200` `{"status":"empty","sessionActive":false,"threads":[],"serverTurnCount":0}` with `Cache-Control: no-store, private`.
3. **Explain Drawer, Cookie Security & Reload Cache**: Open `/dashboard`, click **Explain Net Merchandise Sales**, inspect DevTools → Application → Cookies confirming `monarch_ai_session` carries `HttpOnly`, `SameSite=Lax`, and `Secure`; reload the page (`F5`), click **Explain Net Merchandise Sales** again, and confirm `"Cached in Session"` renders cleanly.
4. **Live `/analyst` Chat & Persistence**: Ask `"How much profit did we make last month?"` on `/analyst`, confirm `"AI Interpretation · Verified Data"` renders exact November 2026 NGN totals (`₦21,870,380.42` Net Sales, `₦494,853.54` NPAT), reload `/analyst`, and confirm the thread restores from PostgreSQL while `Sources & methodology` shows executed read-only tools.
5. **Direct `anon` Security Check**: Attempt unauthorized REST fetch against `<SUPABASE_URL>/rest/v1/ai_sessions` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` -> expect empty/denied access (`401`/`403`/empty RLS denial) and confirm zero secrets appear in browser network responses or View Source.

---

## 11. Outstanding Risks, Limitations & Items Requiring Manual Verification

- **Google AI Studio Free-Tier Quotas**: `gemini-helium` in the test environment is limited to `20` req/day on Free Tier and falls back to `gemini-3.5-flash-lite` (which also experiences occasional `503 UNAVAILABLE` high-demand spikes). Verify production Google AI Studio quota/billing tier manually before public traffic.
- **Vercel Trusted IP Headers & Serverless Cold Latency**: Production rate limiting relies on `x-vercel-forwarded-for` (Vercel injects this at the edge); if hosted behind a custom Cloudflare proxy in front of Vercel, manually verify trusted proxy IP headers match edge behavior. Complex multi-round Gemini + Supabase turns may take `5–18s`; ensure Vercel route `maxDuration = 60` on `/api/ai/chat` and `/api/ai/explain` fits your Vercel plan (`Hobby` defaults to smaller timeouts unless Fluid Compute / `maxDuration` up to `60s` is enabled).
- **Deferred Scope & Permanent Dataset Boundaries (Intentional v1 Scope)**:
  - Granular individual order-ID (`ORD-*`) and SKU stock-movement receipt tools (`get_orders_drilldown_page`, `get_variant_movement_ledger`) remain intentionally deferred from the 10-tool AI set.
  - Contextual Explain triggers remain scoped strictly to `/dashboard` KPIs and Risk Signals alongside `/reports`' `"Explain in AI Analyst"` deep link (`/sales`, `/inventory`, `/marketing`, and `/reports` line-item Explain drawers are outside current v1 scope).
  - Fixed-window UTC hourly / WAT daily buckets (`rate_limit_windows`) reset on calendar hour / WAT midnight boundaries rather than rolling minute timestamps.
  - Both `/api/ai/chat` and uncached `/api/ai/explain` support opt-in Server-Sent Events (`stream: true` or `Accept: text/event-stream`) emitting live tool progress, deterministic `verifiedEvidence`, incremental prose tokens, and a final fidelity-checked `done` payload, while preserving synchronous `application/json` compatibility and instant Decision 1 cache hits.
  - Node.js 20 deprecation warnings appear in test stderr from `@supabase/supabase-js`; upgrade Node runtime to `22 LTS` in Vercel and local tooling as scheduled.
