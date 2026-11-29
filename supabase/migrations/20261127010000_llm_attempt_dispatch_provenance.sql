BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE public.llm_attempt_dispatch_provenance (
  record_id text NOT NULL REFERENCES public.llm_request_attempts(record_id) ON DELETE CASCADE,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  agent_id text CHECK (char_length(agent_id) BETWEEN 1 AND 128),
  agent_name text CHECK (char_length(agent_name) BETWEEN 1 AND 128),
  agent_config_revision bigint CHECK (agent_config_revision > 0),
  agent_prompt_revision bigint CHECK (agent_prompt_revision > 0),
  agent_prompt_sha256 text CHECK (agent_prompt_sha256 ~ '^[a-f0-9]{64}$'),
  model_public_id text NOT NULL CHECK (model_public_id ~ '^pm_[A-Za-z0-9_-]{24}$'),
  model_name text CHECK (char_length(model_name) BETWEEN 1 AND 200),
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (record_id, attempt_no),
  CHECK (agent_id IS NOT NULL OR (
    agent_name IS NULL AND agent_config_revision IS NULL AND
    agent_prompt_revision IS NULL AND agent_prompt_sha256 IS NULL
  )),
  CHECK (agent_prompt_revision IS NULL OR (
    agent_prompt_sha256 IS NOT NULL AND agent_config_revision IS NOT NULL
    AND agent_prompt_revision <= agent_config_revision
  ))
);

ALTER TABLE public.llm_attempt_dispatch_provenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.llm_attempt_dispatch_provenance FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.mark_llm_dispatch_with_provenance_atomic(
  p_record_id text,
  p_payload_fingerprint text,
  p_lease_owner text,
  p_lease_token bigint,
  p_agent_id text,
  p_agent_name text,
  p_agent_config_revision bigint,
  p_agent_prompt_sha256 text,
  p_model_public_id text,
  p_model_name text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_original public.llm_request_attempts%ROWTYPE;
  v_saved public.llm_attempt_dispatch_provenance%ROWTYPE;
  v_mark jsonb;
  v_prompt_revision bigint;
BEGIN
  SELECT * INTO v_original FROM public.llm_request_attempts
    WHERE record_id = trim(coalesce(p_record_id, '')) FOR UPDATE;

  -- Reuse the original lease check, marker and event in this same transaction.
  -- A failed provenance write therefore cannot advance the provider fence.
  v_mark := public.mark_llm_request_provider_started_atomic(
    p_record_id, p_payload_fingerprint, p_lease_owner, p_lease_token
  );

  IF v_original.provider_call_started_at IS NOT NULL THEN
    SELECT * INTO v_saved FROM public.llm_attempt_dispatch_provenance
      WHERE record_id = v_original.record_id AND attempt_no = v_original.attempt_no;
    -- The compatibility marker can predate the migration. Do not fill it in later.
    IF FOUND AND ROW(v_saved.agent_id, v_saved.agent_name, v_saved.agent_config_revision,
                     v_saved.agent_prompt_sha256, v_saved.model_public_id, v_saved.model_name)
                 IS DISTINCT FROM ROW(p_agent_id, p_agent_name, p_agent_config_revision,
                                      p_agent_prompt_sha256, p_model_public_id, p_model_name) THEN
      RAISE EXCEPTION 'LLM_ATTEMPT_DISPATCH_PROVENANCE_CONFLICT' USING ERRCODE = '22023';
    END IF;
    RETURN v_mark;
  END IF;

  IF p_agent_id IS NOT NULL AND p_agent_config_revision IS NOT NULL AND p_agent_prompt_sha256 IS NOT NULL THEN
    SELECT max(agent_revision) INTO v_prompt_revision
      FROM public.prompt_versions
      WHERE agent_id = p_agent_id AND agent_revision <= p_agent_config_revision
        AND prompt_hash = p_agent_prompt_sha256;
  END IF;

  INSERT INTO public.llm_attempt_dispatch_provenance (
    record_id, attempt_no, agent_id, agent_name, agent_config_revision, agent_prompt_revision,
    agent_prompt_sha256, model_public_id, model_name, recorded_at
  ) VALUES (
    v_original.record_id, v_original.attempt_no, p_agent_id, p_agent_name, p_agent_config_revision,
    v_prompt_revision, p_agent_prompt_sha256, p_model_public_id, p_model_name,
    (v_mark #>> '{record,provider_call_started_at}')::timestamptz
  );

  RETURN v_mark;
END;
$$;

CREATE FUNCTION public.read_llm_dispatch_provenance(p_record_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'attemptNo', original.attempt_no,
    'state', original.state,
    'dispatch', CASE WHEN provenance.record_id IS NOT NULL THEN jsonb_build_object(
      'cardId', provenance.agent_id,
      'cardName', provenance.agent_name,
      'cardRevision', provenance.agent_config_revision,
      'promptRevision', provenance.agent_prompt_revision,
      'modelPublicId', provenance.model_public_id,
      'modelName', provenance.model_name,
      'recordedAt', provenance.recorded_at
    ) ELSE NULL END
  )
  FROM public.llm_request_attempts AS original
  LEFT JOIN public.llm_attempt_dispatch_provenance AS provenance
    ON provenance.record_id = original.record_id AND provenance.attempt_no = original.attempt_no
  WHERE original.record_id = p_record_id;
$$;

REVOKE ALL ON FUNCTION public.mark_llm_dispatch_with_provenance_atomic(text, text, text, bigint, text, text, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.read_llm_dispatch_provenance(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_llm_dispatch_with_provenance_atomic(text, text, text, bigint, text, text, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.read_llm_dispatch_provenance(text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
