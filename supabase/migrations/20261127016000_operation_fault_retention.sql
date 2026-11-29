BEGIN;

-- Only scrubbed operational failures are subject to this retention window.
-- No business originals, ledger rows, or historical diagnostic evidence is touched.
CREATE OR REPLACE FUNCTION public.purge_expired_operation_fault_events(p_limit integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  deleted_count integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'OPERATION_FAULT_PURGE_LIMIT_INVALID' USING ERRCODE = '22023';
  END IF;

  WITH expired AS (
    SELECT id
    FROM public.operation_flight_events
    WHERE occurred_at < now() - interval '90 days'
      AND outcome = 'error'
      AND metadata @> '{"capture":"fault-v1"}'::jsonb
    ORDER BY occurred_at, id
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM public.operation_flight_events AS events
    USING expired
    WHERE events.id = expired.id
    RETURNING events.id
  )
  SELECT count(*)::integer INTO deleted_count FROM removed;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_operation_fault_events(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_operation_fault_events(integer) TO service_role;

COMMIT;
