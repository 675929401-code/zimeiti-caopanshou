ALTER TABLE public.prompt_guard_rules
  ADD COLUMN IF NOT EXISTS match_mode text NOT NULL DEFAULT 'contains' CHECK (match_mode IN ('contains','exact')),
  ADD COLUMN IF NOT EXISTS decision_mode text NOT NULL DEFAULT 'legacy' CHECK (decision_mode IN ('observe','block','legacy'));

ALTER TABLE public.prompt_guard_logs
  ADD COLUMN IF NOT EXISTS decision text NOT NULL DEFAULT 'block' CHECK (decision IN ('block','observe')),
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','confirmed','false_positive')),
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by text,
  ADD COLUMN IF NOT EXISTS trace_ref text,
  ADD COLUMN IF NOT EXISTS agent_ref text,
  ADD COLUMN IF NOT EXISTS conversation_ref text,
  ADD COLUMN IF NOT EXISTS rule_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS prompt_guard_review_decision_idx
  ON public.prompt_guard_logs (review_status, decision, blocked_at DESC, id);
CREATE INDEX IF NOT EXISTS prompt_guard_member_time_idx
  ON public.prompt_guard_logs (user_id, blocked_at DESC);

CREATE OR REPLACE FUNCTION public.import_prompt_guard_terms(p_keywords jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_keyword text;
  v_added integer := 0;
  v_skipped integer := 0;
BEGIN
  IF jsonb_typeof(p_keywords) IS DISTINCT FROM 'array' OR jsonb_array_length(p_keywords) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'GUARD_IMPORT_INVALID' USING ERRCODE = '22023';
  END IF;
  LOCK TABLE public.prompt_guard_rules IN SHARE ROW EXCLUSIVE MODE;
  FOR v_keyword IN SELECT jsonb_array_elements_text(p_keywords)
  LOOP
    IF v_keyword IS NULL OR char_length(btrim(v_keyword)) NOT BETWEEN 1 AND 80 OR v_keyword ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'GUARD_IMPORT_INVALID' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.prompt_guard_rules WHERE lower(normalize(btrim(keyword), NFKC)) = lower(normalize(btrim(v_keyword), NFKC))) THEN
      v_skipped := v_skipped + 1;
    ELSE
      INSERT INTO public.prompt_guard_rules(keyword,risk_level,category,is_enabled,match_mode,decision_mode)
      VALUES (btrim(v_keyword), 'medium', 'custom', true, 'contains', 'observe');
      v_added := v_added + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('added',v_added,'skipped',v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.review_prompt_guard_log(
  p_log_id uuid, p_status text, p_note text, p_actor_id text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_row public.prompt_guard_logs%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('confirmed','false_positive')
    OR char_length(btrim(coalesce(p_note,''))) NOT BETWEEN 4 AND 240 OR btrim(coalesce(p_actor_id,'')) = '' THEN
    RAISE EXCEPTION 'GUARD_REVIEW_INVALID' USING ERRCODE = '22023';
  END IF;
  UPDATE public.prompt_guard_logs
     SET review_status=p_status, review_note=btrim(p_note), reviewed_at=clock_timestamp(), reviewed_by=p_actor_id
   WHERE id=p_log_id AND review_status='pending'
   RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'GUARD_REVIEW_ALREADY_CHANGED' USING ERRCODE = '40001'; END IF;
  RETURN jsonb_build_object('id',v_row.id,'reviewStatus',v_row.review_status,'reviewedAt',v_row.reviewed_at);
END;
$$;

REVOKE ALL ON FUNCTION public.import_prompt_guard_terms(jsonb), public.review_prompt_guard_log(uuid,text,text,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_prompt_guard_terms(jsonb), public.review_prompt_guard_log(uuid,text,text,text)
TO service_role;
NOTIFY pgrst, 'reload schema';
