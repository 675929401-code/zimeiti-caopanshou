BEGIN;
SET LOCAL lock_timeout = '5s';

-- Current Douyin connections differ on whether they accept a separate short title.
-- The server checks that field against the connection's advertised schema before
-- reserving a publish operation. The database continues to bind the original
-- intent, full title, option values, asset references, and dispatch grant.
DO $migration$
DECLARE
  target regprocedure := 'public.mutate_publish_v3_media_v1_atomic(text,jsonb)'::regprocedure;
  old_rule constant text := $rule$ OR public.pub3_utf16_length(input_snapshot->'request'->'content'->>'title')>12 AND length(trim(coalesce(intent.payload->'options'->>'short_title','')))=0$rule$;
  original text := pg_get_functiondef(target);
BEGIN
  IF (length(original) - length(replace(original, old_rule, ''))) <> length(old_rule) THEN
    RAISE EXCEPTION 'Douyin title rule differs from the reviewed function';
  END IF;
  EXECUTE replace(original, old_rule, '');
END
$migration$;

COMMIT;
