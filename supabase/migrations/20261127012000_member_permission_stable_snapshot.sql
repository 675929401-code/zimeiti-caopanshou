BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- A snapshot checksum describes the saved keys and revision. The resource
-- directory may reorder or retire keys without rewriting an issued snapshot.
CREATE FUNCTION public.digest_stored_member_permission_keys(
  p_user_id text,
  p_feature_keys jsonb,
  p_agent_keys jsonb,
  p_revision integer
) RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT md5(snapshot.payload) || md5('member-permission:v1:' || snapshot.payload)
  FROM (
    SELECT jsonb_build_object(
      'user_id', p_user_id,
      'feature_navigation_keys', p_feature_keys,
      'agent_navigation_keys', p_agent_keys,
      'revision', p_revision
    )::text AS payload
  ) AS snapshot
$$;

CREATE OR REPLACE FUNCTION public.member_permission_checksum(
  p_user_id text,
  p_feature_keys jsonb,
  p_agent_keys jsonb,
  p_revision integer
) RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT public.digest_stored_member_permission_keys(
    p_user_id, p_feature_keys, p_agent_keys, p_revision
  )
$$;

CREATE FUNCTION public.member_permission_checksum_is_valid(
  p_checksum text,
  p_user_id text,
  p_feature_keys jsonb,
  p_agent_keys jsonb,
  p_revision integer
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_feature_keys) IS DISTINCT FROM 'array'
      OR jsonb_typeof(p_agent_keys) IS DISTINCT FROM 'array'
      OR p_checksum IS NULL THEN false
    WHEN p_checksum = public.digest_stored_member_permission_keys(
      p_user_id, p_feature_keys, p_agent_keys, p_revision
    ) THEN true
    ELSE p_checksum = public.digest_stored_member_permission_keys(
      p_user_id,
      public.normalize_member_feature_keys(p_feature_keys),
      public.normalize_member_agent_keys(p_agent_keys),
      p_revision
    )
  END
$$;

-- Restrict the additional functions to the existing permission authority.
REVOKE ALL ON FUNCTION public.digest_stored_member_permission_keys(text, jsonb, jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.member_permission_checksum_is_valid(text, text, jsonb, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digest_stored_member_permission_keys(text, jsonb, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.member_permission_checksum_is_valid(text, text, jsonb, jsonb, integer) TO service_role;

-- Preserve the existing role, CAS, grant normalization, idempotency and audit
-- contracts, including refinements applied by later migrations.
DO $migration$
DECLARE
  v_read text := pg_get_functiondef(
    'public.read_member_permission_snapshot(text)'::regprocedure
  );
  v_write text := pg_get_functiondef(
    'public.set_member_permissions_atomic(text,text,jsonb,jsonb,integer,text,text,text,integer)'::regprocedure
  );
  v_old_read constant text := 'v_assignment.checksum = public.member_permission_checksum(';
  v_old_write constant text := 'IF v_current.checksum <> public.member_permission_checksum(';
  v_old_features constant text := 'THEN v_assignment.feature_navigation_keys ELSE';
  v_old_agents constant text := 'THEN v_assignment.agent_navigation_keys ELSE';
BEGIN
  IF array_length(string_to_array(v_read, v_old_read), 1) IS DISTINCT FROM 2
     OR array_length(string_to_array(v_write, v_old_write), 1) IS DISTINCT FROM 2
     OR array_length(string_to_array(v_read, v_old_features), 1) IS DISTINCT FROM 2
     OR array_length(string_to_array(v_read, v_old_agents), 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'MEMBER_PERMISSION_CHECKSUM_AUTHORITY_ANCHOR_MISMATCH';
  END IF;

  v_read := replace(
    v_read, v_old_read,
    'public.member_permission_checksum_is_valid(v_assignment.checksum,'
  );
  -- The written grants remain intact and auditable. Runtime access still
  -- uses the current valid keys, so a removed key cannot regain a route.
  v_read := replace(v_read, v_old_features,
    'THEN public.normalize_member_feature_keys(v_assignment.feature_navigation_keys) ELSE');
  v_read := replace(v_read, v_old_agents,
    'THEN public.normalize_member_agent_keys(v_assignment.agent_navigation_keys) ELSE');
  EXECUTE v_read;
  EXECUTE replace(
    v_write, v_old_write,
    'IF NOT public.member_permission_checksum_is_valid(v_current.checksum,'
  );
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
