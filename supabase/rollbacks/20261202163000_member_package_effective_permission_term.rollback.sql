BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.read_member_permission_snapshot(p_user_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user public.users%ROWTYPE;
  v_assignment public.member_permission_assignments%ROWTYPE;
  v_valid boolean;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('authority_status', 'missing', 'integrity_valid', false);
  END IF;
  SELECT * INTO v_assignment
  FROM public.member_permission_assignments
  WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'authority_status', 'missing', 'integrity_valid', false, 'role', v_user.role,
      'feature_navigation_keys', '[]'::jsonb, 'agent_navigation_keys', '[]'::jsonb
    );
  END IF;
  v_valid := public.member_permission_checksum_is_valid(v_assignment.checksum,
    v_assignment.user_id,
    v_assignment.feature_navigation_keys,
    v_assignment.agent_navigation_keys,
    v_assignment.revision
  );
  RETURN jsonb_build_object(
    'authority_status', CASE WHEN v_valid THEN 'ready' ELSE 'invalid' END,
    'integrity_valid', v_valid,
    'role', v_user.role,
    'feature_navigation_keys', CASE WHEN v_valid THEN public.normalize_member_feature_keys(v_assignment.feature_navigation_keys) ELSE '[]'::jsonb END,
    'agent_navigation_keys', CASE WHEN v_valid THEN public.normalize_member_agent_keys(v_assignment.agent_navigation_keys) ELSE '[]'::jsonb END,
    'source_profile_key', v_assignment.source_profile_key,
    'source_profile_version', v_assignment.source_profile_version,
    'revision', v_assignment.revision,
    'checksum', v_assignment.checksum,
    'source', v_assignment.source,
    'reason', v_assignment.reason,
    'updated_by', v_assignment.updated_by,
    'updated_at', v_assignment.updated_at
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
