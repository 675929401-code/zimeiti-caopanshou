BEGIN;

-- The receipt holds only two random identifiers. Content stays in the member's history.
CREATE TABLE public.segmenter_save_receipts (
  user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);
CREATE INDEX segmenter_receipts_age_idx ON public.segmenter_save_receipts(operation_id);
ALTER TABLE public.segmenter_save_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY segmenter_receipts_service_access ON public.segmenter_save_receipts
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.segmenter_save_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.segmenter_save_receipts TO service_role;

CREATE FUNCTION public.segmenter_save_operation(p_user_id uuid, p_operation_id uuid, p_draft jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  requested_at timestamptz;
  history_id uuid;
  draft public.segmenter_history%ROWTYPE;
  receipt jsonb := jsonb_build_object('operation_id', p_operation_id);
  keep_after uuid;
BEGIN
  IF p_user_id IS NULL OR p_operation_id IS NULL OR p_operation_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN receipt || '{"state":"invalid_operation"}'::jsonb;
  END IF;
  requested_at := to_timestamp((('x' || replace(left(p_operation_id::text, 13), '-', ''))::bit(48)::bigint) / 1000.0);
  PERFORM pg_advisory_xact_lock(hashtextextended('segmenter:' || p_user_id::text || ':' || p_operation_id::text, 0));
  IF requested_at < clock_timestamp() - interval '30 minutes' OR requested_at > clock_timestamp() + interval '5 minutes' THEN
    RETURN receipt || '{"state":"expired"}'::jsonb;
  END IF;
  history_id := substr(encode(sha256(uuid_send(p_user_id) || uuid_send(p_operation_id)), 'hex'), 1, 32)::uuid;
  IF EXISTS (SELECT 1 FROM public.segmenter_save_receipts WHERE user_id = p_user_id AND operation_id = p_operation_id) THEN
    SELECT * INTO draft FROM public.segmenter_history WHERE id = history_id AND user_id = p_user_id FOR SHARE;
    IF NOT FOUND THEN RETURN receipt || '{"state":"deleted"}'::jsonb; END IF;
    IF draft.expires_at IS NOT NULL AND draft.expires_at <= clock_timestamp() THEN RETURN receipt || '{"state":"expired"}'::jsonb; END IF;
    IF p_draft IS NOT NULL AND (
      draft.title IS DISTINCT FROM (p_draft->>'title')
      OR draft.original_text IS DISTINCT FROM (p_draft->>'original_text')
      OR draft.result_text IS DISTINCT FROM (p_draft->>'result_text')
      OR draft.mode IS DISTINCT FROM (p_draft->>'mode')
      OR to_jsonb(draft.rules) IS DISTINCT FROM (p_draft->'rules')
    ) THEN RETURN receipt || '{"state":"conflict"}'::jsonb; END IF;
  ELSIF p_draft IS NULL THEN
    RETURN receipt || '{"state":"not_written"}'::jsonb;
  ELSE
    INSERT INTO public.segmenter_save_receipts VALUES (p_user_id,p_operation_id);
    INSERT INTO public.segmenter_history(id,user_id,title,original_text,result_text,mode,rules,char_count,segment_count)
      VALUES (history_id,p_user_id,p_draft->>'title',p_draft->>'original_text',p_draft->>'result_text',p_draft->>'mode',
              p_draft->'rules',(p_draft->>'char_count')::integer,(p_draft->>'segment_count')::integer)
      RETURNING * INTO draft;
    -- Keep a small rolling window. Requests older than 30 minutes cannot recreate history.
    keep_after := (lpad(to_hex(floor(EXTRACT(EPOCH FROM clock_timestamp() - interval '1 day') * 1000)::bigint),12,'0') || repeat('0',20))::uuid;
    IF pg_try_advisory_xact_lock(hashtextextended('segmenter:receipt_cleanup', 0)) THEN
      DELETE FROM public.segmenter_save_receipts WHERE (user_id,operation_id) IN
      (SELECT user_id,operation_id FROM public.segmenter_save_receipts WHERE operation_id < keep_after
        ORDER BY operation_id,user_id LIMIT 16);
    END IF;
  END IF;
  RETURN receipt || jsonb_build_object('state','saved','record',jsonb_build_object(
    'id',draft.id,'title',draft.title,'mode',draft.mode,'char_count',draft.char_count,
    'segment_count',draft.segment_count,'created_at',draft.created_at));
END;
$$;
REVOKE ALL ON FUNCTION public.segmenter_save_operation(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.segmenter_save_operation(uuid,uuid,jsonb) TO service_role;
COMMIT;
