BEGIN;

CREATE OR REPLACE FUNCTION public.operating_dashboard_source_members(p_source text)
RETURNS TABLE(id text, username text, display_name text, email text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id::text, u.username::text, u.display_name::text, u.email::text
  FROM public.users u
  LEFT JOIN public.white_label_registrations r ON r.user_id = u.id
  WHERE u.role <> 'admin'
    AND u.status IS DISTINCT FROM 'retired_fixture'
    AND u.status IS DISTINCT FROM 'deleted'
    AND ((p_source = 'main' AND r.user_id IS NULL) OR (p_source = 'partner' AND r.user_id IS NOT NULL))
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
