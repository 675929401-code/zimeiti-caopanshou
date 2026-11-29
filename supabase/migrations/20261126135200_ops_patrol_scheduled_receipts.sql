BEGIN;

CREATE TABLE IF NOT EXISTS public.ops_patrol_schedule_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  lease_owner uuid,
  lease_expires_at timestamptz,
  next_due_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz,
  last_succeeded_at timestamptz,
  last_failed_at timestamptz,
  last_failure_code text CHECK (last_failure_code IN ('PROBE_FAILED', 'SNAPSHOT_WRITE_FAILED')),
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL))
);
INSERT INTO public.ops_patrol_schedule_state(singleton) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.ops_patrol_schedule_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_patrol_schedule_state FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.ops_patrol_scheduled_snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  captured_at timestamptz NOT NULL,
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  channels jsonb NOT NULL CHECK (jsonb_typeof(channels) = 'array'),
  faults jsonb NOT NULL CHECK (jsonb_typeof(faults) = 'array')
);
CREATE INDEX IF NOT EXISTS ops_patrol_scheduled_snapshots_latest_idx
  ON public.ops_patrol_scheduled_snapshots(captured_at DESC, id DESC);
ALTER TABLE public.ops_patrol_scheduled_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_patrol_scheduled_snapshots FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ops_patrol_claim_scheduled_run(p_run_id uuid, p_lease_seconds integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_run_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 600 THEN
    RAISE EXCEPTION 'Invalid patrol lease' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ops_patrol_schedule_state
  SET lease_owner = p_run_id, lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
    last_attempt_at = clock_timestamp()
  WHERE singleton AND next_due_at <= clock_timestamp()
    AND (lease_expires_at IS NULL OR lease_expires_at <= clock_timestamp());
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_patrol_renew_scheduled_run(p_run_id uuid, p_lease_seconds integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_run_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 600 THEN
    RAISE EXCEPTION 'Invalid patrol lease' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ops_patrol_schedule_state
  SET lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds)
  WHERE singleton AND lease_owner = p_run_id AND lease_expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_patrol_finish_scheduled_run(p_run_id uuid, p_interval_seconds integer,
  p_retry_after_seconds integer, p_failure_code text, p_snapshot jsonb)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  finished_at timestamptz := clock_timestamp();
BEGIN
  IF p_run_id IS NULL OR p_interval_seconds IS NULL OR p_interval_seconds NOT BETWEEN 60 AND 86400
    OR p_retry_after_seconds IS NULL OR p_retry_after_seconds NOT BETWEEN 0 AND 86400
    OR (p_failure_code IS NULL) <> (p_snapshot IS NOT NULL)
    OR (p_failure_code IS NOT NULL AND p_failure_code NOT IN ('PROBE_FAILED', 'SNAPSHOT_WRITE_FAILED')) THEN
    RAISE EXCEPTION 'Invalid patrol completion' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_patrol_schedule_state
  SET lease_owner = NULL, lease_expires_at = NULL,
    last_succeeded_at = CASE WHEN p_failure_code IS NULL THEN finished_at ELSE last_succeeded_at END,
    last_failed_at = CASE WHEN p_failure_code IS NULL THEN last_failed_at ELSE finished_at END,
    last_failure_code = COALESCE(p_failure_code, last_failure_code),
    consecutive_failures = CASE WHEN p_failure_code IS NULL THEN 0 ELSE LEAST(5, consecutive_failures + 1) END,
    next_due_at = finished_at + make_interval(secs => CASE WHEN p_failure_code IS NULL
      THEN GREATEST(p_interval_seconds, p_retry_after_seconds)
      ELSE LEAST(900, 60 * (1 << LEAST(4, consecutive_failures))) END)
  WHERE singleton AND lease_owner = p_run_id AND lease_expires_at > clock_timestamp();
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_failure_code IS NULL THEN
    IF jsonb_typeof(p_snapshot->'channels') IS DISTINCT FROM 'array' OR jsonb_typeof(p_snapshot->'faults') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Invalid patrol snapshot' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.ops_patrol_scheduled_snapshots (captured_at, duration_ms, channels, faults)
    VALUES ((p_snapshot->>'checkedAt')::timestamptz, (p_snapshot->>'durationMs')::integer, p_snapshot->'channels', p_snapshot->'faults');
    DELETE FROM public.ops_patrol_scheduled_snapshots
    WHERE id IN (SELECT id FROM public.ops_patrol_scheduled_snapshots ORDER BY captured_at DESC, id DESC OFFSET 500 LIMIT 50);
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_patrol_read_scheduled_snapshots(p_limit integer)
RETURNS TABLE (captured_at timestamptz, duration_ms integer, channels jsonb, faults jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT snapshot.captured_at, snapshot.duration_ms, snapshot.channels, snapshot.faults
  FROM public.ops_patrol_scheduled_snapshots AS snapshot
  ORDER BY snapshot.captured_at DESC, snapshot.id DESC LIMIT LEAST(50, GREATEST(1, p_limit));
$$;

CREATE OR REPLACE FUNCTION public.ops_patrol_read_schedule_state()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object('lastAttemptAt', last_attempt_at, 'lastSucceededAt', last_succeeded_at,
    'lastFailedAt', last_failed_at, 'lastFailureCode', last_failure_code, 'consecutiveFailures', consecutive_failures,
    'nextDueAt', GREATEST(next_due_at, COALESCE(lease_expires_at, next_due_at)),
    'running', COALESCE(lease_expires_at > now(), false))
  FROM public.ops_patrol_schedule_state WHERE singleton;
$$;

REVOKE ALL ON FUNCTION public.ops_patrol_claim_scheduled_run(uuid,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ops_patrol_renew_scheduled_run(uuid,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ops_patrol_finish_scheduled_run(uuid,integer,integer,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ops_patrol_read_schedule_state() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ops_patrol_read_scheduled_snapshots(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_patrol_claim_scheduled_run(uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_patrol_renew_scheduled_run(uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_patrol_finish_scheduled_run(uuid,integer,integer,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_patrol_read_schedule_state() TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_patrol_read_scheduled_snapshots(integer) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
