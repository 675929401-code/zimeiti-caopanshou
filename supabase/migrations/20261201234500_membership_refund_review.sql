BEGIN;
SET LOCAL lock_timeout = '10s';

-- A checkout records the invitation grant it actually triggered. A null check
-- timestamp identifies orders settled before capture was introduced.
ALTER TABLE public.payment_orders
  ADD COLUMN membership_reward_checked_at timestamptz,
  ADD COLUMN membership_activation_reward_id uuid;

CREATE FUNCTION public.capture_membership_order_reward() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.membership_reward_checked_at := clock_timestamp();
  SELECT g.id INTO NEW.membership_activation_reward_id
  FROM public.member_first_formal_observations f
  JOIN public.invitation_records i ON i.invitee_id::text = f.user_id AND i.invited_at <= f.first_formal_at
  JOIN public.invitation_reward_grants g ON g.invitation_record_id = i.id
    AND g.reward_stage = 'activation' AND g.recipient_user_id = i.inviter_id
  WHERE f.user_id = NEW.user_id::text AND f.first_formal_at = statement_timestamp()
    AND i.activation_reference = 'member-package:' || NEW.membership_assignment_id::text
  LIMIT 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_membership_order_reward
BEFORE UPDATE OF membership_assignment_id ON public.payment_orders
FOR EACH ROW WHEN (NEW.type = 'membership' AND OLD.membership_assignment_id IS NULL AND NEW.membership_assignment_id IS NOT NULL)
EXECUTE FUNCTION public.capture_membership_order_reward();

CREATE TABLE public.membership_refund_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL REFERENCES public.payment_orders(id),
  actor_id text NOT NULL,
  previous_id uuid REFERENCES public.membership_refund_reviews(id),
  request_key text NOT NULL,
  decision jsonb NOT NULL,
  evidence_snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (actor_id, request_key)
);
CREATE INDEX membership_refund_reviews_order_idx ON public.membership_refund_reviews(order_id, created_at DESC, id DESC);
ALTER TABLE public.membership_refund_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.membership_refund_reviews FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.read_membership_refund_review(p_trade_order_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'orderId', o.trade_order_id, 'amount', o.amount, 'provider', o.payment_provider,
    'paymentStatus', o.status, 'paymentConfirmedAt', o.provider_confirmed_at,
    'paymentVerified', (o.provider_confirmed_at IS NOT NULL AND o.provider_trade_order_id = o.trade_order_id
      AND nullif(o.provider_transaction_id, '') IS NOT NULL AND o.provider_paid_amount = o.amount) IS TRUE,
    'member', jsonb_build_object('name', coalesce(nullif(u.display_name, ''), u.username), 'status', u.member_status,
      'currentPermissionRevision', p.revision,
      'hasLaterPackage', EXISTS (
        SELECT 1 FROM public.member_package_assignments later
        WHERE later.user_id = a.user_id AND (later.created_at, later.id) > (a.created_at, a.id)
      )),
    'package', CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', a.id, 'name', a.package_name, 'version', a.profile_version, 'expiresAt', a.member_expires_at,
      'permissionRevision', a.permission_revision, 'featureCount', jsonb_array_length(a.feature_navigation_keys),
      'agentCount', jsonb_array_length(a.agent_navigation_keys), 'points', a.credits, 'cash', a.cash_amount,
      'pointsReceipt', CASE WHEN cw.id IS NOT NULL AND cl.operation_id IS NOT NULL THEN cw.id::text END,
      'cashReceipt', CASE WHEN mw.id IS NOT NULL AND ml.operation_id IS NOT NULL THEN mw.id::text END
    ) END,
    'invitation', jsonb_build_object(
      'linkState', CASE WHEN g.id IS NOT NULL THEN 'linked'
        WHEN o.membership_activation_reward_id IS NOT NULL OR
          (o.membership_reward_checked_at IS NULL AND a.id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.invitation_records i
            WHERE i.invitee_id::text = a.user_id AND i.invited_at <= a.created_at
          )) THEN 'unverified'
        ELSE 'not_applicable' END,
      'inviter', CASE WHEN g.id IS NOT NULL THEN coalesce(nullif(referrer.display_name, ''), referrer.username) END,
      'grantId', g.id, 'status', g.status, 'points', g.credits, 'cash', g.cash_amount,
      'pointsReceipt', CASE WHEN rw.id IS NOT NULL AND rl.operation_id IS NOT NULL THEN rw.id::text END,
      'cashReceipt', CASE WHEN gw.id IS NOT NULL AND gl.operation_id IS NOT NULL THEN gw.id::text END),
    'reviews', coalesce(review.history, '[]'::jsonb)
  )
  FROM public.payment_orders o
  LEFT JOIN public.users u ON u.id = o.user_id::text
  LEFT JOIN public.member_package_assignments a ON a.id = o.membership_assignment_id AND a.user_id = o.user_id::text
  LEFT JOIN public.member_permission_assignments p ON p.user_id = o.user_id::text
  LEFT JOIN public.invitation_reward_grants g ON g.id = o.membership_activation_reward_id AND g.reward_stage = 'activation'
    AND EXISTS (SELECT 1 FROM public.invitation_records i WHERE i.id = g.invitation_record_id
      AND i.invitee_id::text = o.user_id::text AND i.inviter_id = g.recipient_user_id)
  LEFT JOIN public.users referrer ON referrer.id = g.recipient_user_id::text
  LEFT JOIN public.wallet_operations cw ON cw.id = a.credit_operation_id AND cw.user_id = a.user_id
    AND cw.wallet = 'credits' AND cw.status = 'completed' AND cw.delta = a.credits
  LEFT JOIN public.wallet_ledger_entries cl ON cl.operation_id = cw.id AND cl.user_id = cw.user_id AND cl.delta = cw.delta AND cl.wallet = cw.wallet
  LEFT JOIN public.wallet_operations mw ON mw.id = a.cash_operation_id AND mw.user_id = a.user_id
    AND mw.wallet = 'cash' AND mw.status = 'completed' AND mw.delta = a.cash_amount
  LEFT JOIN public.wallet_ledger_entries ml ON ml.operation_id = mw.id AND ml.user_id = mw.user_id AND ml.delta = mw.delta AND ml.wallet = mw.wallet
  LEFT JOIN public.wallet_operations rw ON rw.id = g.credit_operation_id AND rw.user_id = g.recipient_user_id::text
    AND rw.wallet = 'credits' AND rw.status = 'completed' AND rw.delta = g.credits
  LEFT JOIN public.wallet_ledger_entries rl ON rl.operation_id = rw.id AND rl.user_id = rw.user_id AND rl.delta = rw.delta AND rl.wallet = rw.wallet
  LEFT JOIN public.wallet_operations gw ON gw.id = g.cash_operation_id AND gw.user_id = g.recipient_user_id::text
    AND gw.wallet = 'cash' AND gw.status = 'completed' AND gw.delta = g.cash_amount
  LEFT JOIN public.wallet_ledger_entries gl ON gl.operation_id = gw.id AND gl.user_id = gw.user_id AND gl.delta = gw.delta AND gl.wallet = gw.wallet
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id', h.id, 'decision', h.decision, 'createdAt', h.created_at,
      'actor', coalesce(nullif(operator.display_name, ''), operator.username, '管理员'))
      ORDER BY h.created_at DESC, h.id DESC) AS history
    FROM (SELECT id, actor_id, decision, created_at FROM public.membership_refund_reviews
      WHERE order_id = o.id ORDER BY created_at DESC, id DESC LIMIT 10) h
    LEFT JOIN public.users operator ON operator.id = h.actor_id
  ) review ON true
  WHERE o.trade_order_id = p_trade_order_id AND o.type = 'membership'
