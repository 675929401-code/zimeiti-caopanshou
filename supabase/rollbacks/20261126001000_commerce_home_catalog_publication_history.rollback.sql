BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DROP FUNCTION IF EXISTS public.apply_commerce_home_catalog_publication(
  text, text, uuid, text, integer, timestamptz, jsonb, integer, text
);

-- Preserve publication snapshots and the current entry so an application
-- rollback neither erases review history nor changes what members see.
NOTIFY pgrst, 'reload schema';
COMMIT;
