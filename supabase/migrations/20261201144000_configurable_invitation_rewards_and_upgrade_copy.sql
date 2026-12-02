BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE public.invitation_milestone_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  registration_points integer NOT NULL DEFAULT 2000 CHECK (registration_points BETWEEN 0 AND 10000000),
  activation_points integer NOT NULL DEFAULT 5000 CHECK (activation_points BETWEEN 0 AND 10000000),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.invitation_milestone_settings DEFAULT VALUES;
ALTER TABLE public.invitation_milestone_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invitation_milestone_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON public.invitation_milestone_settings TO service_role;

ALTER TABLE public.invitation_reward_grants ADD COLUMN auto_credit_amount integer CHECK (auto_credit_amount BETWEEN 0 AND 10000000);
UPDATE public.invitation_reward_grants AS grant_row
SET auto_credit_amount = CASE grant_row.reward_stage WHEN 'registration' THEN 2000 ELSE 5000 END
FROM public.invitation_records AS invitation
WHERE invitation.id = grant_row.invitation_record_id AND invitation.auto_milestone_rewards
  AND grant_row.reward_stage IN ('registration','activation');

CREATE OR REPLACE FUNCTION public.invitation_milestone_amounts()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('registration', registration_points, 'activation', activation_points)
  FROM public.invitation_milestone_settings WHERE singleton
$$;

CREATE FUNCTION public.snapshot_invitation_milestone_award() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.reward_stage NOT IN ('registration','activation') OR NOT EXISTS (
    SELECT 1 FROM public.invitation_records WHERE id = NEW.invitation_record_id AND auto_milestone_rewards
  ) THEN RETURN NEW; END IF;
  NEW.auto_credit_amount := (public.invitation_milestone_amounts() ->> NEW.reward_stage)::integer;
  IF NEW.auto_credit_amount IS NULL THEN RAISE EXCEPTION 'INVITATION_REWARD_SETTINGS_MISSING'; END IF;
  IF NEW.auto_credit_amount = 0 THEN NEW.status := 'skipped'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.snapshot_invitation_milestone_award() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER snapshot_invitation_milestone_award BEFORE INSERT ON public.invitation_reward_grants
FOR EACH ROW EXECUTE FUNCTION public.snapshot_invitation_milestone_award();

DO $$
DECLARE definition text; revised text;
BEGIN
  SELECT pg_get_functiondef('public.settle_invitation_milestones(text)'::regprocedure) INTO STRICT definition;
  revised := replace(definition, 'amount := (amounts ->> grant_row.reward_stage)::numeric;', 'amount := grant_row.auto_credit_amount;');
  revised := replace(revised, '  amounts jsonb := public.invitation_milestone_amounts();', '');
  IF revised = definition THEN RAISE EXCEPTION 'Invitation milestone amount wiring changed'; END IF;
  EXECUTE revised;
END $$;

ALTER TABLE public.member_upgrade_offer_settings
  ADD COLUMN profile_headline text NOT NULL DEFAULT '会员与升级' CHECK (length(profile_headline) BETWEEN 1 AND 60),
  ADD COLUMN profile_blurb text NOT NULL DEFAULT '' CHECK (length(profile_blurb) <= 240),
  ADD COLUMN popup_headline text NOT NULL DEFAULT '体验积分已用完' CHECK (length(popup_headline) BETWEEN 1 AND 60),
  ADD COLUMN popup_blurb text NOT NULL DEFAULT '可查看会员权益，按需升级。' CHECK (length(popup_blurb) <= 240);
NOTIFY pgrst, 'reload schema';
COMMIT;