$$;

CREATE FUNCTION public.record_membership_refund_review(
  p_trade_order_id text, p_actor_id text, p_request_key text,
  p_previous_id uuid, p_decision jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  order_row public.payment_orders%ROWTYPE;
  previous uuid;
  original public.membership_refund_reviews%ROWTYPE;
  evidence jsonb;
  result_id uuid;
  disposition text := p_decision ->> 'channel';
  amount numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor_id AND role = 'admin'
    AND coalesce(is_active, true) AND coalesce(status, 'active') = 'active') THEN
    RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_FORBIDDEN';
  END IF;

  IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
    OR disposition IS NULL OR disposition NOT IN ('pending', 'refunded', 'rejected', 'chargeback')
    OR NOT coalesce(p_decision ->> 'rights' IN ('keep','follow_up','handled'), false)
    OR NOT coalesce(p_decision ->> 'wallet' IN ('keep','follow_up','handled'), false)
    OR NOT coalesce(p_decision ->> 'invitation' IN ('keep','follow_up','handled'), false)
    OR char_length(btrim(coalesce(p_decision ->> 'note', ''))) NOT BETWEEN 4 AND 500
    OR char_length(btrim(coalesce(p_decision ->> 'reference', ''))) > 120
    OR (disposition <> 'pending' AND nullif(btrim(p_decision ->> 'reference'), '') IS NULL) THEN
    RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_INPUT';
  END IF;
  IF disposition IN ('refunded','chargeback') THEN
    IF NOT coalesce(p_decision ->> 'amount' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', false) THEN
      RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_AMOUNT';
    END IF;
    amount := (p_decision ->> 'amount')::numeric;
  ELSIF p_decision ->> 'amount' IS NOT NULL THEN
    RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_AMOUNT';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('membership-refund-review:' || p_actor_id || ':' || p_request_key, 1102026));
  SELECT * INTO order_row FROM public.payment_orders
  WHERE trade_order_id = p_trade_order_id AND type = 'membership' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_NOT_FOUND'; END IF;

  SELECT * INTO original FROM public.membership_refund_reviews
  WHERE actor_id = p_actor_id AND request_key = p_request_key;
  IF FOUND THEN
    IF original.order_id <> order_row.id OR original.previous_id IS DISTINCT FROM p_previous_id OR original.decision <> p_decision THEN
      RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_CONFLICT';
    END IF;
    RETURN jsonb_build_object('id', original.id, 'replayed', true);
  END IF;

  SELECT id INTO previous FROM public.membership_refund_reviews
  WHERE order_id = order_row.id ORDER BY created_at DESC, id DESC LIMIT 1;
  IF previous IS DISTINCT FROM p_previous_id THEN RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_STALE'; END IF;
  IF amount IS NOT NULL AND (amount <= 0 OR amount > order_row.amount) THEN
    RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_AMOUNT';
  END IF;

  evidence := public.read_membership_refund_review(p_trade_order_id) - 'reviews';
  IF NOT coalesce((evidence ->> 'paymentVerified')::boolean, false) THEN
    RAISE EXCEPTION 'MEMBERSHIP_REFUND_REVIEW_PAYMENT_REQUIRED';
  END IF;

  INSERT INTO public.membership_refund_reviews(order_id, actor_id, previous_id, request_key, decision, evidence_snapshot)
  VALUES (order_row.id, p_actor_id, previous, p_request_key, p_decision, evidence)
  RETURNING id INTO result_id;
  RETURN jsonb_build_object('id', result_id, 'replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.capture_membership_order_reward(),
  public.read_membership_refund_review(text),
  public.record_membership_refund_review(text,text,text,uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_membership_refund_review(text),
  public.record_membership_refund_review(text,text,text,uuid,jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
