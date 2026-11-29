BEGIN;
SET LOCAL lock_timeout = '10s';

-- Restore legacy digest generation for new writes while retaining the dual
-- reader so already-issued snapshots remain verifiable during rollback.
CREATE OR REPLACE FUNCTION public.member_permission_checksum(
  p_user_id text,
  p_feature_keys jsonb,
  p_agent_keys jsonb,
  p_revision integer
) RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT public.digest_stored_member_permission_keys(
    p_user_id,
    public.normalize_member_feature_keys(p_feature_keys),
    public.normalize_member_agent_keys(p_agent_keys),
    p_revision
  )
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
