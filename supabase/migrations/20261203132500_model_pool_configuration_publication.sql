BEGIN;

-- Each private binding belongs to one immutable candidate. A configuration
-- decision and a successful provider test are independent facts.
ALTER TABLE public.model_pool_admission_checks
  ADD COLUMN configuration_approved_by uuid,
  ADD COLUMN configuration_approved_at timestamptz,
  ADD CONSTRAINT pool_configuration_approval_complete CHECK
    ((configuration_approved_by IS NULL) = (configuration_approved_at IS NULL));

DO $migration$
DECLARE definition text;
  anchor constant text := '(not public.pool_probe_passed(t.model_table,c.probe_id) and not exists (';
BEGIN
  SELECT pg_get_functiondef('public.enforce_pool_admission()'::regprocedure) INTO definition;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'POOL_CONFIGURATION_ADMISSION_REVISION_UNKNOWN'; END IF;
  EXECUTE replace(definition,anchor,'(c.configuration_approved_by is null and ' || substr(anchor,2));
END
$migration$;

CREATE FUNCTION public.publish_configured_model_pool(
  p_release uuid, p_actor uuid, p_snapshot_hash text, p_base uuid, p_base_hash text,
  p_checked_probes uuid[], p_image_only text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $function$
DECLARE binding record; physical jsonb; candidate jsonb; base jsonb; access_record jsonb; checked_count integer := 0;
BEGIN
  IF p_actor IS NULL OR cardinality(p_checked_probes) IS NULL OR cardinality(p_checked_probes)=0 THEN
    RAISE EXCEPTION 'POOL_CONFIGURATION_BINDING_REQUIRED';
  END IF;
  access_record := public.read_admin_access_snapshot(p_actor::text);
  IF access_record->>'authority_status' IS DISTINCT FROM 'ready'
    OR access_record->>'integrity_valid' IS DISTINCT FROM 'true'
    OR access_record->>'profile_active' IS DISTINCT FROM 'true'
    OR NOT coalesce(access_record->'permission_keys' ? 'models.manage',false)
  THEN RAISE EXCEPTION 'POOL_CONFIGURATION_ADMIN_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('platform-configuration-publish:model-pool',0));
  SELECT snapshot INTO candidate FROM public.model_pool_config_releases WHERE id=p_release AND status='validated'
    AND NOT is_current AND snapshot_sha256=p_snapshot_hash AND parent_release_id IS NOT DISTINCT FROM p_base FOR UPDATE;
  SELECT snapshot INTO base FROM public.model_pool_config_releases WHERE is_current AND id=p_base AND snapshot_sha256=p_base_hash;
  IF candidate IS NULL OR (p_base IS NOT NULL AND base IS NULL) THEN RAISE EXCEPTION 'POOL_ADMISSION_STALE'; END IF;

  -- prepare_pool_admission already captured the projected bindings in immutable private probes.
  -- The deferred constraint checks their hashes again against the actual published rows.
  FOR binding IN SELECT t.model_table,c.probe_id FROM public.pool_admission_targets(p_release) t
      LEFT JOIN public.model_pool_admission_checks c ON c.release_id=p_release
        AND c.model_table=t.model_table AND c.target_id=t.target_id LOOP
    IF NOT EXISTS (SELECT FROM unnest(p_checked_probes) verified(id) WHERE id=binding.probe_id) THEN RAISE EXCEPTION 'POOL_ADMISSION_STALE'; END IF;
    checked_count := checked_count + 1;
    physical := public.pool_admission_physical(binding.model_table,binding.probe_id::text);
    IF nullif(btrim(physical->>'api_key'),'') IS NULL OR nullif(btrim(physical->>'model_name'),'') IS NULL
      OR coalesce(nullif(physical->>'api_endpoint',''),physical->>'proxy_url','') !~ '^https?://[^/[:space:]@?#]+'
      OR physical->>'provider'='retired_configuration' THEN RAISE EXCEPTION 'POOL_CONFIGURATION_BINDING_INCOMPLETE'; END IF;
  END LOOP;
  IF checked_count<>cardinality(p_checked_probes) THEN RAISE EXCEPTION 'POOL_ADMISSION_STALE'; END IF;
  UPDATE public.model_pool_admission_checks SET configuration_approved_by=p_actor,configuration_approved_at=now()
    WHERE release_id=p_release AND probe_id=ANY(p_checked_probes);
  IF p_image_only IS NULL THEN
    PERFORM public.publish_platform_configuration_release_atomic('model-pool',p_release,p_actor,p_snapshot_hash,p_base,p_base_hash);
  ELSE
    PERFORM public.publish_image_model_addition_only_atomic(p_actor,p_release,p_snapshot_hash,p_base,p_base_hash,p_image_only,false,base,candidate);
  END IF;
  RETURN p_release;
END
$function$;
ALTER FUNCTION public.publish_configured_model_pool(uuid,uuid,text,uuid,text,uuid[],text) OWNER TO zimeiti_owner;
REVOKE ALL ON FUNCTION public.publish_configured_model_pool(uuid,uuid,text,uuid,text,uuid[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_configured_model_pool(uuid,uuid,text,uuid,text,uuid[],text) TO service_role;

COMMIT;
