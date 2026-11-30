BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Match the ordinary-role access restrictions on the owning tables.
REVOKE ALL ON SEQUENCE public.marketplace_navigation_revisions_revision_seq,
  public.white_label_rebate_entries_id_seq
  FROM PUBLIC, anon, authenticated;

COMMIT;
