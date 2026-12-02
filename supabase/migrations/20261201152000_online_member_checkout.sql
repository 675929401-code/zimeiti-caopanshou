BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.member_upgrade_offer_settings
  ADD COLUMN profile_online_checkout boolean NOT NULL DEFAULT true,
  ADD COLUMN popup_online_checkout boolean NOT NULL DEFAULT false,
  ALTER COLUMN popup_price_cents DROP NOT NULL;

UPDATE public.member_upgrade_offer_settings
SET revision = revision + 1, show_on_trial_exhaustion = true, popup_profile_key = 'formal_member',
    popup_price_cents = 398000, popup_online_checkout = true, popup_headline = '体验积分已用完', popup_blurb = '成为正式会员可享受更佳体验。',
    updated_at = clock_timestamp()
WHERE singleton AND revision = 1 AND updated_by IS NULL AND popup_profile_key = 'super_vip' AND popup_price_cents = 398000;

ALTER TABLE public.payment_orders
  ADD COLUMN membership_snapshot jsonb,
  ADD COLUMN membership_assignment_id uuid REFERENCES public.member_package_assignments(id),
  ADD COLUMN membership_review_code text,
  ADD CONSTRAINT payment_membership_fields_only CHECK (
    type = 'membership' OR (membership_snapshot IS NULL AND membership_assignment_id IS NULL AND membership_review_code IS NULL)
  );
CREATE INDEX payment_membership_open_idx ON public.payment_orders(user_id, created_at DESC)
WHERE type = 'membership' AND status = 'pending';

CREATE FUNCTION public.can_purchase_member_package(p_user_id text, p_profile_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT FROM public.users u
    LEFT JOIN LATERAL (
      SELECT pa.profile_key FROM public.member_package_assignments pa
      WHERE pa.user_id = u.id AND pa.membership_status = 'active'
      ORDER BY pa.created_at DESC, pa.id DESC LIMIT 1
    ) current_package ON true
    WHERE u.id = p_user_id AND u.role <> 'admin' AND coalesce(u.is_active, true)
      AND coalesce(u.status, 'active') = 'active'
      AND (
        coalesce(u.member_status, 'inactive') <> 'active' OR
        (u.member_expires_at IS NOT NULL AND u.member_expires_at <= statement_timestamp()) OR
        (p_profile_key = 'super_vip' AND current_package.profile_key IS DISTINCT FROM 'super_vip')
      )
  )
$$;

DO $$
DECLARE
  definition text;
  updated text;
BEGIN
  SELECT pg_get_functiondef('public.claim_payment_order_creation_atomic(uuid,text,text,text,text,numeric,integer,text,text,timestamptz,text,integer)'::regprocedure) INTO STRICT definition;
  updated := replace(definition, $from$v_type NOT IN ('credits', 'cash')$from$, $to$v_type NOT IN ('credits', 'cash', 'membership')$to$);
  IF updated = definition THEN RAISE EXCEPTION 'PAYMENT_CREATION_BASELINE_CHANGED'; END IF;
  definition := replace(updated, $from$v_type = 'cash' AND p_credits_amount IS NOT NULL$from$, $to$v_type IN ('cash','membership') AND p_credits_amount IS NOT NULL$to$);
  IF updated = definition THEN RAISE EXCEPTION 'PAYMENT_CREATION_AMOUNT_BASELINE_CHANGED'; END IF;
  EXECUTE definition;
END $$;

