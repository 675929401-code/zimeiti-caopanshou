BEGIN;
SET LOCAL lock_timeout = '10s';

LOCK TABLE public.llm_attempt_dispatch_provenance IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.llm_attempt_dispatch_provenance) THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED_LLM_DISPATCH_PROVENANCE_EXISTS';
  END IF;
END;
$$;

DROP FUNCTION public.read_llm_dispatch_provenance(text);
DROP FUNCTION public.mark_llm_dispatch_with_provenance_atomic(text, text, text, bigint, text, text, bigint, text, text, text);
DROP TABLE public.llm_attempt_dispatch_provenance;
NOTIFY pgrst, 'reload schema';
COMMIT;
