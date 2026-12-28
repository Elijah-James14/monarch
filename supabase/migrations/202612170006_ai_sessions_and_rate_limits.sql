-- ==============================================================================
-- MONARCH Intelligence — Migration 0006: Private AI Sessions & Rate Limiting
-- ==============================================================================
-- Strictly locked down via RLS (server-only access via service_role).

-- 1. ai_sessions
CREATE TABLE public.ai_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_token_hash text NOT NULL UNIQUE,
    turn_count integer NOT NULL DEFAULT 0 CHECK (turn_count >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_active_at timestamptz NOT NULL DEFAULT now()
);

-- 2. ai_messages
CREATE TABLE public.ai_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES public.ai_sessions(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('user', 'assistant')),
    content text NOT NULL,
    context_type text NOT NULL CHECK (context_type IN ('analyst_chat', 'explain_metric')),
    context_payload_json jsonb NULL,
    model_used text NULL,
    status text NOT NULL CHECK (status IN ('completed', 'rate_limited', 'error')),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. ai_tool_calls (persisted provenance for user auditability)
CREATE TABLE public.ai_tool_calls (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    message_id uuid NOT NULL REFERENCES public.ai_messages(id) ON DELETE CASCADE,
    sequence_no smallint NOT NULL CHECK (sequence_no >= 1),
    tool_name text NOT NULL,
    validated_args_json jsonb NOT NULL,
    result_payload_json jsonb NOT NULL,
    execution_ms integer NOT NULL CHECK (execution_ms >= 0),
    succeeded boolean NOT NULL,
    error_code text NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. rate_limit_windows
CREATE TABLE public.rate_limit_windows (
    scope_type text NOT NULL CHECK (scope_type IN ('ip', 'session')),
    identifier_hash text NOT NULL,
    window_start timestamptz NOT NULL,
    request_count integer NOT NULL DEFAULT 1 CHECK (request_count >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope_type, identifier_hash, window_start)
);
