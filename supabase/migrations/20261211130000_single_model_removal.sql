-- One deliberate removal. Reuse the canonical publisher and its locks, then
-- destroy the live connection in the same transaction. History keeps its FK.
CREATE OR REPLACE FUNCTION public.remove_single_model_configuration(
  p_actor uuid, p_table text, p_id text, p_updated_at timestamptz, p_public_id text,
  p_base uuid, p_base_hash text, p_next_hash text, p_validation jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $function$
DECLARE
  base public.model_pool_config_releases%ROWTYPE;
  target record;
  pos integer;
  matches integer;
  next_snapshot jsonb;
  new_release uuid;
  affected integer;
  key_name text;
BEGIN
  IF p_actor IS NULL OR p_table IS NULL OR p_table NOT IN ('cover_models','llm_models','video_models')
    OR nullif(trim(p_id),'') IS NULL OR p_id LIKE 'ad17cafe-%'
    OR p_base IS NULL OR p_base_hash IS NULL OR p_next_hash IS NULL OR p_next_hash !~ '^[a-f0-9]{64}$'
    OR p_validation->'ok' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'MODEL_DELETE_INPUT_INVALID';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('platform-configuration-publish:model-pool',0));
  SELECT * INTO base FROM public.model_pool_config_releases WHERE is_current AND status='published' FOR UPDATE;
  IF base.id IS DISTINCT FROM p_base OR base.snapshot_sha256 IS DISTINCT FROM p_base_hash THEN
    RAISE EXCEPTION 'MODEL_DELETE_STALE';
  END IF;
  EXECUTE format('SELECT id::text AS id,updated_at,provider::text AS provider FROM public.%I WHERE id::text=$1 FOR UPDATE',p_table) INTO target USING p_id;
  IF target.id IS NULL OR target.updated_at IS DISTINCT FROM p_updated_at OR target.provider='retired_configuration' THEN
    RAISE EXCEPTION 'MODEL_DELETE_STALE';
  END IF;
  IF p_table='video_models' AND EXISTS (SELECT FROM public.video_tasks WHERE model_id::text=p_id
       AND status NOT IN ('completed','failed','cancelled','expired')) THEN
    RAISE EXCEPTION 'MODEL_DELETE_BUSY';
  ELSIF p_table='cover_models' AND (nullif(p_public_id,'') IS NULL OR EXISTS (
     SELECT FROM public.image_generation_requests WHERE state='intent' AND updated_at>now()-interval '1 day'
       AND request_snapshot->>'publicModelId'=p_public_id)) THEN
    RAISE EXCEPTION 'MODEL_DELETE_BUSY';
  ELSIF p_table='llm_models' AND EXISTS (SELECT FROM public.agents WHERE is_active AND model_id::text=p_id) THEN
    RAISE EXCEPTION 'MODEL_DELETE_AGENT_IN_USE';
  END IF;

  SELECT count(*), min(ord-1) INTO matches,pos
    FROM jsonb_array_elements(base.snapshot->'models') WITH ORDINALITY e(m,ord)
   WHERE m#>>'{configuration,legacyTable}'=p_table AND m#>>'{configuration,legacyId}'=p_id;
  IF matches>1 THEN RAISE EXCEPTION 'MODEL_DELETE_AMBIGUOUS'; END IF;
  key_name:=p_table||':'||p_id;
  IF matches=1 THEN
    next_snapshot:=base.snapshot #- ARRAY['models',pos::text];
    IF p_next_hash=p_base_hash OR NOT EXISTS (
      SELECT FROM jsonb_array_elements(next_snapshot->'models') m WHERE m->>'kind'=(base.snapshot->'models'->pos->>'kind') AND m->>'catalogState'='enabled'
    ) THEN RAISE EXCEPTION 'MODEL_DELETE_LAST_MODEL'; END IF;
    new_release:=(public.create_platform_configuration_candidate_atomic(
      'model-pool',p_actor,next_snapshot,p_next_hash,p_validation,'validated','删除模型 '||key_name,base.id,NULL
    )->>'id')::uuid;
    PERFORM public.publish_platform_configuration_release_atomic(
      'model-pool',new_release,p_actor,p_next_hash,base.id,p_base_hash);
    IF NOT EXISTS (SELECT FROM public.model_pool_config_releases WHERE id=new_release AND is_current
      AND status='published' AND snapshot=next_snapshot AND snapshot_sha256=p_next_hash) THEN
      RAISE EXCEPTION 'MODEL_DELETE_READBACK';
    END IF;
  ELSIF p_next_hash<>p_base_hash OR EXISTS (
    SELECT FROM jsonb_array_elements(base.snapshot->'models') m
     WHERE m->>'id'=CASE WHEN p_table='llm_models' THEN 'llm:'||p_id ELSE p_id END
       AND m->>'kind'=CASE p_table WHEN 'llm_models' THEN 'agent' WHEN 'cover_models' THEN 'image' ELSE 'video' END
  ) THEN
    RAISE EXCEPTION 'MODEL_DELETE_AMBIGUOUS';
  END IF;

  -- Never invalidate another model that references the same credential.
  IF EXISTS (SELECT FROM public.platform_model_credential_bindings b
    JOIN jsonb_array_elements(coalesce(next_snapshot,base.snapshot)->'models') m ON m->>'credentialRef'=b.credential_ref
    WHERE b.model_key=key_name) THEN RAISE EXCEPTION 'MODEL_DELETE_SHARED_BINDING'; END IF;
  DELETE FROM public.platform_model_credential_bindings WHERE model_key=key_name;
  IF p_table='video_models' THEN
    UPDATE public.video_models SET is_active=false,is_hidden=true,provider='retired_configuration',
      api_key='',api_endpoint='',api_protocol_config='{}',request_template=NULL,response_mapping=NULL,
      admin_notes=NULL,updated_at=now() WHERE id=p_id;
  ELSIF p_table='cover_models' THEN
    UPDATE public.cover_models SET is_active=false,is_hidden=true,provider='retired_configuration',
      api_key='',api_endpoint='',api_protocol_config='{}',updated_at=now() WHERE id=p_id;
  ELSE
    UPDATE public.llm_models SET is_active=false,is_hidden=true,provider='retired_configuration',
      user_access='hidden',api_key='',api_endpoint='',proxy_url='',api_protocol_config='{}',
      admin_notes=NULL,updated_at=now() WHERE id::text=p_id;
  END IF;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'MODEL_DELETE_READBACK'; END IF;
  EXECUTE format('SELECT id::text AS id FROM public.%I WHERE id::text=$1 AND provider=''retired_configuration'' AND NOT is_active AND is_hidden AND api_key='''' AND api_endpoint=''''',p_table) INTO target USING p_id;
  IF target.id IS NULL THEN RAISE EXCEPTION 'MODEL_DELETE_READBACK'; END IF;
  RETURN jsonb_build_object('deleted',true,'id',p_id,'modelTable',p_table,'release',coalesce(new_release,base.id));
END $function$;
REVOKE ALL ON FUNCTION public.remove_single_model_configuration(uuid,text,text,timestamptz,text,uuid,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_single_model_configuration(uuid,text,text,timestamptz,text,uuid,text,text,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';

