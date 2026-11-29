BEGIN;

CREATE TABLE IF NOT EXISTS public.ops_patrol_model_evidence (
  configuration_id text NOT NULL CHECK (configuration_id ~ '^cfg_[0-9a-f]{12}$'),
  credential_version text NOT NULL CHECK (credential_version ~ '^[0-9a-f]{64}$'),
  catalog_evidence text NOT NULL CHECK (catalog_evidence IN (
    'visible', 'not-listed', 'auth-denied', 'catalog-unavailable', 'rate-limited', 'upstream-error',
    'invalid-response', 'missing-credential', 'timeout', 'network-error', 'unsafe-endpoint'
  )),
  checked_at timestamptz NOT NULL,
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  latency_ms integer CHECK (latency_ms BETWEEN 0 AND 300000),
  PRIMARY KEY (configuration_id, credential_version)
);
ALTER TABLE public.ops_patrol_model_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_patrol_model_evidence FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ops_patrol_record_model_evidence(p_rows jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) > 3000 THEN
    RAISE EXCEPTION 'Invalid patrol evidence batch' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ops_patrol_model_evidence AS previous
    (configuration_id, credential_version, catalog_evidence, checked_at, http_status, latency_ms)
  SELECT DISTINCT ON (entry.configuration_id, entry.credential_version)
    entry.configuration_id, entry.credential_version, entry.catalog_evidence,
    entry.checked_at, entry.http_status, entry.latency_ms
  FROM jsonb_to_recordset(p_rows) AS entry(
    configuration_id text, credential_version text, catalog_evidence text,
    checked_at timestamptz, http_status integer, latency_ms integer
  )
  ORDER BY entry.configuration_id, entry.credential_version, entry.checked_at DESC
  ON CONFLICT (configuration_id, credential_version) DO UPDATE SET
    catalog_evidence = EXCLUDED.catalog_evidence, checked_at = EXCLUDED.checked_at,
    http_status = EXCLUDED.http_status, latency_ms = EXCLUDED.latency_ms
  WHERE EXCLUDED.checked_at > previous.checked_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.ops_patrol_read_model_evidence(p_targets jsonb)
RETURNS TABLE (configuration_id text, credential_version text, catalog_evidence text,
  checked_at timestamptz, http_status integer, latency_ms integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF jsonb_typeof(p_targets) IS DISTINCT FROM 'array' OR jsonb_array_length(p_targets) > 250 THEN
    RAISE EXCEPTION 'Invalid patrol evidence targets' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT evidence.configuration_id, evidence.credential_version, evidence.catalog_evidence,
    evidence.checked_at, evidence.http_status, evidence.latency_ms
  FROM public.ops_patrol_model_evidence AS evidence
  WHERE EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_targets) AS target(configuration_id text, credential_version text)
    WHERE target.configuration_id = evidence.configuration_id AND target.credential_version = evidence.credential_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ops_patrol_record_model_evidence(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ops_patrol_read_model_evidence(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_patrol_record_model_evidence(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.ops_patrol_read_model_evidence(jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
