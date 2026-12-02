BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.invitation_milestone_settings
  ADD COLUMN direct_registration_points integer NOT NULL DEFAULT 200
    CHECK (direct_registration_points BETWEEN 1 AND 10000000),
  ALTER COLUMN registration_points SET DEFAULT 1000;

-- Change the invitation registration policy for new grants. Existing grants carry their own amounts.
UPDATE public.invitation_milestone_settings
SET registration_points = 1000, revision = revision + 1, updated_at = now()
WHERE singleton AND registration_points <> 1000;

CREATE OR REPLACE FUNCTION public.invitation_milestone_amounts()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'direct_registration', direct_registration_points,
    'registration', registration_points,
    'activation', activation_points
  )
  FROM public.invitation_milestone_settings WHERE singleton
$$;

DO $$
DECLARE
  definition text;
  revised text;
  declaration constant text := 'eligibility text; previous_ip text;';
  wallet_amount constant text := $change$'signup-direct:'||uid,200,$change$;
  receipt_amount constant text := 'amount=200,receipt=payment';
  wallet_line constant text := '   payment:=public.apply_wallet_operation_atomic(';
BEGIN
  SELECT pg_get_functiondef('public.register_site_member_atomic(text,uuid,inet,text,text,text,text,text,text,text,text,text)'::regprocedure)
    INTO STRICT definition;
  IF strpos(definition, declaration) = 0
    OR strpos(definition, wallet_amount) = 0
    OR strpos(definition, receipt_amount) = 0
    OR strpos(definition, wallet_line) = 0
  THEN RAISE EXCEPTION 'Direct registration reward definition changed'; END IF;

  revised := replace(definition, declaration, declaration || ' direct_points integer;');
  revised := replace(revised, wallet_line,
    '   SELECT direct_registration_points INTO STRICT direct_points FROM public.invitation_milestone_settings WHERE singleton;'
    || chr(10) || wallet_line);
  revised := replace(revised, wallet_amount, $change$'signup-direct:'||uid,direct_points,$change$);
  revised := replace(revised, receipt_amount, 'amount=direct_points,receipt=payment');
  EXECUTE revised;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
