BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS public.commerce_home_catalog_publications (
  entry_kind text NOT NULL CHECK (entry_kind IN ('scenario','image_skill','quick_tool')),
  entry_key text NOT NULL CHECK (entry_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  version integer NOT NULL CHECK (version > 0),
  payload jsonb CHECK (payload IS NULL OR jsonb_typeof(payload) = 'object'),
  action text NOT NULL CHECK (action IN ('legacy','publish','restore','reset')),
  source_version integer,
  change_note text NOT NULL DEFAULT '',
  actor_id uuid,
  published_at timestamptz NOT NULL,
  PRIMARY KEY (entry_kind, entry_key, version),
  CHECK ((action = 'restore') = (source_version IS NOT NULL)),
  CHECK (source_version IS NULL OR (source_version > 0 AND source_version < version))
);

COMMENT ON TABLE public.commerce_home_catalog_publications IS
  'Immutable homepage publication snapshots. The existing entries table holds the current public projection and independently editable draft.';

INSERT INTO public.commerce_home_catalog_publications (
  entry_kind, entry_key, version, payload, action, change_note, actor_id, published_at
)
SELECT entry_kind, entry_key, published_version, published_payload, 'legacy',
  '迁移前已生效的版本', NULL, coalesce(published_at, updated_at)
FROM public.commerce_home_catalog_entries
WHERE published_version > 0
ON CONFLICT (entry_kind, entry_key, version) DO NOTHING;

REVOKE ALL ON public.commerce_home_catalog_publications FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.commerce_home_catalog_publications TO service_role;

CREATE OR REPLACE FUNCTION public.apply_commerce_home_catalog_publication(
  p_entry_kind text,
  p_entry_key text,
  p_actor_id uuid,
  p_action text,
  p_expected_version integer,
  p_expected_updated_at timestamptz,
  p_expected_draft jsonb,
  p_target_version integer,
  p_change_note text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_entry public.commerce_home_catalog_entries%ROWTYPE;
  selected_publication public.commerce_home_catalog_publications%ROWTYPE;
  next_payload jsonb;
  next_version integer;
  next_note text;
  applied_at timestamptz;
BEGIN
  IF p_actor_id IS NULL OR p_action IS NULL OR p_action NOT IN ('publish','restore','reset') THEN
    RAISE EXCEPTION 'COMMERCE_HOME_PUBLICATION_INPUT_INVALID';
  END IF;

  SELECT * INTO current_entry
  FROM public.commerce_home_catalog_entries
  WHERE entry_kind = p_entry_kind AND entry_key = p_entry_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'COMMERCE_HOME_ENTRY_MISSING';
  END IF;
  IF current_entry.published_version IS DISTINCT FROM p_expected_version
     OR current_entry.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'COMMERCE_HOME_PUBLICATION_CHANGED';
  END IF;

  IF p_action = 'publish' THEN
    IF current_entry.draft_payload IS DISTINCT FROM p_expected_draft THEN
      RAISE EXCEPTION 'COMMERCE_HOME_PUBLICATION_CHANGED';
    END IF;
    IF current_entry.draft_payload IS NULL
       OR current_entry.draft_payload IS NOT DISTINCT FROM current_entry.published_payload THEN
      RAISE EXCEPTION 'COMMERCE_HOME_DRAFT_MISSING';
    END IF;
    next_payload := current_entry.draft_payload;
    next_note := current_entry.change_note;
  ELSIF p_action = 'restore' THEN
    SELECT * INTO selected_publication
    FROM public.commerce_home_catalog_publications
    WHERE entry_kind = p_entry_kind AND entry_key = p_entry_key AND version = p_target_version;
    IF NOT FOUND OR p_target_version >= current_entry.published_version THEN
      RAISE EXCEPTION 'COMMERCE_HOME_HISTORY_MISSING';
    END IF;
    next_payload := selected_publication.payload;
    next_note := left(coalesce(nullif(btrim(p_change_note), ''), '恢复版本 ' || p_target_version), 200);
  ELSE
    IF current_entry.published_payload IS NULL THEN
      RAISE EXCEPTION 'COMMERCE_HOME_ALREADY_DEFAULT';
    END IF;
    next_payload := NULL;
    next_note := left(coalesce(nullif(btrim(p_change_note), ''), '恢复默认展示'), 200);
  END IF;

  SELECT greatest(
    current_entry.published_version,
    coalesce(max(version), 0)
  ) + 1 INTO next_version
  FROM public.commerce_home_catalog_publications
  WHERE entry_kind = p_entry_kind AND entry_key = p_entry_key;
  applied_at := clock_timestamp();

  INSERT INTO public.commerce_home_catalog_publications (
    entry_kind, entry_key, version, payload, action, source_version, change_note, actor_id, published_at
  ) VALUES (
    p_entry_kind, p_entry_key, next_version, next_payload, p_action,
    CASE WHEN p_action = 'restore' THEN p_target_version ELSE NULL END, next_note, p_actor_id, applied_at
  );

  UPDATE public.commerce_home_catalog_entries
  SET published_payload = next_payload,
      draft_payload = CASE WHEN p_action = 'publish' THEN NULL ELSE current_entry.draft_payload END,
      published_version = next_version,
      published_at = applied_at,
      status = 'active',
      updated_by = p_actor_id,
      updated_at = applied_at,
      change_note = CASE WHEN p_action = 'publish' THEN next_note ELSE current_entry.change_note END
  WHERE entry_kind = p_entry_kind AND entry_key = p_entry_key
  RETURNING * INTO current_entry;
  RETURN to_jsonb(current_entry);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_commerce_home_catalog_publication(
  text, text, uuid, text, integer, timestamptz, jsonb, integer, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_commerce_home_catalog_publication(
  text, text, uuid, text, integer, timestamptz, jsonb, integer, text
) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