CREATE FUNCTION public.claim_member_checkout_atomic(
  p_user_id uuid, p_key text, p_fingerprint text, p_trade_id text, p_amount numeric,
  p_method text, p_provider text, p_expiry timestamptz, p_lease_owner text,
  p_surface text, p_revision integer, p_profile_key text, p_profile_version integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  offer public.member_upgrade_offer_settings%ROWTYPE;
  profile public.member_permission_profiles%ROWTYPE;
  existing public.payment_orders%ROWTYPE;
  claim jsonb;
  snapshot jsonb;
  approver text;
  intended_key text;
  intended_price integer;
BEGIN
  IF p_method NOT IN ('wechat','wxpay','wechat_epay') OR p_surface NOT IN ('profile','trial_exhausted') THEN
    RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_METHOD_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('member-checkout:' || p_user_id::text, 1102026));
  SELECT * INTO existing FROM public.payment_orders WHERE user_id = p_user_id AND client_idempotency_key = p_key;
  IF FOUND THEN
    IF existing.type <> 'membership' OR existing.membership_snapshot IS NULL
       OR existing.membership_snapshot ->> 'profile_key' IS DISTINCT FROM p_profile_key
       OR (existing.membership_snapshot ->> 'profile_version')::integer IS DISTINCT FROM p_profile_version
       OR (existing.membership_snapshot ->> 'offer_revision')::integer IS DISTINCT FROM p_revision THEN
      RAISE EXCEPTION 'PAYMENT_CREATE_IDEMPOTENCY_CONFLICT' USING ERRCODE = '23505';
    END IF;
    claim := public.claim_payment_order_creation_atomic(p_user_id,p_key,p_fingerprint,p_trade_id,'membership',p_amount,NULL,p_method,p_provider,p_expiry,p_lease_owner,90);
    RETURN claim;
  END IF;

  IF EXISTS (SELECT FROM public.payment_orders WHERE user_id = p_user_id AND type = 'membership' AND status = 'pending') THEN
    RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_PENDING' USING ERRCODE = '23505';
  END IF;
  SELECT * INTO offer FROM public.member_upgrade_offer_settings WHERE singleton FOR SHARE;
  IF NOT FOUND OR offer.revision IS DISTINCT FROM p_revision OR
     (p_surface = 'profile' AND (NOT offer.show_in_profile OR NOT offer.profile_online_checkout)) OR
     (p_surface = 'trial_exhausted' AND (NOT offer.show_on_trial_exhaustion OR NOT offer.popup_online_checkout OR NOT EXISTS (
       SELECT FROM public.users u WHERE u.id = p_user_id::text AND u.member_status = 'trial'
         AND u.credits <= 0 AND (u.member_expires_at IS NULL OR u.member_expires_at > clock_timestamp())
     ))) THEN
    RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_OFFER_CHANGED' USING ERRCODE = '22023';
  END IF;
  intended_key := CASE WHEN p_surface = 'profile' THEN offer.profile_key ELSE offer.popup_profile_key END;
  intended_price := CASE WHEN p_surface = 'profile' THEN offer.price_cents ELSE offer.popup_price_cents END;
  SELECT * INTO profile FROM public.member_permission_profiles
  WHERE profile_key = intended_key AND version = p_profile_version AND is_active AND is_selectable AND membership_status = 'active'
    AND profile_key <> 'internal_full' FOR SHARE;
  IF NOT FOUND OR intended_key IS DISTINCT FROM p_profile_key OR intended_price / 100.0 IS DISTINCT FROM p_amount THEN
    RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_OFFER_CHANGED' USING ERRCODE = '22023';
  END IF;
  IF NOT public.can_purchase_member_package(p_user_id::text, p_profile_key) THEN
    RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_NOT_ELIGIBLE' USING ERRCODE = '22023';
  END IF;

  SELECT u.id INTO approver FROM public.users u JOIN public.admin_access_profiles a ON a.user_id = u.id
  WHERE u.role = 'admin' AND coalesce(u.is_active, true) AND coalesce(u.status, 'active') = 'active'
    AND a.is_active AND a.admin_level = 'super_admin'
  ORDER BY u.created_at, u.id LIMIT 1;
  IF approver IS NULL THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_AUTHORITY_UNAVAILABLE'; END IF;

  snapshot := jsonb_build_object('profile_key', profile.profile_key, 'profile_version', profile.version,
    'offer_revision', p_revision, 'name', profile.name, 'duration_days', profile.duration_days,
    'points', profile.credits, 'cash_amount', profile.cash_amount, 'feature_keys', profile.feature_navigation_keys,
    'agent_keys', profile.agent_navigation_keys, 'price_cents', intended_price, 'approved_by', approver);
  claim := public.claim_payment_order_creation_atomic(p_user_id,p_key,p_fingerprint,p_trade_id,'membership',p_amount,NULL,p_method,p_provider,p_expiry,p_lease_owner,90);
  UPDATE public.payment_orders SET membership_snapshot = snapshot WHERE user_id = p_user_id AND trade_order_id = p_trade_id AND type = 'membership';
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBERSHIP_CHECKOUT_SNAPSHOT_WRITE_FAILED'; END IF;
  RETURN claim;
