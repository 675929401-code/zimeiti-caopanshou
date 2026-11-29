BEGIN;
DROP FUNCTION IF EXISTS public.apply_marketplace_navigation_revision(text, text, uuid, bigint, bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS public.read_marketplace_navigation_state(boolean);
DROP TABLE IF EXISTS public.marketplace_navigation_identities;
DROP TABLE IF EXISTS public.marketplace_navigation_revisions;
NOTIFY pgrst, 'reload schema';
COMMIT;
