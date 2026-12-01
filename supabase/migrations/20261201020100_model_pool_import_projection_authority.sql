BEGIN;

-- The established publisher is owned by the configuration owner. An earlier
-- migration was applied by the database operator in production, so the
-- owner needs this private projector helper there as well as on fresh databases.
GRANT EXECUTE ON FUNCTION public.pool_admission_physical(text,text) TO zimeiti_owner;
REVOKE EXECUTE ON FUNCTION public.pool_admission_physical(text,text) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