END
$$;

CREATE FUNCTION public.apply_member_checkout_payment(
  p_order_id text, p_provider text, p_provider_order_id text, p_transaction_id text, p_amount numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  order_row public.payment_orders%ROWTYPE;
  snapshot jsonb;
  assigned jsonb;
  assignment_id uuid;
  member_revision integer;
  actor text;
  review_code text;
  failure_state text;
BEGIN
  SELECT * INTO STRICT order_row FROM public.payment_orders WHERE id = p_order_id AND type = 'membership' FOR UPDATE;
  snapshot := order_row.membership_snapshot;
  IF snapshot IS NULL OR order_row.provider_request_started_at IS NULL
     OR (snapshot ->> 'price_cents')::numeric / 100 IS DISTINCT FROM p_amount THEN
    RAISE EXCEPTION 'MEMBERSHIP_PAYMENT_SNAPSHOT_INVALID';
  END IF;
  IF order_row.provider_confirmed_at IS NOT NULL THEN
    IF order_row.provider_trade_order_id IS DISTINCT FROM p_provider_order_id
       OR order_row.provider_transaction_id IS DISTINCT FROM p_transaction_id
       OR order_row.provider_paid_amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'PAYMENT_PAID_EVIDENCE_MISMATCH' USING ERRCODE = '22023';
    END IF;
    IF order_row.status = 'paid' AND order_row.membership_assignment_id IS NOT NULL THEN
      RETURN jsonb_build_object('success',true,'already_fulfilled',true,'status','paid',
        'trade_order_id',order_row.trade_order_id,'membership_assignment_id',order_row.membership_assignment_id);
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('member-package:' || order_row.user_id::text, 1102026));
  PERFORM 1 FROM public.users WHERE id = order_row.user_id::text FOR UPDATE;
  IF NOT public.can_purchase_member_package(order_row.user_id::text, snapshot ->> 'profile_key') THEN
    review_code := 'MEMBERSHIP_ACCOUNT_CHANGED';
  ELSE
    actor := snapshot ->> 'approved_by';
    IF NOT EXISTS (
      SELECT FROM public.users u JOIN public.admin_access_profiles a ON a.user_id = u.id
      WHERE u.id = actor AND u.role = 'admin' AND coalesce(u.is_active,true)
        AND coalesce(u.status,'active') = 'active' AND a.is_active AND a.admin_level = 'super_admin'
    ) THEN
      SELECT u.id INTO actor FROM public.users u JOIN public.admin_access_profiles a ON a.user_id = u.id
      WHERE u.role = 'admin' AND coalesce(u.is_active,true) AND coalesce(u.status,'active') = 'active'
        AND a.is_active AND a.admin_level = 'super_admin'
      ORDER BY u.created_at, u.id LIMIT 1;
    END IF;
    IF actor IS NULL THEN
      review_code := 'MEMBERSHIP_AUTHORITY_UNAVAILABLE';
    ELSE
      BEGIN
        SELECT revision INTO member_revision FROM public.member_permission_assignments WHERE user_id = order_row.user_id::text;
        assigned := public.assign_member_package_atomic(
          actor, order_row.user_id::text, NULL, NULL, NULL, snapshot ->> 'name',
          'active', (snapshot ->> 'duration_days')::integer, (snapshot ->> 'points')::numeric, (snapshot ->> 'cash_amount')::numeric,
          snapshot -> 'feature_keys', snapshot -> 'agent_keys', coalesce(member_revision,0),
          'online-membership:' || order_row.trade_order_id, '微信支付会员订单 ' || order_row.trade_order_id
        );
        IF NOT coalesce((assigned ->> 'success')::boolean,false) OR nullif(assigned ->> 'assignment_id','') IS NULL THEN
          RAISE EXCEPTION 'MEMBERSHIP_ASSIGNMENT_NOT_COMMITTED';
        END IF;
        assignment_id := (assigned ->> 'assignment_id')::uuid;
        UPDATE public.member_package_assignments SET profile_key = snapshot ->> 'profile_key',
          profile_version = (snapshot ->> 'profile_version')::integer
        WHERE id = assignment_id AND user_id = order_row.user_id::text;
        IF NOT FOUND THEN RAISE EXCEPTION 'MEMBERSHIP_ASSIGNMENT_ID_MISMATCH'; END IF;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;
        IF failure_state IN ('40001','40P01','55P03') THEN RAISE; END IF;
        assignment_id := NULL;
        review_code := 'MEMBERSHIP_BENEFITS_REVIEW';
      END;
    END IF;
  END IF;
  UPDATE public.payment_orders SET
    status = CASE WHEN assignment_id IS NOT NULL THEN 'paid' ELSE status END,
    paid_at = CASE WHEN assignment_id IS NOT NULL THEN coalesce(paid_at, clock_timestamp()) ELSE paid_at END,
    provider_trade_order_id = p_provider_order_id,
    provider_transaction_id = p_transaction_id,
    provider_paid_amount = p_amount,
    provider_confirmed_at = coalesce(provider_confirmed_at,clock_timestamp()),
    membership_assignment_id = assignment_id,
    membership_review_code = review_code
  WHERE id = p_order_id;
  RETURN jsonb_build_object('success',true,'already_fulfilled',false,
    'status',CASE WHEN assignment_id IS NOT NULL THEN 'paid' ELSE 'reconciliation_required' END,
    'trade_order_id',order_row.trade_order_id,'membership_assignment_id',assignment_id,'review_code',review_code);
