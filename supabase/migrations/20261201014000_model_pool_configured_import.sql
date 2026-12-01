BEGIN;

-- Deployments may carry an approved, already configured model pool between
-- environments. Runtime API roles cannot register this evidence.
CREATE TABLE public.model_pool_import_approvals (
  release_id uuid PRIMARY KEY REFERENCES public.model_pool_config_releases(id),
  candidate_sha256 text NOT NULL CHECK (candidate_sha256 ~ '^[a-f0-9]{64}$'),
  source_release_id uuid NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  approved_by uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  source_contracts jsonb NOT NULL CHECK (jsonb_typeof(source_contracts) = 'array'),
  projected_bindings jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(projected_bindings) = 'object')
);
ALTER TABLE public.model_pool_import_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.model_pool_import_approvals FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.model_pool_import_approvals OWNER TO zimeiti_owner;

CREATE FUNCTION public.model_pool_import_contract_hash(p_entry jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
AS $function$
  SELECT encode(sha256(convert_to(
    (public.pool_admission_contract(p_entry) - 'credentialRef')::text, 'UTF8'
  )), 'hex');
$function$;
ALTER FUNCTION public.model_pool_import_contract_hash(jsonb) OWNER TO zimeiti_owner;
REVOKE ALL ON FUNCTION public.model_pool_import_contract_hash(jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- A bound configuration may already be in the release while its physical
-- record was left closed by the previous publication flow. An import can
-- explicitly repair that state without editing business settings.
DO $patch$
DECLARE definition text; anchor text; replacement text;
BEGIN
  SELECT pg_get_functiondef('public.pool_admission_targets(uuid)'::regprocedure) INTO definition;
  anchor := 'and k.model_key=concat(n#>>''{configuration,legacyTable}'','':'',n#>>''{configuration,legacyId}'')))';
  replacement := left(anchor,-1)||'
      or exists (select from public.model_pool_import_approvals a
        cross join lateral jsonb_to_recordset(a.source_contracts) as x(model_table text,target_id text,contract_sha256 text)
        where a.release_id=r.id and x.model_table=n#>>''{configuration,legacyTable}''
          and x.target_id=n#>>''{configuration,legacyId}''))';
  IF strpos(definition,anchor)=0 OR strpos(definition,'model_pool_import_approvals')<>0
    THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_TARGET_REVISION_UNKNOWN'; END IF;
  EXECUTE replace(definition,anchor,replacement);
END;
$patch$;

CREATE FUNCTION public.publish_model_pool_import_atomic(
  p_release uuid, p_candidate_sha text, p_base uuid, p_base_sha text,
  p_source uuid, p_source_sha text, p_actor uuid, p_source_contracts jsonb
) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $function$
DECLARE
  candidate public.model_pool_config_releases;
  checks jsonb;
  projected jsonb;
  scope_mismatch boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('platform-configuration-publish:model-pool',0));
  SELECT * INTO candidate FROM public.model_pool_config_releases WHERE id=p_release FOR UPDATE;
  IF candidate.id IS NULL OR candidate.status <> 'validated' OR candidate.is_current
     OR candidate.snapshot_sha256 IS DISTINCT FROM p_candidate_sha
     OR candidate.parent_release_id IS DISTINCT FROM p_base OR p_source IS NULL
     OR p_source_sha IS NULL OR jsonb_typeof(p_source_contracts) IS DISTINCT FROM 'array'
     OR NOT EXISTS (SELECT FROM public.model_pool_config_releases r WHERE r.id=p_base AND r.is_current AND r.snapshot_sha256=p_base_sha) THEN
    RAISE EXCEPTION 'MODEL_POOL_IMPORT_SUBJECT_CHANGED';
  END IF;
  INSERT INTO public.model_pool_import_approvals(release_id,candidate_sha256,source_release_id,source_sha256,approved_by,source_contracts)
    VALUES(p_release,p_candidate_sha,p_source,p_source_sha,p_actor,p_source_contracts);

  -- Required bindings come from the same stable IDs as the ordinary admission
  -- gate. Reject omitted, duplicate, and extra approvals, including no-op rows.
  WITH required AS (
    SELECT t.model_table,t.target_id,public.model_pool_import_contract_hash(m) AS contract_sha256
    FROM public.pool_admission_targets(p_release) t
    JOIN LATERAL jsonb_array_elements(candidate.snapshot->'models') m
      ON m#>>'{configuration,legacyTable}'=t.model_table AND m#>>'{configuration,legacyId}'=t.target_id
  ), approved AS (
    SELECT * FROM jsonb_to_recordset(p_source_contracts)
      AS a(model_table text,target_id text,contract_sha256 text)
  )
  SELECT EXISTS (
    SELECT FROM (
      (SELECT * FROM required EXCEPT ALL SELECT * FROM approved)
      UNION ALL
      (SELECT * FROM approved EXCEPT ALL SELECT * FROM required)
    ) difference
  ) INTO scope_mismatch;
  IF scope_mismatch THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_SOURCE_CONTRACT_MISMATCH'; END IF;

  -- The native publisher rehearses the exact production projection and
  -- credential revisions before it exposes the immutable private bindings.
  checks := public.prepare_pool_admission(p_release,p_actor,p_candidate_sha,p_base,p_base_sha);
  IF jsonb_array_length(checks) <> jsonb_array_length(p_source_contracts) THEN
    RAISE EXCEPTION 'MODEL_POOL_IMPORT_PROJECTION_INCOMPLETE';
  END IF;
  IF EXISTS (
    SELECT FROM public.model_pool_admission_checks c
    CROSS JOIN LATERAL public.pool_admission_physical(c.model_table,c.probe_id::text) m
    WHERE c.release_id=p_release AND (
      nullif(btrim(m->>'api_key'),'') IS NULL
      OR coalesce(nullif(m->>'api_endpoint',''),m->>'proxy_url','') !~ '^https://[^/[:space:]@?#]+'
      OR nullif(btrim(m->>'model_name'),'') IS NULL
      OR m->>'provider'='retired_configuration'
    )
  ) THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_BINDING_INCOMPLETE'; END IF;
  SELECT coalesce(jsonb_object_agg(c.model_table||':'||c.target_id,c.binding_hash),'{}')
    INTO projected FROM public.model_pool_admission_checks c WHERE c.release_id=p_release;
  UPDATE public.model_pool_import_approvals SET projected_bindings=projected WHERE release_id=p_release;

  RETURN public.publish_platform_configuration_release_atomic(
    'model-pool',p_release,p_actor,p_candidate_sha,p_base,p_base_sha
  ) - 'snapshot';
END;
$function$;
ALTER FUNCTION public.publish_model_pool_import_atomic(uuid,text,uuid,text,uuid,text,uuid,jsonb) OWNER TO zimeiti_owner;
REVOKE ALL ON FUNCTION public.publish_model_pool_import_atomic(uuid,text,uuid,text,uuid,text,uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- Reuse the native projected-binding guard and the regular live-evidence
-- path. Imports have their own audit record and never write provider evidence.
DO $patch$
DECLARE definition text; old_test text; new_test text;
BEGIN
  SELECT pg_get_functiondef('public.enforce_pool_admission()'::regprocedure) INTO definition;
  old_test := 'not public.pool_probe_passed(t.model_table,c.probe_id)';
  new_test := '(not public.pool_probe_passed(t.model_table,c.probe_id) and not exists (
     select from public.model_pool_import_approvals a where a.release_id=new.id
       and a.candidate_sha256=new.snapshot_sha256
       and a.projected_bindings->>(t.model_table||'':''||t.target_id)=c.binding_hash))';
  IF strpos(definition,old_test)=0 OR strpos(definition,'model_pool_import_approvals')<>0
    THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_ADMISSION_REVISION_UNKNOWN'; END IF;
  EXECUTE replace(definition,old_test,new_test);
END;
$patch$;

COMMIT;
