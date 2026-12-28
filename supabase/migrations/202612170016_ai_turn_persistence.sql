-- ==============================================================================
-- MONARCH Intelligence — Migration 0016: Atomic AI Turn Persistence & Thread Index
-- ==============================================================================
-- Additive migration supporting Stage 3 server-controlled conversation history
-- and idempotent transactional persistence of user/assistant exchanges and tool calls.
--
-- Security:
-- - SECURITY DEFINER with SET search_path = '' and strictly public./pg_catalog. qualification
-- - PUBLIC, anon, and authenticated EXECUTE revoked; granted solely to service_role

CREATE INDEX IF NOT EXISTS idx_ai_messages_session_thread_created
    ON public.ai_messages (session_id, (context_payload_json->>'threadId'), created_at ASC, id ASC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_messages_session_role_idempotency
    ON public.ai_messages (session_id, role, (context_payload_json->>'idempotencyKey'))
    WHERE (context_payload_json->>'idempotencyKey') IS NOT NULL;

CREATE OR REPLACE FUNCTION public.persist_ai_conversation_turn(
    p_session_id uuid,
    p_context_type text,
    p_user_content text,
    p_user_context_json jsonb,
    p_assistant_content text,
    p_assistant_context_json jsonb,
    p_model_used text,
    p_status text,
    p_tool_calls jsonb DEFAULT '[]'::jsonb,
    p_increment_turn boolean DEFAULT true,
    p_max_turns integer DEFAULT 20,
    p_idempotency_key text DEFAULT NULL
)
RETURNS TABLE(
    user_message_id uuid,
    assistant_message_id uuid,
    turn_count integer,
    deduplicated boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_turn_count integer;
    v_idem text := NULLIF(BTRIM(COALESCE(p_idempotency_key, '')), '');
    v_existing_user_id uuid;
    v_existing_assistant_id uuid;
    v_user_id uuid;
    v_assistant_id uuid;
    v_ts timestamptz := pg_catalog.clock_timestamp();
    v_user_payload jsonb := COALESCE(p_user_context_json, '{}'::jsonb);
    v_assistant_payload jsonb := COALESCE(p_assistant_context_json, '{}'::jsonb);
    v_tc jsonb;
    v_idx integer := 0;
BEGIN
    IF p_session_id IS NULL THEN
        RAISE EXCEPTION 'p_session_id is required';
    END IF;
    IF p_context_type NOT IN ('analyst_chat', 'explain_metric') THEN
        RAISE EXCEPTION 'Invalid p_context_type: %', p_context_type;
    END IF;
    IF p_status NOT IN ('completed', 'rate_limited', 'error') THEN
        RAISE EXCEPTION 'Invalid p_status: %', p_status;
    END IF;
    IF p_user_content IS NULL OR BTRIM(p_user_content) = '' THEN
        RAISE EXCEPTION 'p_user_content cannot be empty';
    END IF;
    IF p_assistant_content IS NULL OR BTRIM(p_assistant_content) = '' THEN
        RAISE EXCEPTION 'p_assistant_content cannot be empty';
    END IF;
    IF p_max_turns < 1 THEN
        RAISE EXCEPTION 'p_max_turns must be >= 1';
    END IF;

    -- Serialize concurrent persistence against the verified server session
    SELECT s.turn_count
      INTO v_turn_count
      FROM public.ai_sessions s
     WHERE s.id = p_session_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AI session % does not exist', p_session_id;
    END IF;

    -- Idempotent retry lookup within the locked session
    IF v_idem IS NOT NULL THEN
        SELECT m.id
          INTO v_existing_assistant_id
          FROM public.ai_messages m
         WHERE m.session_id = p_session_id
           AND m.role = 'assistant'
           AND (m.context_payload_json->>'idempotencyKey') = v_idem
         LIMIT 1;

        IF v_existing_assistant_id IS NOT NULL THEN
            SELECT m.id
              INTO v_existing_user_id
              FROM public.ai_messages m
             WHERE m.session_id = p_session_id
               AND m.role = 'user'
               AND (m.context_payload_json->>'idempotencyKey') = v_idem
             LIMIT 1;

            RETURN QUERY SELECT
                v_existing_user_id,
                v_existing_assistant_id,
                v_turn_count,
                true;
            RETURN;
        END IF;

        v_user_payload := jsonb_set(v_user_payload, '{idempotencyKey}', to_jsonb(v_idem), true);
        v_assistant_payload := jsonb_set(v_assistant_payload, '{idempotencyKey}', to_jsonb(v_idem), true);
    END IF;

    IF p_increment_turn AND v_turn_count >= p_max_turns THEN
        RAISE EXCEPTION 'AI_SESSION_TURN_LIMIT_EXCEEDED';
    END IF;

    v_user_id := pg_catalog.gen_random_uuid();
    v_assistant_id := pg_catalog.gen_random_uuid();

    INSERT INTO public.ai_messages (
        id,
        session_id,
        role,
        content,
        context_type,
        context_payload_json,
        model_used,
        status,
        created_at
    ) VALUES (
        v_user_id,
        p_session_id,
        'user',
        p_user_content,
        p_context_type,
        v_user_payload,
        NULL,
        'completed',
        v_ts
    );

    INSERT INTO public.ai_messages (
        id,
        session_id,
        role,
        content,
        context_type,
        context_payload_json,
        model_used,
        status,
        created_at
    ) VALUES (
        v_assistant_id,
        p_session_id,
        'assistant',
        p_assistant_content,
        p_context_type,
        v_assistant_payload,
        p_model_used,
        p_status,
        v_ts + interval '1 millisecond'
    );

    IF p_tool_calls IS NOT NULL AND jsonb_typeof(p_tool_calls) = 'array' THEN
        FOR v_tc IN SELECT value FROM jsonb_array_elements(p_tool_calls)
        LOOP
            v_idx := v_idx + 1;
            INSERT INTO public.ai_tool_calls (
                message_id,
                sequence_no,
                tool_name,
                validated_args_json,
                result_payload_json,
                execution_ms,
                succeeded,
                error_code,
                created_at
            ) VALUES (
                v_assistant_id,
                GREATEST(1, COALESCE((v_tc->>'sequenceNo')::integer, v_idx))::smallint,
                COALESCE(NULLIF(v_tc->>'toolName', ''), 'unknown'),
                COALESCE(v_tc->'validatedArgsJson', '{}'::jsonb),
                COALESCE(v_tc->'resultPayloadJson', '{}'::jsonb),
                GREATEST(0, COALESCE((v_tc->>'executionMs')::integer, 0)),
                COALESCE((v_tc->>'succeeded')::boolean, false),
                NULLIF(v_tc->>'errorCode', ''),
                v_ts + interval '1 millisecond'
            );
        END LOOP;
    END IF;

    UPDATE public.ai_sessions s
       SET turn_count = CASE WHEN p_increment_turn THEN s.turn_count + 1 ELSE s.turn_count END,
           last_active_at = v_ts
     WHERE s.id = p_session_id
     RETURNING s.turn_count INTO v_turn_count;

    RETURN QUERY SELECT
        v_user_id,
        v_assistant_id,
        v_turn_count,
        false;
END;
$$;

DO $$
DECLARE
    v_sig text := 'public.persist_ai_conversation_turn(uuid, text, text, jsonb, text, jsonb, text, text, jsonb, boolean, integer, text)';
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_sig);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', v_sig);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', v_sig);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_sig);
    END IF;
END $$;
