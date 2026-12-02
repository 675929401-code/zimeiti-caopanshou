BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.member_package_automation_settings
  DROP CONSTRAINT member_package_automation_settings_profile_key_check,
  ADD CONSTRAINT member_package_automation_settings_profile_key_check
    CHECK (profile_key ~ '^[a-z][a-z0-9_]{2,63}$');

CREATE FUNCTION public.configure_invited_registration_welcome_atomic(
  p_admin_id text,
  p_enabled boolean,
  p_profile_key text,
  p_expected_revision integer,
  p_expected_profile_version integer,
  p_request_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_setting public.member_package_automation_settings%ROWTYPE;
  v_profile public.member_permission_profiles%ROWTYPE;
  v_event public.member_package_automation_events%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = p_admin_id AND role = 'admin' AND coalesce(is_active, true)
      AND coalesce(status, 'active') = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_ADMIN_INVALID');
  END IF;
  IF p_enabled IS NULL OR p_request_key IS NULL OR
      p_request_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,179}$' THEN
    RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_REQUEST_INVALID');
  END IF;

  SELECT * INTO STRICT v_setting
  FROM public.member_package_automation_settings
  WHERE automation_key = 'invited_registration_welcome'
  FOR UPDATE;

  SELECT * INTO v_event FROM public.member_package_automation_events
  WHERE configured_by = p_admin_id AND request_key = p_request_key;
  IF FOUND THEN
    IF v_event.enabled <> p_enabled
      OR (p_profile_key IS NOT NULL AND v_event.profile_key <> p_profile_key)
      OR (p_expected_profile_version IS NOT NULL AND v_event.profile_version <> p_expected_profile_version)
      OR (p_expected_revision IS NOT NULL AND v_event.revision <> p_expected_revision + 1) THEN
      RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_REQUEST_CONFLICT');
    END IF;
    RETURN jsonb_build_object(
      'success', true, 'already_applied', true,
      'enabled', v_event.enabled, 'profile_key', v_event.profile_key,
      'profile_version', v_event.profile_version, 'revision', v_event.revision
    );
  END IF;
  IF p_expected_revision IS NOT NULL AND p_expected_revision <> v_setting.revision THEN
    RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_STALE');
  END IF;

  SELECT * INTO v_profile FROM public.member_permission_profiles
  WHERE profile_key = coalesce(p_profile_key, v_setting.profile_key) AND is_active AND is_selectable
    AND membership_status = 'trial' AND duration_days > 0
  ORDER BY version DESC LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_TRIAL_TEMPLATE_INVALID');
  END IF;
  IF p_expected_profile_version IS NOT NULL AND p_expected_profile_version <> v_profile.version THEN
    RETURN jsonb_build_object('success', false, 'code', 'PACKAGE_AUTOMATION_STALE');
  END IF;

  UPDATE public.member_package_automation_settings
  SET enabled = p_enabled, profile_key = v_profile.profile_key,
      revision = revision + 1, configured_by = p_admin_id,
      last_request_key = p_request_key, updated_at = clock_timestamp()
  WHERE automation_key = v_setting.automation_key
  RETURNING * INTO v_setting;

  INSERT INTO public.member_package_automation_events (
    automation_key, revision, enabled, profile_key, profile_version, configured_by, request_key
  ) VALUES (
    v_setting.automation_key, v_setting.revision, p_enabled, v_profile.profile_key, v_profile.version,
    p_admin_id, p_request_key
  );
  RETURN jsonb_build_object(
    'success', true, 'already_applied', false, 'enabled', p_enabled,
    'profile_key', v_profile.profile_key, 'profile_version', v_profile.version, 'revision', v_setting.revision
  );
END;
$$;

-- A client using the previous switch contract retains the selected template.
CREATE OR REPLACE FUNCTION public.set_invited_registration_package_automation_atomic(
  p_admin_id text, p_enabled boolean, p_request_key text
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.configure_invited_registration_welcome_atomic(p_admin_id, p_enabled, NULL, NULL, NULL, p_request_key);
$$;

REVOKE ALL ON FUNCTION public.configure_invited_registration_welcome_atomic(text, boolean, text, integer, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.configure_invited_registration_welcome_atomic(text, boolean, text, integer, integer, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
