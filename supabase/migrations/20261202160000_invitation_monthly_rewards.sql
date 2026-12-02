BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.invitation_monthly_rewards (
  inviter_id text NOT NULL REFERENCES public.users(id),
  reward_month date NOT NULL CHECK (extract(day FROM reward_month) = 1),
  qualified_count integer NOT NULL CHECK (qualified_count > 0),
  credit_operation_id bigint NOT NULL UNIQUE REFERENCES public.wallet_operations(id),
  notification_id uuid,
  credited_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (inviter_id, reward_month)
);
ALTER TABLE public.invitation_monthly_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invitation_monthly_rewards FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.invitation_monthly_terms()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('threshold', 4, 'points', 2000)
$$;

CREATE FUNCTION public.invitation_monthly_qualifications(p_inviter_id text DEFAULT NULL)
RETURNS TABLE (inviter_id text, invitee_id text, invitation_id text)
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT DISTINCT ON (i.inviter_id, i.invitee_id) i.inviter_id::text, i.invitee_id::text, i.id::text
  FROM public.invitation_records i
  JOIN public.users recipient ON recipient.id = i.inviter_id::text AND recipient.is_active AND coalesce(recipient.status, 'active') = 'active'
  JOIN public.users member ON member.id = i.invitee_id::text AND member.is_active AND coalesce(member.status, 'active') = 'active'
    AND member.member_status = 'active' AND (member.member_expires_at IS NULL OR member.member_expires_at > statement_timestamp())
  JOIN public.member_first_formal_observations formal ON formal.user_id = i.invitee_id::text AND formal.first_formal_at >= i.invited_at
  WHERE (p_inviter_id IS NULL OR i.inviter_id::text = p_inviter_id)
    AND i.inviter_id <> i.invitee_id
    AND i.risk_status IN ('clear', 'cleared')
    AND NOT i.reward_network_blocked
    AND NOT (coalesce(i.risk_reasons, '[]'::jsonb) ?| ARRAY['SAME_IP_AS_INVITER','SAME_IP_RECENT','SAME_NETWORK_REWARD_REUSED'])
    AND (public.invited_registration_reward_qualified(i.invitee_id::text)
      -- Legacy conversions with a delivered activation reward already carry a verified receipt.
      OR (NOT i.auto_milestone_rewards AND EXISTS (
        SELECT 1 FROM public.invitation_reward_grants grant_row
        WHERE grant_row.invitation_record_id = i.id AND grant_row.recipient_user_id = i.inviter_id
          AND grant_row.reward_stage = 'activation' AND grant_row.status = 'sent'
      ))
    )
  ORDER BY i.inviter_id, i.invitee_id, i.invited_at, i.id
$$;

CREATE FUNCTION public.read_invitation_monthly_reward(p_inviter_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH period AS (SELECT date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date AS month)
  SELECT public.invitation_monthly_terms() || jsonb_build_object(
    'month', to_char(period.month, 'YYYY-MM'),
    'qualifiedCount', count(q.invitation_id),
    'qualifiedInvitationIds', coalesce(jsonb_agg(q.invitation_id) FILTER (WHERE q.invitation_id IS NOT NULL), '[]'::jsonb),
    'creditedAt', received.credited_at
  )
  FROM period
  LEFT JOIN public.invitation_monthly_rewards received ON received.inviter_id = p_inviter_id AND received.reward_month = period.month
  LEFT JOIN LATERAL public.invitation_monthly_qualifications(p_inviter_id) q ON p_inviter_id IS NOT NULL
  GROUP BY period.month, received.credited_at
$$;

CREATE FUNCTION public.settle_invitation_monthly_rewards()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  period date := date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  terms jsonb := public.invitation_monthly_terms();
  threshold integer := (terms ->> 'threshold')::integer;
  points integer := (terms ->> 'points')::integer;
  candidate record;
  request_key text;
  title constant text := '邀请月度奖励已到账';
  wallet jsonb;
  delivery jsonb;
  credited integer := 0;
  failed integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(817912151, 411) THEN
    RETURN jsonb_build_object('credited', 0, 'failed', 0, 'busy', true);
  END IF;
  FOR candidate IN
    SELECT q.inviter_id, count(*)::integer AS qualified_count
    FROM public.invitation_monthly_qualifications() q
    WHERE NOT EXISTS (
      SELECT 1 FROM public.invitation_monthly_rewards receipt
      WHERE receipt.inviter_id = q.inviter_id AND receipt.reward_month = period
    )
    GROUP BY q.inviter_id
    HAVING count(*) >= threshold
    ORDER BY q.inviter_id
  LOOP
    BEGIN
      request_key := 'invitation-monthly:' || to_char(period, 'YYYY-MM') || ':' || candidate.inviter_id;
      wallet := public.apply_wallet_operation_atomic(candidate.inviter_id, 'credit_topup', request_key, points,
        title, jsonb_build_object('source', 'invitation_reward', 'stage', 'monthly', 'month', period, 'qualified_count', candidate.qualified_count));
      IF (wallet ->> 'success')::boolean IS DISTINCT FROM true OR nullif(wallet ->> 'operation_id', '') IS NULL THEN
        RAISE EXCEPTION 'INVITATION_MONTHLY_WALLET_FAILED';
      END IF;
      delivery := public.enqueue_user_notification_once(candidate.inviter_id, 'invitation_reward', title,
        format('%s 年 %s 月的邀请奖励已发放，%s 积分已计入你的余额。', extract(year FROM period)::integer, extract(month FROM period)::integer, points),
        NULL, jsonb_build_object('dedupe_key', request_key, 'source', 'invitation_reward', 'stage', 'monthly', 'month', period));
      IF (delivery ->> 'success')::boolean IS DISTINCT FROM true OR nullif(delivery ->> 'notification_id', '') IS NULL THEN
        RAISE EXCEPTION 'INVITATION_MONTHLY_NOTIFICATION_FAILED';
      END IF;
      INSERT INTO public.invitation_monthly_rewards(inviter_id, reward_month, qualified_count, credit_operation_id, notification_id)
      VALUES (candidate.inviter_id, period, candidate.qualified_count, (wallet ->> 'operation_id')::bigint, (delivery ->> 'notification_id')::uuid);
      credited := credited + 1;
    EXCEPTION WHEN OTHERS THEN
      failed := failed + 1;
    END;
  END LOOP;
  RETURN jsonb_build_object('credited', credited, 'failed', failed, 'busy', false);
END;
$$;

REVOKE ALL ON FUNCTION public.invitation_monthly_terms(), public.invitation_monthly_qualifications(text),
  public.read_invitation_monthly_reward(text), public.settle_invitation_monthly_rewards() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_invitation_monthly_reward(text), public.settle_invitation_monthly_rewards() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
