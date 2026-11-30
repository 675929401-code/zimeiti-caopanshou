BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Scheduled snapshots are written through the service-only, security-definer RPC.
REVOKE ALL ON SEQUENCE public.ops_patrol_scheduled_snapshots_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
