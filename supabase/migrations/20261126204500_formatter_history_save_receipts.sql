BEGIN;

-- Formatter history saves and content-free receipts are committed together.
CREATE TABLE public.formatter_save_receipts (
  user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  request_identity text NOT NULL CHECK (request_identity ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (user_id, operation_id)
);

CREATE FUNCTION public.formatter_save_operation(
  p_user_id uuid, p_operation_id uuid, p_request_identity text DEFAULT NULL,
  p_title text DEFAULT NULL, p_original_text text DEFAULT NULL, p_result_text text DEFAULT NULL,
  p_rules jsonb DEFAULT NULL, p_char_count integer DEFAULT NULL, p_line_count integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  operation_time timestamptz;
  source_uuid text := p_operation_id::text;
  stored_identity text;
  record_id uuid;
  item public.formatter_history%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR source_uuid IS NULL OR source_uuid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('state', 'invalid_operation');
  END IF;
  operation_time := to_timestamp((('x' || replace(left(source_uuid, 13), '-', ''))::bit(48)::bigint) / 1000.0);
  IF operation_time > clock_timestamp() + interval '5 minutes' THEN
    RETURN jsonb_build_object('state', 'clock_skew', 'operation_id', p_operation_id);
  END IF;
  IF operation_time < clock_timestamp() - interval '30 minutes' THEN
    RETURN jsonb_build_object('state', 'expired', 'operation_id', p_operation_id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || source_uuid, 0));
  IF operation_time < clock_timestamp() - interval '30 minutes' THEN
    RETURN jsonb_build_object('state', 'expired', 'operation_id', p_operation_id);
  END IF;
  SELECT request_identity INTO stored_identity FROM public.formatter_save_receipts
    WHERE user_id = p_user_id AND operation_id = p_operation_id;
  record_id := substr(encode(sha256(uuid_send(p_user_id) || uuid_send(p_operation_id)), 'hex'), 1, 32)::uuid;
  IF FOUND THEN
    SELECT * INTO item FROM public.formatter_history
      WHERE id = record_id AND user_id = p_user_id FOR SHARE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('state', 'deleted', 'operation_id', p_operation_id);
    END IF;
    IF item.expires_at IS NOT NULL AND item.expires_at <= clock_timestamp() THEN
      RETURN jsonb_build_object('state', 'expired', 'operation_id', p_operation_id);
    END IF;
    IF p_request_identity IS NOT NULL AND p_request_identity IS DISTINCT FROM stored_identity THEN
      RETURN jsonb_build_object('state', 'conflict', 'operation_id', p_operation_id);
    END IF;
  ELSIF p_request_identity IS NULL THEN
    RETURN jsonb_build_object('state', 'not_written', 'operation_id', p_operation_id);
  ELSE
    INSERT INTO public.formatter_save_receipts(user_id, operation_id, request_identity)
      VALUES (p_user_id, p_operation_id, p_request_identity);
    INSERT INTO public.formatter_history(id, user_id, title, original_text, result_text, rules, char_count, line_count)
      VALUES (record_id, p_user_id, p_title, p_original_text, p_result_text, p_rules, p_char_count, p_line_count)
      RETURNING * INTO item;
  END IF;

  RETURN jsonb_build_object(
    'state', 'saved', 'operation_id', p_operation_id,
    'record', jsonb_build_object('id', item.id, 'title', item.title, 'rules', item.rules,
      'char_count', item.char_count, 'line_count', item.line_count, 'created_at', item.created_at)
  );
END;
$$;

ALTER TABLE public.formatter_save_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY formatter_save_receipts_service_access
  ON public.formatter_save_receipts FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE public.formatter_save_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.formatter_save_receipts TO service_role;
REVOKE ALL ON FUNCTION public.formatter_save_operation(uuid,uuid,text,text,text,text,jsonb,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.formatter_save_operation(uuid,uuid,text,text,text,text,jsonb,integer,integer)
  TO service_role;

CREATE INDEX formatter_save_receipts_operation_time_idx
  ON public.formatter_save_receipts(operation_id);

CREATE FUNCTION public.purge_formatter_save_receipts(p_limit integer DEFAULT 1000)
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  keep_after uuid;
  removed integer;
BEGIN
  keep_after := (
    lpad(to_hex(floor(EXTRACT(EPOCH FROM clock_timestamp() - interval '24 hours') * 1000)::bigint), 12, '0')
    || '00000000000000000000'
  )::uuid;
  WITH candidates AS (
    SELECT user_id, operation_id FROM public.formatter_save_receipts
    WHERE operation_id < keep_after
    ORDER BY operation_id
    LIMIT LEAST(10000, GREATEST(1, COALESCE(p_limit, 1000)))
  )
  DELETE FROM public.formatter_save_receipts AS receipt
  USING candidates
  WHERE receipt.user_id = candidates.user_id AND receipt.operation_id = candidates.operation_id;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_formatter_save_receipts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_formatter_save_receipts(integer) TO service_role;

COMMIT;
