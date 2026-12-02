BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE FUNCTION public.member_package_delivery_levels(p_user_ids text[])
RETURNS TABLE(user_id text, level integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id::text, CASE
    WHEN EXISTS (
      SELECT 1 FROM public.member_package_assignments a
      WHERE a.user_id = u.id AND a.profile_key = 'super_vip' AND a.membership_status = 'active'
    ) THEN 3
    WHEN u.member_status = 'active' OR EXISTS (
      SELECT 1 FROM public.member_first_formal_observations f WHERE f.user_id = u.id AND f.first_formal_at IS NOT NULL
    ) THEN 2
    WHEN u.member_status = 'trial' OR EXISTS (
      SELECT 1 FROM public.member_package_assignments a WHERE a.user_id = u.id AND a.membership_status = 'trial'
    ) THEN 1
    ELSE 0
  END
  FROM public.users u
  WHERE u.id = ANY(p_user_ids) AND u.role <> 'admin'
    AND coalesce(u.is_active, true) AND coalesce(u.status, 'active') = 'active';
$$;

CREATE FUNCTION public.deliver_member_package_upgrade_atomic(
  p_admin_id text, p_user_id text, p_invitation_record_id text, p_profile_key text,
  p_profile_version integer, p_package_name text, p_membership_status text,
  p_duration_days integer, p_credits numeric, p_cash_amount numeric,
  p_feature_navigation_keys jsonb, p_agent_navigation_keys jsonb,
  p_expected_permission_revision integer, p_request_key text, p_note text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  recipient_level integer;
  package_level integer;
  welcome_key text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('member-package:' || p_user_id, 1102026));
  PERFORM 1 FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.member_package_assignments
    WHERE assigned_by = p_admin_id AND request_key = btrim(p_request_key)
  ) THEN
    SELECT level INTO recipient_level FROM public.member_package_delivery_levels(ARRAY[p_user_id]);
    IF recipient_level IS NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'MEMBER_PACKAGE_USER_INVALID');
    END IF;

    package_level := CASE
      WHEN p_membership_status = 'trial' THEN 1
      WHEN p_membership_status = 'active' AND p_profile_key = 'super_vip' THEN 3
      WHEN p_membership_status = 'active' THEN 2
    END;
    IF package_level <= recipient_level THEN
      RETURN jsonb_build_object('success', false, 'code', 'MEMBER_PACKAGE_UPGRADE_REQUIRED');
    END IF;

    IF p_invitation_record_id IS NOT NULL THEN
      SELECT profile_key INTO welcome_key FROM public.member_package_automation_settings
      WHERE automation_key = 'invited_registration_welcome' FOR SHARE;
      IF p_membership_status <> 'trial' OR p_profile_key IS DISTINCT FROM welcome_key THEN
        RETURN jsonb_build_object('success', false, 'code', 'MEMBER_PACKAGE_WELCOME_TEMPLATE_REQUIRED');
      END IF;
    END IF;
  END IF;

  RETURN public.assign_member_package_atomic(
    p_admin_id, p_user_id, p_invitation_record_id, p_profile_key, p_profile_version, p_package_name,
    p_membership_status, p_duration_days, p_credits, p_cash_amount, p_feature_navigation_keys,
    p_agent_navigation_keys, p_expected_permission_revision, p_request_key, p_note
  );
END;
$$;

REVOKE ALL ON FUNCTION public.member_package_delivery_levels(text[]),
  public.deliver_member_package_upgrade_atomic(text,text,text,text,integer,text,text,integer,numeric,numeric,jsonb,jsonb,integer,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.member_package_delivery_levels(text[]),
  public.deliver_member_package_upgrade_atomic(text,text,text,text,integer,text,text,integer,numeric,numeric,jsonb,jsonb,integer,text,text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
