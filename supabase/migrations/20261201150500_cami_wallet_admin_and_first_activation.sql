BEGIN;
SET LOCAL lock_timeout = '10s';

DO $migration$
DECLARE
  original text;
  revised text;
  wallet_actor_check constant text := $old$IF NOT FOUND OR v_user.role = 'admin' OR NOT coalesce(v_user.is_active, true)$old$;
  wallet_actor_replacement constant text := $new$IF NOT FOUND OR NOT coalesce(v_user.is_active, true)$new$;
  activation_check constant text := $old$  IF coalesce(v_card.duration_days, 0) < 0 THEN$old$;
  activation_replacement constant text := $new$  IF v_user.role = 'admin' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_ADMIN_WALLET_ONLY');
  END IF;
  IF coalesce(v_user.member_status, 'inactive') IN ('active', 'expired') OR EXISTS (
    SELECT 1 FROM public.member_first_formal_observations WHERE user_id = p_user_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED');
  END IF;

  IF coalesce(v_card.duration_days, 0) < 0 THEN$new$;
  duplicate_package_declaration constant text := $old$  v_current_package public.member_package_assignments%ROWTYPE;
$old$;
  duplicate_package_check constant text := $old$    SELECT * INTO v_current_package
    FROM public.member_package_assignments
    WHERE user_id = p_user_id AND membership_status = 'active'
    ORDER BY created_at DESC
    LIMIT 1;
    IF coalesce(v_user.member_status, 'inactive') = 'active'
       AND coalesce(v_card.duration_days, 0) = 0
       AND v_current_package.profile_key IS NOT DISTINCT FROM v_card.profile_key
       AND v_current_package.profile_version IS NOT DISTINCT FROM v_card.profile_version THEN
      RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_PACKAGE_ALREADY_ACTIVE');
    END IF;

$old$;
BEGIN
  SELECT pg_get_functiondef('public.redeem_cami_membership_atomic(text,text,text)'::regprocedure) INTO STRICT original;
  IF strpos(original, wallet_actor_check) = 0 OR strpos(original, activation_check) = 0
     OR strpos(original, duplicate_package_declaration) = 0 OR strpos(original, duplicate_package_check) = 0 THEN
    RAISE EXCEPTION 'CAMI_REDEEM_BASELINE_CHANGED';
  END IF;
  revised := replace(original, wallet_actor_check, wallet_actor_replacement);
  revised := replace(revised, activation_check, activation_replacement);
  revised := replace(revised, duplicate_package_declaration, '');
  revised := replace(revised, duplicate_package_check, '');
  EXECUTE revised;
END
$migration$;

COMMENT ON FUNCTION public.redeem_cami_membership_atomic(text,text,text)
IS 'Redeems wallet recharge cards for active accounts including admins, and membership cards for first-time member activation. Retains wallet and card receipt idempotency.';
NOTIFY pgrst, 'reload schema';
COMMIT;
