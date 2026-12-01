BEGIN;

-- The same privileged import can project a mixed source snapshot in one
-- transaction. Ordinary admin publishers keep the old per-operation scope.
DO $migration$
DECLARE definition text; anchor text; replacement text;
BEGIN
  SELECT pg_get_functiondef('public.publish_platform_configuration_release_atomic(text,uuid,uuid,text,uuid,text)'::regprocedure) INTO definition;
  IF strpos(definition,'model_pool_import_approvals')<>0 THEN
    RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_PUBLISHER_REVISION_UNKNOWN';
  END IF;

  anchor := 'v_extra jsonb :=''[]''; v_video_upsert boolean := false;';
  replacement := anchor||' v_configured_import boolean := false;';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_DECLARATION_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replacement);

  anchor := '  IF v_video_upsert THEN';
  replacement := $code$  SELECT EXISTS (SELECT FROM public.model_pool_import_approvals a
     WHERE a.release_id=p_release_id AND a.candidate_sha256=v_candidate.snapshot_sha256)
    INTO v_configured_import;
$code$ || anchor;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_SCOPE_UNKNOWN'; END IF;
  definition := overlay(definition placing replacement from strpos(definition,anchor) for length(anchor));

  anchor := '      IF v_pair.old_model is null and v_model->>''catalogState''=''enabled'' and';
  replacement := $code$      IF v_configured_import AND v_model->>'kind' IN ('image','agent')
        AND v_model#>>'{configuration,legacyTable}'=(CASE WHEN v_model->>'kind'='image' THEN 'cover_models' ELSE 'llm_models' END)
        AND v_model->>'id'=(CASE WHEN v_model->>'kind'='image' THEN v_model#>>'{configuration,legacyId}' ELSE 'llm:'||(v_model#>>'{configuration,legacyId}') END)
        AND (v_pair.old_model IS NULL OR (
          v_pair.old_model->>'kind'=v_model->>'kind'
          AND v_pair.old_model#>>'{configuration,legacyTable}'=v_model#>>'{configuration,legacyTable}'
          AND v_pair.old_model#>>'{configuration,legacyId}'=v_model#>>'{configuration,legacyId}')) THEN
        IF v_model#>>'{configuration,legacyId}' LIKE 'ad17cafe-%'
          OR (v_pair.old_model IS NULL AND public.pool_admission_physical(
             v_model#>>'{configuration,legacyTable}',v_model#>>'{configuration,legacyId}') IS NOT NULL)
          OR (v_model->>'catalogState'='retired' AND v_model->>'provider' IS DISTINCT FROM 'retired_configuration')
        THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_NONVIDEO_IDENTITY_INVALID'; END IF;
        v_extra:=v_extra||jsonb_build_array(jsonb_build_object('legacy_table',v_model#>>'{configuration,legacyTable}',
          'legacy_id',v_model#>>'{configuration,legacyId}','removed',false));
        CONTINUE;
      END IF;
$code$||anchor;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_DELTA_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replacement);

  anchor := '      IF v_model->>''catalogState'' IS DISTINCT FROM ''enabled'' THEN RAISE EXCEPTION ''PLATFORM_CONFIGURATION_VIDEO_UPSERT_RETIREMENT_REJECTED''; END IF;';
  replacement := $code$      IF v_model->>'catalogState' IS DISTINCT FROM 'enabled' THEN
        IF NOT v_configured_import OR v_model->>'catalogState' IS DISTINCT FROM 'retired'
           OR v_model->>'provider' IS DISTINCT FROM 'retired_configuration'
           OR nullif(v_model->>'credentialRef','') IS NOT NULL
           OR EXISTS (SELECT FROM public.platform_model_pending_credentials pc WHERE pc.release_id=p_release_id AND pc.model_key='video_models:'||v_key)
        THEN RAISE EXCEPTION 'PLATFORM_CONFIGURATION_VIDEO_UPSERT_RETIREMENT_REJECTED'; END IF;
        CONTINUE;
      END IF;
$code$;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_RETIREMENT_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replacement);

  anchor := '      IF v_is_new AND v_gate IS NULL THEN';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_VIDEO_GATE_UNKNOWN'; END IF;
  definition := replace(definition,anchor,'      IF v_is_new AND v_gate IS NULL AND NOT v_configured_import THEN');

  anchor := '      IF NOT v_is_new THEN'||chr(10)||'        -- Apply only old -> candidate changes.';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_VIDEO_FIELDS_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replace(anchor,'IF NOT v_is_new THEN','IF NOT v_is_new AND NOT v_configured_import THEN'));

  anchor := '          true,false,(v_model->>''sortOrder'')::integer,v_protocol,';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_VIDEO_INSERT_UNKNOWN'; END IF;
  definition := replace(definition,anchor,
    '          v_model->>''catalogState''=''enabled'',v_model->>''catalogState''<>''enabled'',(v_model->>''sortOrder'')::integer,v_protocol,');

  anchor := '          is_active=CASE WHEN v_old->>''catalogState''=''retired'' THEN true ELSE is_active END,';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_VIDEO_ACTIVE_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replace(anchor,'CASE WHEN','CASE WHEN v_model->>''catalogState''=''retired'' THEN false WHEN'));
  anchor := '          is_hidden=CASE WHEN v_old->>''catalogState''=''retired'' THEN false';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'MODEL_POOL_IMPORT_MIXED_VIDEO_VISIBILITY_UNKNOWN'; END IF;
  definition := replace(definition,anchor,replace(anchor,'CASE WHEN','CASE WHEN v_model->>''catalogState''=''retired'' THEN true WHEN'));

  EXECUTE definition;
END;
$migration$;

COMMIT;
