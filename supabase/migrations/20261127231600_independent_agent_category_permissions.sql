BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- Existing raw categories continue to use the legacy navigation groups.
-- UUID-backed new categories require their own explicit membership grant.
ALTER TABLE public.categories
  ADD COLUMN independent_member_access boolean NOT NULL DEFAULT false;
ALTER TABLE public.categories
  ALTER COLUMN independent_member_access SET DEFAULT true;

CREATE FUNCTION public.register_independent_agent_category_permission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.independent_member_access
     AND NEW.name <> '自用'
     AND NEW.visibility IS DISTINCT FROM 'private' THEN
    INSERT INTO public.member_permission_resources
      (resource_type, resource_key, label, description, sort_order)
    VALUES
      ('agent', 'category:' || NEW.id::text, NEW.name, '独立智能体分类', 10000)
    ON CONFLICT (resource_type, resource_key) DO UPDATE
      SET label = excluded.label, last_seen_at = now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.register_independent_agent_category_permission() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER register_independent_agent_category_permission
AFTER INSERT OR UPDATE OF name, visibility, independent_member_access ON public.categories
FOR EACH ROW EXECUTE FUNCTION public.register_independent_agent_category_permission();

-- Keep registered keys after hiding/deleting a category. Signed grants and
-- already-issued card snapshots must remain readable and redeemable.
COMMENT ON COLUMN public.categories.independent_member_access IS
  'A new category uses its own category:<UUID> membership grant. Existing false rows keep legacy group routing.';

NOTIFY pgrst, 'reload schema';
COMMIT;
