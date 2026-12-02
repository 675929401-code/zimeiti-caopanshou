BEGIN;
SET LOCAL lock_timeout = '10s';

-- A new policy applies to new attributions. Historical drafts and recorded payments retain their terms.
ALTER TABLE public.invitation_records ADD COLUMN auto_milestone_rewards boolean NOT NULL DEFAULT false;
ALTER TABLE public.invitation_records ALTER COLUMN auto_milestone_rewards SET DEFAULT true;

CREATE FUNCTION public.invitation_milestone_amounts()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('registration', 2000, 'activation', 5000)
$$;

CREATE FUNCTION public.settle_invitation_milestones(p_record_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  attribution public.invitation_records%ROWTYPE;
  grant_row public.invitation_reward_grants%ROWTYPE;
  formal_at timestamptz;
  amounts jsonb := public.invitation_milestone_amounts();
  amount numeric;
  title text;
  wallet jsonb;
  delivery jsonb;
BEGIN
  SELECT * INTO attribution FROM public.invitation_records WHERE id = p_record_id FOR UPDATE;
  IF NOT FOUND OR NOT attribution.auto_milestone_rewards THEN RETURN; END IF;

  SELECT first_formal_at INTO formal_at FROM public.member_first_formal_observations
  WHERE user_id = attribution.invitee_id::text AND first_formal_at >= attribution.invited_at;
  IF formal_at IS NOT NULL THEN
    UPDATE public.invitation_records
    SET invitee_activated = true, activated_at = coalesce(activated_at, formal_at)
    WHERE id = p_record_id AND NOT invitee_activated;
    UPDATE public.invitation_reward_grants SET eligibility_at = formal_at
    WHERE invitation_record_id = p_record_id AND reward_stage = 'activation' AND eligibility_at IS NULL;
  END IF;

  IF attribution.risk_status NOT IN ('clear', 'cleared')
    OR NOT EXISTS (
      SELECT 1 FROM public.registration_reward_outcomes
      WHERE user_id = attribution.invitee_id::text AND kind = 'invited' AND state IN ('reserved', 'sent')
    )
  THEN RETURN; END IF;

  FOR grant_row IN
    SELECT * FROM public.invitation_reward_grants
    WHERE invitation_record_id = p_record_id AND recipient_user_id = attribution.inviter_id
      AND reward_stage IN ('registration', 'activation') AND status = 'pending'
      AND (reward_stage = 'registration' OR formal_at IS NOT NULL)
    ORDER BY CASE reward_stage WHEN 'registration' THEN 0 ELSE 1 END
    FOR UPDATE
  LOOP
    amount := (amounts ->> grant_row.reward_stage)::numeric;
    title := CASE grant_row.reward_stage WHEN 'registration' THEN '邀请注册奖励已到账' ELSE '正式会员邀请奖励已到账' END;
    wallet := public.apply_wallet_operation_atomic(
      attribution.inviter_id::text, 'credit_topup',
      'invitation-reward:' || grant_row.id::text || ':credits', amount, title,
      jsonb_build_object('source','invitation_reward','grant_id',grant_row.id,'stage',grant_row.reward_stage,'recipient_role','inviter')
    );
    IF coalesce((wallet ->> 'success')::boolean, false) IS NOT TRUE OR nullif(wallet ->> 'operation_id', '') IS NULL
    THEN RAISE EXCEPTION 'INVITATION_MILESTONE_WALLET_FAILED'; END IF;
    delivery := public.enqueue_user_notification_once(
      attribution.inviter_id::text, 'invitation_reward', title,
      format('你邀请的好友%s，%s 积分已发放至你的账户。',
        CASE grant_row.reward_stage WHEN 'registration' THEN '已成功注册' ELSE '已成为正式会员' END,
        trim(to_char(amount, 'FM999G999G990'))),
      NULL, jsonb_build_object('dedupe_key','invitation-reward:'||grant_row.id::text,'source','invitation_reward',
        'grant_id',grant_row.id,'invitation_record_id',p_record_id,'reward_stage',grant_row.reward_stage,'recipient_role','inviter')
    );
    IF coalesce((delivery ->> 'success')::boolean, false) IS NOT TRUE
    THEN RAISE EXCEPTION 'INVITATION_MILESTONE_NOTIFICATION_FAILED'; END IF;
    UPDATE public.invitation_reward_grants SET status = 'sent', credits = amount,
      sent_at = clock_timestamp(), updated_at = clock_timestamp(),
      send_request_key = 'auto-milestone:' || grant_row.id::text,
      credit_operation_id = (wallet ->> 'operation_id')::bigint,
      notification_id = (delivery ->> 'notification_id')::uuid
    WHERE id = grant_row.id;
  END LOOP;

  UPDATE public.invitation_records AS invitation SET reward_sent = NOT EXISTS (
    SELECT 1 FROM public.invitation_reward_grants AS grant_check
    WHERE grant_check.invitation_record_id = p_record_id AND grant_check.eligibility_at IS NOT NULL
      AND grant_check.status NOT IN ('sent', 'skipped')
  ) WHERE invitation.id = p_record_id;
END
$$;

CREATE FUNCTION public.on_invitation_milestone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM public.settle_invitation_milestones(NEW.id);
  RETURN NEW;
END
$$;
CREATE TRIGGER zzz_invitation_milestone_rewards
AFTER INSERT OR UPDATE OF risk_status ON public.invitation_records
FOR EACH ROW WHEN (NEW.auto_milestone_rewards) EXECUTE FUNCTION public.on_invitation_milestone();

CREATE FUNCTION public.on_invitee_first_formal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE record_id text;
BEGIN
  FOR record_id IN
    SELECT id FROM public.invitation_records
    WHERE invitee_id::text = NEW.user_id AND auto_milestone_rewards
  LOOP
    PERFORM public.settle_invitation_milestones(record_id);
  END LOOP;
  RETURN NEW;
END
$$;
CREATE TRIGGER settle_invitee_first_formal AFTER INSERT ON public.member_first_formal_observations
FOR EACH ROW WHEN (NEW.first_formal_at IS NOT NULL) EXECUTE FUNCTION public.on_invitee_first_formal();

CREATE TABLE public.member_upgrade_offer_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  profile_key text NOT NULL DEFAULT 'super_vip',
  price_cents integer NOT NULL DEFAULT 398000 CHECK (price_cents BETWEEN 1 AND 100000000),
  show_in_profile boolean NOT NULL DEFAULT true,
  show_on_trial_exhaustion boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.member_upgrade_offer_settings DEFAULT VALUES;
ALTER TABLE public.member_upgrade_offer_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_upgrade_offer_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON public.member_upgrade_offer_settings TO service_role;

REVOKE ALL ON FUNCTION public.invitation_milestone_amounts(), public.settle_invitation_milestones(text),
  public.on_invitation_milestone(), public.on_invitee_first_formal() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invitation_milestone_amounts() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
