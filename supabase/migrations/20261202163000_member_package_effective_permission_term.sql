BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.read_member_permission_snapshot(p_user_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_assignment public.member_permission_assignments%ROWTYPE;
  v_valid boolean;
  v_package_owned boolean;
  v_package_due boolean;
  v_features jsonb;
  v_agents jsonb;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('authority_status', 'missing', 'integrity_valid', false);
  END IF;

  SELECT * INTO v_assignment FROM public.member_permission_assignments WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'authority_status', 'missing', 'integrity_valid', false, 'role', v_user.role,
      'feature_navigation_keys', '[]'::jsonb, 'agent_navigation_keys', '[]'::jsonb
    );
  END IF;

  v_valid := public.member_permission_checksum_is_valid(
    v_assignment.checksum, v_assignment.user_id, v_assignment.feature_navigation_keys,
    v_assignment.agent_navigation_keys, v_assignment.revision
  );
  v_features := CASE WHEN v_valid THEN public.normalize_member_feature_keys(v_assignment.feature_navigation_keys) ELSE '[]'::jsonb END;
  v_agents := CASE WHEN v_valid THEN public.normalize_member_agent_keys(v_assignment.agent_navigation_keys) ELSE '[]'::jsonb END;

  -- Match the current revision so a subsequent explicit per-member grant remains effective.
  v_package_owned := v_valid AND v_user.role <> 'admin' AND EXISTS (
    SELECT 1 FROM public.member_package_assignments AS delivered
    WHERE delivered.user_id = p_user_id AND delivered.permission_revision = v_assignment.revision
  );
  v_package_due := v_package_owned AND (
    v_user.member_status = 'expired'
    OR (v_user.member_expires_at IS NOT NULL AND v_user.member_expires_at <= statement_timestamp())
  );
  IF v_package_due THEN
    SELECT coalesce(jsonb_agg(key ORDER BY position), '[]'::jsonb) INTO v_features
    FROM jsonb_array_elements_text(v_features) WITH ORDINALITY AS base(key, position)
    WHERE key IN ('marketplace', 'toolbox');
    v_agents := '[]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'authority_status', CASE WHEN v_valid THEN 'ready' ELSE 'invalid' END,
    'integrity_valid', v_valid,
    'role', v_user.role,
    'feature_navigation_keys', v_features,
    'agent_navigation_keys', v_agents,
    'source_profile_key', v_assignment.source_profile_key,
    'source_profile_version', v_assignment.source_profile_version,
    'revision', v_assignment.revision,
    'checksum', v_assignment.checksum,
    'source', v_assignment.source,
    'reason', v_assignment.reason,
    'updated_by', v_assignment.updated_by,
    'updated_at', v_assignment.updated_at,
    'package_access_expires_at', CASE WHEN v_package_owned THEN v_user.member_expires_at END
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
