BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- Once a stable key has been issued, retain the schema and historical key.
-- Revert application code only together with a compatible permission reader.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.categories WHERE independent_member_access)
     OR EXISTS (SELECT 1 FROM public.member_permission_resources
                WHERE resource_type = 'agent' AND resource_key LIKE 'category:%') THEN
    RAISE EXCEPTION 'INDEPENDENT_CATEGORY_ACCESS_IN_USE';
  END IF;
END;
$$;

DROP TRIGGER register_independent_agent_category_permission ON public.categories;
DROP FUNCTION public.register_independent_agent_category_permission();
ALTER TABLE public.categories DROP COLUMN independent_member_access;
NOTIFY pgrst, 'reload schema';
COMMIT;
