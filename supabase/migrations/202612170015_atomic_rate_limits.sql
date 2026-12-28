-- ==============================================================================
-- MONARCH Intelligence — Migration 0015: Atomic Multi-Window AI Rate Limiter
-- ==============================================================================
-- Additive migration preserving public.check_and_increment_rate_limit(...) untouched
-- while adding an atomic multi-window transaction RPC checking session hourly,
-- session daily, IP hourly, and IP daily quotas together without partial burns.
--
-- Security:
-- - SECURITY DEFINER with SET search_path = '' and strictly public.-qualified tables
-- - PUBLIC, anon, and authenticated EXECUTE revoked; granted solely to service_role
-- - Inserts/locks rows in deterministic PK order to prevent concurrent deadlocks
-- - Prefixes identifier hashes ('hr:' / 'day:') to prevent UTC-midnight PK collision

CREATE OR REPLACE FUNCTION public.check_and_increment_all_rate_limits(
    p_session_hash text,
    p_ip_hash text,
    p_hour_window_start timestamptz,
    p_day_window_start timestamptz,
    p_session_hourly_max integer,
    p_session_daily_max integer,
    p_ip_hourly_max integer,
    p_ip_daily_max integer,
    p_now timestamptz DEFAULT now()
)
RETURNS TABLE(
    allowed boolean,
    blocked_scope text,
    retry_after_seconds integer,
    session_hourly_count integer,
    session_daily_count integer,
    ip_hourly_count integer,
    ip_daily_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now timestamptz := COALESCE(p_now, now());
    v_sess_hr_id text;
    v_sess_day_id text;
    v_ip_hr_id text;
    v_ip_day_id text;
    v_sess_hr_cnt integer := 0;
    v_sess_day_cnt integer := 0;
    v_ip_hr_cnt integer := 0;
    v_ip_day_cnt integer := 0;
    v_hour_retry integer;
    v_day_retry integer;
    v_row RECORD;
BEGIN
    IF p_session_hash IS NULL OR BTRIM(p_session_hash) = '' THEN
        RAISE EXCEPTION 'p_session_hash is required';
    END IF;
    IF p_ip_hash IS NULL OR BTRIM(p_ip_hash) = '' THEN
        RAISE EXCEPTION 'p_ip_hash is required';
    END IF;
    IF p_hour_window_start IS NULL OR p_day_window_start IS NULL THEN
        RAISE EXCEPTION 'p_hour_window_start and p_day_window_start are required';
    END IF;
    IF p_session_hourly_max < 0
       OR p_session_daily_max < 0
       OR p_ip_hourly_max < 0
       OR p_ip_daily_max < 0 THEN
        RAISE EXCEPTION 'Rate limit caps cannot be negative';
    END IF;

    v_hour_retry := GREATEST(
        1,
        CEIL(EXTRACT(EPOCH FROM ((p_hour_window_start + interval '1 hour') - v_now)))::integer
    );
    v_day_retry := GREATEST(
        1,
        CEIL(EXTRACT(EPOCH FROM ((p_day_window_start + interval '1 day') - v_now)))::integer
    );

    IF p_session_hourly_max = 0 THEN
        RETURN QUERY SELECT false, 'session_hourly'::text, v_hour_retry, 0, 0, 0, 0;
        RETURN;
    END IF;
    IF p_session_daily_max = 0 THEN
        RETURN QUERY SELECT false, 'session_daily'::text, v_day_retry, 0, 0, 0, 0;
        RETURN;
    END IF;
    IF p_ip_hourly_max = 0 THEN
        RETURN QUERY SELECT false, 'ip_hourly'::text, v_hour_retry, 0, 0, 0, 0;
        RETURN;
    END IF;
    IF p_ip_daily_max = 0 THEN
        RETURN QUERY SELECT false, 'ip_daily'::text, v_day_retry, 0, 0, 0, 0;
        RETURN;
    END IF;

    v_sess_hr_id := 'hr:' || BTRIM(p_session_hash);
    v_sess_day_id := 'day:' || BTRIM(p_session_hash);
    v_ip_hr_id := 'hr:' || BTRIM(p_ip_hash);
    v_ip_day_id := 'day:' || BTRIM(p_ip_hash);

    -- Ensure all 4 bucket rows exist in deterministic PK order to avoid deadlocks
    INSERT INTO public.rate_limit_windows (
        scope_type,
        identifier_hash,
        window_start,
        request_count,
        updated_at
    )
    SELECT w.scope_type, w.identifier_hash, w.window_start, 0, v_now
    FROM (
        VALUES
            ('ip'::text, v_ip_day_id, p_day_window_start),
            ('ip'::text, v_ip_hr_id, p_hour_window_start),
            ('session'::text, v_sess_day_id, p_day_window_start),
            ('session'::text, v_sess_hr_id, p_hour_window_start)
    ) AS w(scope_type, identifier_hash, window_start)
    ORDER BY w.scope_type ASC, w.identifier_hash ASC, w.window_start ASC
    ON CONFLICT (scope_type, identifier_hash, window_start) DO NOTHING;

    -- Lock all 4 rows in strictly ascending primary-key order before checking any quota
    FOR v_row IN
        SELECT rl.scope_type, rl.identifier_hash, rl.window_start, rl.request_count
        FROM public.rate_limit_windows rl
        WHERE (rl.scope_type = 'ip'      AND rl.identifier_hash = v_ip_day_id   AND rl.window_start = p_day_window_start)
           OR (rl.scope_type = 'ip'      AND rl.identifier_hash = v_ip_hr_id    AND rl.window_start = p_hour_window_start)
           OR (rl.scope_type = 'session' AND rl.identifier_hash = v_sess_day_id AND rl.window_start = p_day_window_start)
           OR (rl.scope_type = 'session' AND rl.identifier_hash = v_sess_hr_id  AND rl.window_start = p_hour_window_start)
        ORDER BY rl.scope_type ASC, rl.identifier_hash ASC, rl.window_start ASC
        FOR UPDATE
    LOOP
        IF v_row.scope_type = 'session' AND v_row.identifier_hash = v_sess_hr_id THEN
            v_sess_hr_cnt := v_row.request_count;
        ELSIF v_row.scope_type = 'session' AND v_row.identifier_hash = v_sess_day_id THEN
            v_sess_day_cnt := v_row.request_count;
        ELSIF v_row.scope_type = 'ip' AND v_row.identifier_hash = v_ip_hr_id THEN
            v_ip_hr_cnt := v_row.request_count;
        ELSIF v_row.scope_type = 'ip' AND v_row.identifier_hash = v_ip_day_id THEN
            v_ip_day_cnt := v_row.request_count;
        END IF;
    END LOOP;

    -- Check every threshold before updating any counter so rejected requests consume 0 quota
    IF v_sess_hr_cnt >= p_session_hourly_max THEN
        RETURN QUERY SELECT false, 'session_hourly'::text, v_hour_retry, v_sess_hr_cnt, v_sess_day_cnt, v_ip_hr_cnt, v_ip_day_cnt;
        RETURN;
    END IF;
    IF v_sess_day_cnt >= p_session_daily_max THEN
        RETURN QUERY SELECT false, 'session_daily'::text, v_day_retry, v_sess_hr_cnt, v_sess_day_cnt, v_ip_hr_cnt, v_ip_day_cnt;
        RETURN;
    END IF;
    IF v_ip_hr_cnt >= p_ip_hourly_max THEN
        RETURN QUERY SELECT false, 'ip_hourly'::text, v_hour_retry, v_sess_hr_cnt, v_sess_day_cnt, v_ip_hr_cnt, v_ip_day_cnt;
        RETURN;
    END IF;
    IF v_ip_day_cnt >= p_ip_daily_max THEN
        RETURN QUERY SELECT false, 'ip_daily'::text, v_day_retry, v_sess_hr_cnt, v_sess_day_cnt, v_ip_hr_cnt, v_ip_day_cnt;
        RETURN;
    END IF;

    -- Atomically increment all 4 windows in PK order
    UPDATE public.rate_limit_windows rl
       SET request_count = rl.request_count + 1,
           updated_at = v_now
     WHERE (rl.scope_type = 'ip'      AND rl.identifier_hash = v_ip_day_id   AND rl.window_start = p_day_window_start)
        OR (rl.scope_type = 'ip'      AND rl.identifier_hash = v_ip_hr_id    AND rl.window_start = p_hour_window_start)
        OR (rl.scope_type = 'session' AND rl.identifier_hash = v_sess_day_id AND rl.window_start = p_day_window_start)
        OR (rl.scope_type = 'session' AND rl.identifier_hash = v_sess_hr_id  AND rl.window_start = p_hour_window_start);

    RETURN QUERY SELECT
        true,
        NULL::text,
        0,
        v_sess_hr_cnt + 1,
        v_sess_day_cnt + 1,
        v_ip_hr_cnt + 1,
        v_ip_day_cnt + 1;
END;
$$;

DO $$
DECLARE
    v_sig text := 'public.check_and_increment_all_rate_limits(text, text, timestamptz, timestamptz, integer, integer, integer, integer, timestamptz)';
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
