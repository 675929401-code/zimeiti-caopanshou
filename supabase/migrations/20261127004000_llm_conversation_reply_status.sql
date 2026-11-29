BEGIN;
SET LOCAL lock_timeout = '5s';

-- Bind just newly claimed chat operations to an already owned conversation.
ALTER TABLE public.llm_request_attempts
  ADD COLUMN IF NOT EXISTS conversation_id text;

CREATE INDEX IF NOT EXISTS llm_request_attempts_owner_conversation_pending_idx
  ON public.llm_request_attempts (user_id, conversation_id, created_at)
  WHERE conversation_id IS NOT NULL
    AND state IN ('running', 'failed_unknown', 'reconciliation_required');

CREATE OR REPLACE FUNCTION public.claim_llm_conversation_attempt_atomic(
  p_record_id text,
  p_user_id text,
  p_client_request_id text,
  p_payload_fingerprint text,
  p_lease_owner text,
  p_conversation_id text,
  p_lease_seconds integer DEFAULT 900
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
  v_bound_conversation text;
  v_had_original boolean;
  v_user_id text := trim(coalesce(p_user_id, ''));
BEGIN
  IF coalesce(p_conversation_id, '') !~ '^[A-Za-z0-9_-]{8,128}$' THEN
    RAISE EXCEPTION 'LLM_CONVERSATION_NOT_FOUND' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
    FROM public.conversations
   WHERE id = p_conversation_id AND user_id::text = v_user_id
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LLM_CONVERSATION_NOT_FOUND' USING ERRCODE = '22023';
  END IF;

  -- Use the same key as the legacy claim so an older application instance
  -- racing this call cannot insert an original we would then attach.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id || ':' || trim(coalesce(p_client_request_id, '')), 0));
  SELECT EXISTS (
    SELECT 1 FROM public.llm_request_attempts
    WHERE user_id = v_user_id AND client_request_id = trim(coalesce(p_client_request_id, ''))
  ) INTO v_had_original;

  v_result := public.claim_llm_request_attempt_atomic(
    p_record_id, v_user_id, p_client_request_id, p_payload_fingerprint, p_lease_owner, p_lease_seconds
  );
  v_bound_conversation := v_result #>> '{record,conversation_id}';
  IF v_bound_conversation IS NOT NULL AND v_bound_conversation <> p_conversation_id THEN
    RAISE EXCEPTION 'LLM_ATTEMPT_PAYLOAD_CONFLICT' USING ERRCODE = '22023';
  END IF;

  -- Existing rows without a durable association are left unbound, even
  -- when the existing state machine permits a new execution attempt.
  IF NOT v_had_original AND v_result ->> 'action' = 'execute' THEN
    UPDATE public.llm_request_attempts
       SET conversation_id = p_conversation_id
     WHERE record_id = (v_result #>> '{record,record_id}')
       AND user_id = v_user_id
       AND conversation_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LLM_ATTEMPT_CONVERSATION_BIND_FAILED';
    END IF;
    v_result := jsonb_set(v_result, '{record,conversation_id}', to_jsonb(p_conversation_id));
  END IF;
  RETURN v_result;
END;
$$;

-- For the chat history detail only. The response includes neither raw
-- attempt state nor any request, provider, prompt, response or billing data.
CREATE OR REPLACE FUNCTION public.read_llm_conversation_reply_statuses(
  p_user_id text,
  p_conversation_ids text[],
  p_retention_cutoff timestamptz
) RETURNS TABLE(conversation_id text, reply_status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT attempt.conversation_id, CASE
    WHEN bool_or(attempt.state <> 'running' OR coalesce(attempt.lease_expires_at <= now(), true)) THEN 'needs_confirmation'
    ELSE 'running'
  END
    FROM public.llm_request_attempts AS attempt
    INNER JOIN public.conversations AS conversation
      ON conversation.id = attempt.conversation_id
     AND conversation.user_id::text = attempt.user_id
   WHERE attempt.user_id = p_user_id
     AND attempt.conversation_id = ANY(p_conversation_ids)
     AND cardinality(p_conversation_ids) BETWEEN 1 AND 200
     AND conversation.updated_at > p_retention_cutoff
     AND attempt.created_at > p_retention_cutoff
     AND attempt.state IN ('running', 'failed_unknown', 'reconciliation_required')
   GROUP BY attempt.conversation_id
$$;

REVOKE ALL ON FUNCTION public.claim_llm_conversation_attempt_atomic(text, text, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.read_llm_conversation_reply_statuses(text, text[], timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_llm_conversation_attempt_atomic(text, text, text, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.read_llm_conversation_reply_statuses(text, text[], timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
