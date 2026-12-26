BEGIN;
SET LOCAL lock_timeout = '10s';

-- Membership codes are stable even when the published template name changes.
-- Both the API quote and the atomic order claim use this function, in cents.
CREATE FUNCTION public.quote_member_package_checkout(p_user_id text, p_profile_key text, p_surface text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  offer public.member_upgrade_offer_settings%ROWTYPE;
  current_member public.users%ROWTYPE;
  current_package public.member_package_assignments%ROWTYPE;
  target public.member_permission_profiles%ROWTYPE;
  list_price integer;
  base_price integer;
  upgrade boolean := false;
  grant_points numeric;
  grant_cash numeric;
  reason text;
BEGIN
  SELECT * INTO offer FROM public.member_upgrade_offer_settings WHERE singleton;
  IF p_surface = 'trial_exhausted' AND p_profile_key = offer.popup_profile_key THEN
    list_price := offer.popup_price_cents;
  ELSIF p_surface = 'profile' THEN
    list_price := CASE
      WHEN p_profile_key = offer.profile_key THEN offer.price_cents
      WHEN p_profile_key = offer.additional_profile_key THEN offer.additional_price_cents
    END;
  END IF;
  IF list_price IS NULL OR NOT public.can_purchase_member_package(p_user_id, p_profile_key) THEN
    RETURN jsonb_build_object('payable_cents', NULL, 'reason', 'not_eligible');
  END IF;

  SELECT * INTO current_member FROM public.users WHERE id = p_user_id;
  SELECT * INTO target FROM public.member_permission_profiles
  WHERE profile_key = p_profile_key AND is_active AND is_selectable AND membership_status = 'active'
    AND profile_key <> 'internal_full'
  ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('payable_cents', NULL, 'reason', 'not_eligible');
  END IF;
  grant_points := target.credits;
  grant_cash := target.cash_amount;

  IF current_member.member_status = 'active'
     AND (current_member.member_expires_at IS NULL OR current_member.member_expires_at > statement_timestamp()) THEN
    SELECT * INTO current_package FROM public.member_package_assignments
    WHERE user_id = p_user_id AND membership_status = 'active'
    ORDER BY created_at DESC, id DESC LIMIT 1;

    IF p_surface IS DISTINCT FROM 'profile' OR p_profile_key IS DISTINCT FROM 'super_vip'
       OR current_package.profile_key IS DISTINCT FROM 'formal_member' THEN
      RETURN jsonb_build_object('payable_cents', NULL, 'reason', 'source_unknown');
    END IF;
    upgrade := true;
    base_price := CASE
      WHEN offer.profile_key = 'formal_member' THEN offer.price_cents
      WHEN offer.additional_profile_key = 'formal_member' THEN offer.additional_price_cents
    END;
    IF base_price IS NULL OR base_price <= 0 OR base_price >= list_price THEN
      reason := 'price_unavailable';
    ELSIF target.duration_days > 0 AND (
      current_member.member_expires_at IS NULL OR
      current_member.member_expires_at > statement_timestamp() + make_interval(days => target.duration_days)
    ) THEN
      reason := 'term_unavailable';
    END IF;
    grant_points := greatest(target.credits - current_package.credits, 0);
    grant_cash := greatest(target.cash_amount - current_package.cash_amount, 0);
  END IF;
  RETURN jsonb_build_object(
    'kind', CASE WHEN upgrade THEN 'upgrade' ELSE 'purchase' END,
    'list_cents', list_price,
    'payable_cents', CASE WHEN reason IS NULL THEN list_price - coalesce(base_price, 0) END,
    'credit_cents', base_price,
    'profile_version', target.version,
    'offer_revision', offer.revision,
    'source_status', current_member.member_status,
    'source_expires_at', current_member.member_expires_at,
    'permission_revision', coalesce((SELECT revision FROM public.member_permission_assignments WHERE user_id = p_user_id), 0),
    'source_assignment_id', CASE WHEN upgrade THEN current_package.id END,
    'grant_points', grant_points,
    'grant_cash', grant_cash,
    'reason', reason
  );
END
$$;

REVOKE ALL ON FUNCTION public.quote_member_package_checkout(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quote_member_package_checkout(text,text,text) TO service_role;

-- Preserve the existing idempotent order path and provider claim. Only new
-- orders reach the price check, under both the checkout and member locks.
DO $$
DECLARE
  definition text;
  revised text;
BEGIN
  SELECT pg_get_functiondef('public.claim_member_checkout_atomic(uuid,text,text,text,numeric,text,text,timestamptz,text,text,integer,text,integer)'::regprocedure)
    INTO STRICT definition;
  revised := replace(definition, '  intended_price integer;', '  intended_price integer;' || E'
  member_quote jsonb;');
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_QUOTE_DECLARATION_CHANGED'; END IF;
  definition := revised;

  revised := replace(definition,
    $old$  SELECT * INTO profile FROM public.member_permission_profiles$old$,
    $new$  PERFORM pg_advisory_xact_lock(hashtextextended('member-package:' || p_user_id::text, 1102026));
  PERFORM 1 FROM public.users WHERE id = p_user_id::text FOR UPDATE;
  member_quote := public.quote_member_package_checkout(p_user_id::text, p_profile_key, p_surface);
  intended_price := (member_quote ->> 'payable_cents')::integer;

  SELECT * INTO profile FROM public.member_permission_profiles$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_QUOTE_BASELINE_CHANGED'; END IF;
  definition := revised;
  revised := replace(definition,
    $old$IF NOT FOUND OR intended_key IS DISTINCT FROM p_profile_key OR intended_price / 100.0 IS DISTINCT FROM p_amount THEN$old$,
    $new$IF NOT FOUND OR intended_key IS DISTINCT FROM p_profile_key OR intended_price IS NULL
     OR intended_price NOT BETWEEN 1 AND 5000000
     OR (member_quote ->> 'profile_version')::integer IS DISTINCT FROM p_profile_version
     OR intended_price / 100.0 IS DISTINCT FROM p_amount THEN$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_PRICE_BASELINE_CHANGED'; END IF;
  definition := revised;
  revised := replace(definition,
    $old$'points', profile.credits, 'cash_amount', profile.cash_amount, 'feature_keys', profile.feature_navigation_keys,$old$,
    $new$'points', (member_quote ->> 'grant_points')::numeric, 'cash_amount', (member_quote ->> 'grant_cash')::numeric,
    'source_status', member_quote -> 'source_status', 'source_expires_at', member_quote -> 'source_expires_at',
    'permission_revision', member_quote -> 'permission_revision',
    'purchase_kind', member_quote ->> 'kind', 'upgrade_from_assignment_id', member_quote ->> 'source_assignment_id',
    'list_price_cents', (member_quote ->> 'list_cents')::integer, 'upgrade_credit_cents', (member_quote ->> 'credit_cents')::integer,
    'feature_keys', profile.feature_navigation_keys,$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_SNAPSHOT_BASELINE_CHANGED'; END IF;
  EXECUTE revised;
END $$;

-- An issued quote remains payable at its original amount. A changed member
-- assignment enters the existing paid-order reconciliation path.
DO $$
DECLARE
  definition text;
  revised text;
BEGIN
  SELECT pg_get_functiondef('public.apply_member_checkout_payment(text,text,text,text,numeric)'::regprocedure)
    INTO STRICT definition;
  revised := replace(definition,
    $old$  IF NOT public.can_purchase_member_package(order_row.user_id::text, snapshot ->> 'profile_key') THEN$old$,
    $new$  IF NOT public.can_purchase_member_package(order_row.user_id::text, snapshot ->> 'profile_key')
     OR (snapshot ? 'permission_revision' AND (
       (snapshot ->> 'permission_revision')::integer IS DISTINCT FROM coalesce((
         SELECT revision FROM public.member_permission_assignments WHERE user_id = order_row.user_id::text FOR UPDATE
       ), 0)
       OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = order_row.user_id::text
         AND u.member_status IS NOT DISTINCT FROM (snapshot ->> 'source_status')
         AND u.member_expires_at IS NOT DISTINCT FROM (snapshot ->> 'source_expires_at')::timestamptz)
     ))
     OR (snapshot ->> 'purchase_kind' = 'upgrade' AND NOT EXISTS (
       SELECT 1 FROM public.users u
       JOIN LATERAL (
         SELECT pa.id, pa.profile_key FROM public.member_package_assignments pa
         WHERE pa.user_id = u.id AND pa.membership_status = 'active'
         ORDER BY pa.created_at DESC, pa.id DESC LIMIT 1
       ) paid_source ON true
       WHERE u.id = order_row.user_id::text AND u.member_status = 'active'
         AND (u.member_expires_at IS NULL OR u.member_expires_at > statement_timestamp())
         AND paid_source.profile_key = 'formal_member'
         AND paid_source.id::text = snapshot ->> 'upgrade_from_assignment_id'
     )) THEN$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_FULFILLMENT_BASELINE_CHANGED'; END IF;
  EXECUTE revised;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
