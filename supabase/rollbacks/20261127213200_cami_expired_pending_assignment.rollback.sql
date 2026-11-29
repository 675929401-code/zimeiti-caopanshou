BEGIN;
SET LOCAL lock_timeout = '5s';

-- Restore the previous pending card predicate. Assigned cards and redemption records are preserved.
DO $patch$
DECLARE
  source text := pg_get_functiondef('public.assign_cami_to_user_atomic(text,text,text,text)'::regprocedure);
  before text := $before$WHERE assigned_to = v_user_uuid AND NOT coalesce(is_used, false) AND id <> v_card.id
      AND (expires_at IS NULL OR expires_at > v_now)
  ) THEN$before$;
  after text := $after$WHERE assigned_to = v_user_uuid AND NOT coalesce(is_used, false) AND id <> v_card.id
  ) THEN$after$;
BEGIN
  IF strpos(source, after) > 0 THEN
    RETURN;
  END IF;
  IF (length(source) - length(replace(source, before, ''))) <> length(before) THEN
    RAISE EXCEPTION 'CAMI_PENDING_PREDICATE_DRIFT';
  END IF;
  EXECUTE replace(source, before, after);
END
$patch$;

COMMIT;
