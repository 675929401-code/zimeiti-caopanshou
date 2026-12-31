-- Only the check for an opaque, server-created video task identifier changes.
-- The original migration was recorded even on installations still running the old filter.
-- Refuse unknown definitions. Keep the existing trigger, owner and grants intact.
DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid='public.normalize_operation_fault_event()'::regprocedure
      AND NOT p.prosecdef AND p.prorettype='trigger'::regtype
      AND encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') IN
        ('3761b89aa703a20472b4916729725240942f7957f8a22d1015147bc416524852',
         '66742f83129d207c3095619267678d6586ad47ffca381ed07a1558652fb48aee')
      AND EXISTS (SELECT FROM pg_trigger t WHERE t.tgfoid=p.oid
          AND t.tgrelid='public.operation_flight_events'::regclass AND t.tgenabled='O'
          AND t.tgname='operation_flight_faults_only')
  ) THEN RAISE EXCEPTION 'VIDEO_FAULT_FILTER_BASE_CHANGED'; END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.normalize_operation_fault_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  field text;
  value text;
  safe_metadata jsonb := '{"capture":"fault-v1"}'::jsonb;
BEGIN
  IF NEW.outcome <> 'error' THEN
    IF NEW.source IN ('database', 'worker') AND (
      NEW.phase IN ('save_failed', 'delivery_failed', 'timeout', 'timed_out', 'reconciliation_required', 'recovery_required')
      OR NEW.metadata ->> 'billing_state' IN ('reconciliation_required', 'refund_failed', 'charge_failed')
      OR NEW.metadata ->> 'delivery_state' IN ('failed', 'save_failed', 'recovery_required')
    ) THEN
      NEW.outcome := 'error';
    ELSE
      RETURN NULL;
    END IF;
  END IF;

  NEW.user_id := NULL;
  NEW.username := NULL;
  NEW.summary := NULL;
  NEW.route := substring(NEW.route FROM '^(/api/(?:llm|chat|conversations|image|cover|video|voice|voice-studio|extract|segmenter|payment|credits|cash|cami|auth|storage|media-history|admin|commerce|storyboard|storyboard-workbench|publishing|youcai|digital-human|publish-center|system))(?:/|$)');
  IF NEW.trace_id !~* '^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|[a-f0-9]{64}|trace_[a-f0-9]{32})$' THEN
    NEW.trace_id := 'trace_' || md5('operation-trace:' || NEW.trace_id);
  END IF;

  IF NEW.operation !~ '^[a-z][a-z0-9_.:-]{1,79}$' THEN NEW.operation := 'system.request'; END IF;
  IF NEW.phase !~ '^[a-z][a-z0-9_.:-]{1,79}$' THEN NEW.phase := 'failed'; END IF;
  IF NEW.error_code IS NULL OR NEW.error_code !~ '^[A-Z][A-Z0-9_]{1,79}$' THEN NEW.error_code := 'OPERATION_FAILED'; END IF;

  FOREACH field IN ARRAY ARRAY['record_id', 'request_id', 'task_id'] LOOP
    value := NEW.metadata ->> field;
    IF value ~* '^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|[a-f0-9]{64})$'
      OR (field = 'task_id' AND NEW.domain = 'video' AND value ~* '^vt_[a-f0-9]{40}$') THEN
      safe_metadata := safe_metadata || jsonb_build_object(field, value);
    END IF;
  END LOOP;
  FOREACH field IN ARRAY ARRAY['elapsed_ms', 'retry_count', 'attempt_no'] LOOP
    value := NEW.metadata ->> field;
    IF value ~ '^[0-9]{1,8}$' AND value::integer <= 86400000 THEN
      safe_metadata := safe_metadata || jsonb_build_object(field, value::integer);
    END IF;
  END LOOP;

  IF NEW.metadata ->> 'method' IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE') THEN
    safe_metadata := safe_metadata || jsonb_build_object('method', NEW.metadata ->> 'method');
  END IF;
  IF NEW.metadata ->> 'billing_state' IN ('charged', 'failed', 'refunded', 'pending', 'exempt', 'charge_pending', 'refund_pending', 'reconciliation_required') THEN
    safe_metadata := safe_metadata || jsonb_build_object('billing_state', NEW.metadata ->> 'billing_state');
  END IF;
  IF NEW.metadata ->> 'delivery_state' IN ('pending', 'delivered', 'failed', 'save_failed', 'recovery_required') THEN
    safe_metadata := safe_metadata || jsonb_build_object('delivery_state', NEW.metadata ->> 'delivery_state');
  END IF;
  NEW.error_fingerprint := encode(sha256(convert_to(concat_ws('|', NEW.domain, NEW.operation, NEW.phase, NEW.error_code), 'UTF8')), 'hex');
  NEW.metadata := safe_metadata;
  RETURN NEW;
END;
$$;
