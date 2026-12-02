BEGIN;
SET LOCAL lock_timeout = '10s';

-- Use the registration ledger's owner for its narrow qualification read. A
-- role which manages invitation tables need not be able to read that ledger.
CREATE FUNCTION public.invited_registration_reward_qualified(p_user_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.registration_reward_outcomes
    WHERE user_id = p_user_id AND kind = 'invited' AND state IN ('reserved', 'sent')
  )
$$;

DO $$
DECLARE
  ledger_owner name;
  settlement_owner name;
  definition text;
  revised text;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO STRICT ledger_owner
  FROM pg_class WHERE oid = 'public.registration_reward_outcomes'::regclass;
  SELECT pg_get_userbyid(proowner), pg_get_functiondef(oid) INTO STRICT settlement_owner, definition
  FROM pg_proc WHERE oid = 'public.settle_invitation_milestones(text)'::regprocedure;
  REVOKE ALL ON FUNCTION public.invited_registration_reward_qualified(text) FROM PUBLIC, anon, authenticated, service_role;
  EXECUTE format('ALTER FUNCTION public.invited_registration_reward_qualified(text) OWNER TO %I', ledger_owner);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.invited_registration_reward_qualified(text) TO %I', settlement_owner);
  revised := replace(definition, $old$NOT EXISTS (
      SELECT 1 FROM public.registration_reward_outcomes
      WHERE user_id = attribution.invitee_id::text AND kind = 'invited' AND state IN ('reserved', 'sent')
    )$old$, 'NOT public.invited_registration_reward_qualified(attribution.invitee_id::text)');
  IF revised = definition THEN RAISE EXCEPTION 'Invitation qualification wiring changed'; END IF;
  EXECUTE revised;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
