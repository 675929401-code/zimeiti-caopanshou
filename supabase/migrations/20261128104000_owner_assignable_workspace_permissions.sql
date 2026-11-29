-- Only the platform owner assigns these business capabilities. Existing grants are not restored.
DO $$
DECLARE
  business_keys text[] := ARRAY['prompts.view', 'prompts.edit', 'internal_tools.manage', 'models.view', 'models.manage'];
BEGIN
  IF (SELECT count(*) FROM public.admin_permission_catalog WHERE permission_key = ANY(business_keys) AND is_active) <> 5 THEN
    RAISE EXCEPTION 'Incomplete business permission catalog';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_access_profiles p JOIN public.admin_permission_catalog c
      ON p.permission_keys ? c.permission_key
    WHERE p.admin_level = 'admin' AND c.permission_key = ANY(business_keys) AND NOT c.is_delegable
  ) THEN
    RAISE EXCEPTION 'Existing restricted grants require owner review before enabling delegation';
  END IF;
  UPDATE public.admin_permission_catalog SET is_delegable = true,
    dependency_keys = CASE permission_key
      WHEN 'prompts.view' THEN '["agents.view"]'::jsonb
      WHEN 'prompts.edit' THEN '["prompts.view","agents.view"]'::jsonb
      WHEN 'internal_tools.manage' THEN '["agents.view"]'::jsonb
      WHEN 'models.manage' THEN '["models.view"]'::jsonb
      ELSE '[]'::jsonb END, updated_at = now()
    WHERE permission_key = ANY(business_keys);
END $$;
