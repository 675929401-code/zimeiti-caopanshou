-- DB catalog and runtime both enforce the owner trust boundary.
UPDATE public.admin_permission_catalog
SET is_delegable = false, dependency_keys = '[]'::jsonb, updated_at = now()
WHERE permission_key IN ('backups.manage', 'deployment.execute')
  AND (is_delegable IS DISTINCT FROM false OR dependency_keys IS DISTINCT FROM '[]'::jsonb);

SELECT set_config('app.admin_governance_write', 'on', true);

WITH affected AS MATERIALIZED (
  SELECT user_id, permission_keys AS old_keys,
         public.normalize_delegable_admin_permission_keys(permission_keys) AS new_keys
  FROM public.admin_access_profiles
  WHERE admin_level = 'admin' AND permission_keys ?| ARRAY['backups.manage', 'deployment.execute']
    AND checksum = public.admin_access_checksum(user_id, admin_level, permission_keys, revision, is_active)
  FOR UPDATE
), updated AS (
  UPDATE public.admin_access_profiles AS profile
  SET permission_keys = affected.new_keys,
      revision = profile.revision + 1,
      checksum = public.admin_access_checksum(profile.user_id, profile.admin_level, affected.new_keys, profile.revision + 1, profile.is_active),
      updated_at = now()
  FROM affected
  WHERE profile.user_id = affected.user_id
  RETURNING profile.user_id, profile.revision, affected.old_keys, affected.new_keys
), revoked AS (
  UPDATE public.admin_step_up_sessions AS session
  SET revoked_at = now()
  FROM updated
  WHERE session.actor_id = updated.user_id AND session.revoked_at IS NULL
)
INSERT INTO public.admin_governance_audit(actor_level,target_user_id,permission_key,action,result,reason_code,resource,metadata)
SELECT 'system', user_id, 'admin.accounts.manage', 'admin_infrastructure_grants_restricted', 'success',
       'INFRASTRUCTURE_OWNER_ONLY', 'admin_access_profile',
       jsonb_build_object('revision',revision,'old_permission_keys',old_keys,'new_permission_keys',new_keys)
FROM updated;