END
$$;

DO $$
DECLARE
  definition text;
  revised text;
  fulfillment_owner name;
BEGIN
  SELECT pg_get_functiondef(oid), pg_get_userbyid(proowner) INTO STRICT definition, fulfillment_owner FROM pg_proc
  WHERE oid='public.fulfill_payment_order_with_evidence_atomic(text,text,text,text,numeric)'::regprocedure;
  revised := replace(definition, $from$  IF v_order.type = 'credits' THEN$from$,
    $to$  IF v_order.type = 'membership' THEN
    RETURN public.apply_member_checkout_payment(v_order.id, v_provider, v_provider_trade_order_id, v_provider_transaction_id, v_paid_amount);
  END IF;

  IF v_order.type = 'credits' THEN$to$);
  IF revised = definition THEN RAISE EXCEPTION 'PAYMENT_FULFILLMENT_BASELINE_CHANGED'; END IF;
  REVOKE ALL ON FUNCTION public.apply_member_checkout_payment(text,text,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.apply_member_checkout_payment(text,text,text,text,numeric) TO %I',fulfillment_owner);
  EXECUTE revised;
END $$;
REVOKE ALL ON FUNCTION public.can_purchase_member_package(text,text),
  public.claim_member_checkout_atomic(uuid,text,text,text,numeric,text,text,timestamptz,text,text,integer,text,integer)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.can_purchase_member_package(text,text),
  public.claim_member_checkout_atomic(uuid,text,text,text,numeric,text,text,timestamptz,text,text,integer,text,integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
