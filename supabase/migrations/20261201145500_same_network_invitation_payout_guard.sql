BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.invitation_records ADD COLUMN reward_network_blocked boolean NOT NULL DEFAULT false;
UPDATE public.invitation_records AS invitation
SET reward_network_blocked = true,
    risk_reasons = CASE WHEN coalesce(invitation.risk_reasons, '[]'::jsonb) ? 'SAME_NETWORK_REWARD_REUSED'
      THEN invitation.risk_reasons ELSE coalesce(invitation.risk_reasons, '[]'::jsonb) || '["SAME_NETWORK_REWARD_REUSED"]'::jsonb END,
    risk_status = CASE WHEN invitation.risk_status = 'clear' THEN 'review' ELSE invitation.risk_status END,
    automatic_trial_eligible = false
FROM public.registration_reward_outcomes AS outcome
WHERE outcome.user_id = invitation.invitee_id::text AND outcome.kind = 'invited' AND outcome.state = 'same_ip';

CREATE TABLE public.invitation_risk_network_evidence (
  invitation_record_id varchar(36) PRIMARY KEY REFERENCES public.invitation_records(id) ON DELETE CASCADE,
  observed_ip inet NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.invitation_risk_network_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invitation_risk_network_evidence FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.invitation_risk_network_evidence TO service_role;

CREATE FUNCTION public.classify_invitation_reward_network() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE duplicate_claim boolean;
BEGIN
  SELECT state = 'same_ip' INTO duplicate_claim
  FROM public.registration_reward_outcomes WHERE user_id = NEW.invitee_id::text AND kind = 'invited';

  IF coalesce(duplicate_claim, false) THEN
    NEW.risk_reasons := coalesce(NEW.risk_reasons, '[]'::jsonb) || '["SAME_NETWORK_REWARD_REUSED"]'::jsonb;
  END IF;
  IF coalesce(NEW.risk_reasons, '[]'::jsonb) ?| ARRAY['SAME_IP_AS_INVITER','SAME_IP_RECENT','SAME_NETWORK_REWARD_REUSED'] THEN
    NEW.reward_network_blocked := true;
    NEW.automatic_trial_eligible := false;
    IF NEW.risk_status = 'clear' THEN NEW.risk_status := 'review'; END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.capture_invitation_network_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE observed inet := nullif(current_setting('app.registration_reward_network', true), '')::inet;
BEGIN
  IF observed IS NOT NULL THEN
    INSERT INTO public.invitation_risk_network_evidence(invitation_record_id, observed_ip) VALUES (NEW.id, observed)
    ON CONFLICT (invitation_record_id) DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.guard_same_network_invitation_grant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'sent' THEN RETURN NEW; END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.invitation_records
    WHERE id = NEW.invitation_record_id AND (reward_network_blocked OR
      coalesce(risk_reasons, '[]'::jsonb) ?| ARRAY['SAME_IP_AS_INVITER','SAME_IP_RECENT','SAME_NETWORK_REWARD_REUSED'])
  ) THEN
    RAISE EXCEPTION 'INVITATION_REWARD_NETWORK_BLOCKED';
  END IF;
  RETURN NEW;
END
$$;

DO $$
DECLARE
  definition text;
  revised text;
  network_authority name;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO STRICT network_authority
  FROM pg_class WHERE oid = 'public.registration_reward_outcomes'::regclass;
  EXECUTE format('ALTER FUNCTION public.classify_invitation_reward_network() OWNER TO %I', network_authority);
  SELECT pg_get_functiondef('public.settle_invitation_milestones(text)'::regprocedure) INTO STRICT definition;
  revised := replace(definition, 'IF attribution.risk_status NOT IN', 'IF attribution.reward_network_blocked OR coalesce(attribution.risk_reasons, ''[]''::jsonb) ?| ARRAY[''SAME_IP_AS_INVITER'',''SAME_IP_RECENT'',''SAME_NETWORK_REWARD_REUSED''] OR attribution.risk_status NOT IN');
  IF revised = definition THEN RAISE EXCEPTION 'Invitation reward network guard wiring changed'; END IF;
  EXECUTE revised;
END $$;

REVOKE ALL ON FUNCTION public.classify_invitation_reward_network(), public.capture_invitation_network_evidence(),
  public.guard_same_network_invitation_grant() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER zz_classify_invitation_reward_network BEFORE INSERT ON public.invitation_records
FOR EACH ROW EXECUTE FUNCTION public.classify_invitation_reward_network();
CREATE TRIGGER capture_invitation_network_evidence AFTER INSERT ON public.invitation_records
FOR EACH ROW WHEN (NEW.reward_network_blocked) EXECUTE FUNCTION public.capture_invitation_network_evidence();
CREATE TRIGGER guard_same_network_invitation_grant BEFORE INSERT OR UPDATE OF status ON public.invitation_reward_grants
FOR EACH ROW WHEN (NEW.status = 'sent' AND NEW.reward_stage IN ('registration','activation'))
EXECUTE FUNCTION public.guard_same_network_invitation_grant();

NOTIFY pgrst, 'reload schema';
COMMIT;
