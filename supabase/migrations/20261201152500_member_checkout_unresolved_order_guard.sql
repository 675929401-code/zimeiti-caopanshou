BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
  definition text;
  revised text;
BEGIN
  SELECT pg_get_functiondef('public.claim_member_checkout_atomic(uuid,text,text,text,numeric,text,text,timestamptz,text,text,integer,text,integer)'::regprocedure)
  INTO STRICT definition;
  revised := replace(definition, $old$type = 'membership' AND status = 'pending') THEN$old$,
    $new$type = 'membership' AND (status = 'pending' OR membership_review_code IS NOT NULL)) THEN$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_PENDING_ORDER_BASELINE_CHANGED'; END IF;
  EXECUTE revised;
END $$;
COMMIT;