CREATE OR REPLACE FUNCTION public.set_admin_access_profile_atomic(
  p_actor_id text, p_target_user_id text, p_permission_keys jsonb, p_is_active boolean,
  p_expected_revision integer, p_request_key text, p_reason text DEFAULT ''
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor jsonb;
  v_profile public.admin_access_profiles%ROWTYPE;
  v_existing public.admin_governance_audit%ROWTYPE;
  v_keys jsonb;
  v_revision integer;
  v_checksum text;
  v_reason text := btrim(coalesce(p_reason,''));
BEGIN
  v_actor := public.read_admin_access_snapshot(p_actor_id);
  IF v_actor->>'authority_status' IS DISTINCT FROM 'ready' OR v_actor->>'admin_level' IS DISTINCT FROM 'super_admin' THEN
    RETURN jsonb_build_object('success',false,'code','SUPER_ADMIN_REQUIRED');
  END IF;
  IF p_is_active IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 1
    OR jsonb_typeof(p_permission_keys) IS DISTINCT FROM 'array'
    OR nullif(btrim(p_request_key),'') IS NULL OR char_length(p_request_key) > 180
    OR char_length(v_reason) NOT BETWEEN 3 AND 300 THEN
    RETURN jsonb_build_object('success',false,'code','ADMIN_PERMISSION_INPUT_INVALID');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_permission_catalog
    WHERE is_delegable = false AND p_permission_keys ? permission_key
  ) THEN
    RETURN jsonb_build_object('success',false,'code','OWNER_PERMISSION_NOT_DELEGABLE');
  END IF;
  v_keys := public.normalize_delegable_admin_permission_keys(p_permission_keys);

  PERFORM pg_advisory_xact_lock(hashtextextended('admin-permission-change:'||p_actor_id||':'||p_request_key, 0));
  SELECT * INTO v_existing FROM public.admin_governance_audit
  WHERE actor_id=p_actor_id AND request_key=p_request_key;
  IF FOUND THEN
    IF v_existing.target_user_id IS DISTINCT FROM p_target_user_id OR v_existing.action <> 'admin_permissions_update'
      OR v_existing.metadata->'permission_keys' IS DISTINCT FROM v_keys
      OR v_existing.metadata->'active' IS DISTINCT FROM to_jsonb(p_is_active)
      OR v_existing.metadata->'expected_revision' IS DISTINCT FROM to_jsonb(p_expected_revision)
      OR v_existing.metadata->>'reason' IS DISTINCT FROM v_reason THEN
      RETURN jsonb_build_object('success',false,'code','ADMIN_PERMISSION_REQUEST_CONFLICT');
    END IF;
    RETURN jsonb_build_object('success',true,'already_applied',true,'revision',v_existing.metadata->'revision',
      'permission_keys',v_keys,'is_active',p_is_active);
  END IF;

  PERFORM 1 FROM public.users WHERE id=p_target_user_id AND role='admin';
  IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'code','ADMIN_TARGET_NOT_FOUND'); END IF;
  SELECT * INTO v_profile FROM public.admin_access_profiles WHERE user_id=p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'code','ADMIN_PROFILE_NOT_FOUND'); END IF;
  IF v_profile.admin_level='super_admin' THEN
    RETURN jsonb_build_object('success',false,'code','SUPER_ADMIN_PROFILE_IMMUTABLE');
  END IF;
  IF v_profile.revision <> p_expected_revision THEN
    RETURN jsonb_build_object('success',false,'code','ADMIN_PROFILE_REVISION_CONFLICT','revision',v_profile.revision);
  END IF;

  v_revision := v_profile.revision + 1;
  v_checksum := public.admin_access_checksum(p_target_user_id,'admin',v_keys,v_revision,p_is_active);
  PERFORM set_config('app.admin_governance_write', 'on', true);
  UPDATE public.admin_access_profiles
  SET permission_keys=v_keys, revision=v_revision, checksum=v_checksum,
      is_active=p_is_active, updated_by=p_actor_id, updated_at=now()
  WHERE user_id=p_target_user_id;
  UPDATE public.users
  SET is_active=p_is_active, status=CASE WHEN p_is_active THEN 'active' ELSE 'suspended' END,
      session_id=CASE WHEN p_is_active THEN session_id ELSE NULL END, updated_at=now()
  WHERE id=p_target_user_id;
  IF NOT p_is_active THEN
    UPDATE public.user_auth_sessions SET revoked_at=now(), revoke_reason='admin_access_disabled'
    WHERE user_id=p_target_user_id AND revoked_at IS NULL;
  END IF;
  UPDATE public.admin_step_up_sessions SET revoked_at=now()
  WHERE actor_id=p_target_user_id AND revoked_at IS NULL;

  PERFORM public.append_admin_governance_audit(
    p_actor_id, 'super_admin', p_target_user_id, 'admin.accounts.manage',
    'admin_permissions_update', 'success', '', 'admin_access_profile',
    '/api/admin/access-control', 'PATCH', p_request_key, '', '',
    jsonb_build_object('revision',v_revision,'expected_revision',p_expected_revision,
      'old_permission_keys',v_profile.permission_keys,'permission_keys',v_keys,
      'old_active',v_profile.is_active,'active',p_is_active,'reason',v_reason)
  );
  RETURN jsonb_build_object('success',true,'revision',v_revision,'checksum',v_checksum,'permission_keys',v_keys,'is_active',p_is_active);
END;
$$;

REVOKE ALL ON FUNCTION public.set_admin_access_profile_atomic(text,text,jsonb,boolean,integer,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_admin_access_profile_atomic(text,text,jsonb,boolean,integer,text,text)
  TO service_role;
