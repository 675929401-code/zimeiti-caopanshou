BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.member_upgrade_offer_settings
  ADD COLUMN additional_profile_key text,
  ADD COLUMN additional_price_cents integer,
  ADD COLUMN additional_online_checkout boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT member_upgrade_additional_profile_valid CHECK (
    (additional_profile_key IS NULL AND additional_price_cents IS NULL AND NOT additional_online_checkout)
    OR (
      additional_profile_key IS NOT NULL AND additional_profile_key <> profile_key
      AND additional_price_cents IS NOT NULL AND additional_price_cents BETWEEN 1 AND 100000000
      AND (NOT additional_online_checkout OR additional_price_cents <= 5000000)
    )
  );

DO $$
DECLARE
  definition text;
  revised text;
BEGIN
  SELECT pg_get_functiondef('public.claim_member_checkout_atomic(uuid,text,text,text,numeric,text,text,timestamptz,text,text,integer,text,integer)'::regprocedure)
    INTO STRICT definition;
  revised := replace(definition, $old$(p_surface = 'profile' AND (NOT offer.show_in_profile OR NOT offer.profile_online_checkout))$old$,
    $new$(p_surface = 'profile' AND (NOT offer.show_in_profile OR NOT (
      (p_profile_key = offer.profile_key AND offer.profile_online_checkout) OR
      (p_profile_key IS NOT DISTINCT FROM offer.additional_profile_key AND offer.additional_online_checkout)
    )))$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_PROFILE_OFFER_BASELINE_CHANGED'; END IF;
  definition := revised;
  revised := replace(definition, $old$  intended_key := CASE WHEN p_surface = 'profile' THEN offer.profile_key ELSE offer.popup_profile_key END;
  intended_price := CASE WHEN p_surface = 'profile' THEN offer.price_cents ELSE offer.popup_price_cents END;$old$,
    $new$  IF p_surface = 'trial_exhausted' THEN
    intended_key := offer.popup_profile_key;
    intended_price := offer.popup_price_cents;
  ELSIF p_profile_key IS NOT DISTINCT FROM offer.additional_profile_key AND offer.additional_online_checkout THEN
    intended_key := offer.additional_profile_key;
    intended_price := offer.additional_price_cents;
  ELSE
    intended_key := offer.profile_key;
    intended_price := offer.price_cents;
  END IF;$new$);
  IF revised = definition THEN RAISE EXCEPTION 'MEMBERSHIP_PROFILE_PRICE_BASELINE_CHANGED'; END IF;
  EXECUTE revised;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
