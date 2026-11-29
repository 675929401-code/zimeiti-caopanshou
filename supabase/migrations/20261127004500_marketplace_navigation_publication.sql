BEGIN;

CREATE TABLE public.marketplace_navigation_revisions (
  revision bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('draft', 'publish', 'rollback')),
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array' AND jsonb_array_length(entries) BETWEEN 9 AND 40),
  base_revision bigint NOT NULL CHECK (base_revision >= 0),
  source_revision bigint CHECK (source_revision >= 0),
  actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 64),
  request_id uuid NOT NULL UNIQUE,
  request_signature jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.marketplace_navigation_identities (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 48),
  feature_key text NOT NULL CHECK (length(feature_key) BETWEEN 1 AND 48),
  route text NOT NULL CHECK (length(route) BETWEEN 1 AND 160)
);

ALTER TABLE public.marketplace_navigation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_navigation_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_navigation_revisions, public.marketplace_navigation_identities FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.read_marketplace_navigation_state(p_admin boolean DEFAULT false)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  WITH published AS (
    SELECT * FROM public.marketplace_navigation_revisions
    WHERE kind IN ('publish', 'rollback') ORDER BY revision DESC LIMIT 1
  ), draft AS (
    SELECT * FROM public.marketplace_navigation_revisions
    WHERE p_admin AND kind = 'draft' AND revision > coalesce((SELECT revision FROM published), 0)
    ORDER BY revision DESC LIMIT 1
  ), history AS (
    SELECT revision, kind, base_revision, source_revision, created_at
    FROM public.marketplace_navigation_revisions
    WHERE p_admin AND kind IN ('publish', 'rollback') ORDER BY revision DESC LIMIT 20
  )
  SELECT jsonb_build_object(
    'published', (SELECT to_jsonb(p) - 'request_signature' - 'request_id' - 'actor_id' FROM published p),
    'draft', (SELECT to_jsonb(d) - 'request_signature' - 'request_id' - 'actor_id' FROM draft d),
    'history', coalesce((SELECT jsonb_agg(h ORDER BY h.revision DESC) FROM history h), '[]'::jsonb)
  );
$$;

CREATE FUNCTION public.apply_marketplace_navigation_revision(
  p_action text,
  p_actor_id text,
  p_request_id uuid,
  p_expected_published bigint,
  p_expected_draft bigint,
  p_target_revision bigint,
  p_entries jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_published public.marketplace_navigation_revisions%ROWTYPE;
  v_draft public.marketplace_navigation_revisions%ROWTYPE;
  v_target public.marketplace_navigation_revisions%ROWTYPE;
  v_replay public.marketplace_navigation_revisions%ROWTYPE;
  v_live_revision bigint;
  v_source_revision bigint;
  v_entries jsonb;
  v_revision bigint;
  v_signature jsonb;
BEGIN
  IF coalesce(p_action, '') NOT IN ('draft', 'publish', 'rollback')
    OR coalesce(length(p_actor_id), 0) NOT BETWEEN 1 AND 64 OR p_request_id IS NULL
    OR coalesce(p_expected_published, -1) < 0 OR coalesce(p_expected_draft, -1) < 0 THEN
    RETURN jsonb_build_object('code', 'NAVIGATION_INVALID_REQUEST');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('marketplace_navigation', 0));
  v_signature := jsonb_build_array(p_action, p_expected_published, p_expected_draft, p_target_revision, p_entries);
  SELECT * INTO v_replay FROM public.marketplace_navigation_revisions WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_replay.actor_id = p_actor_id AND v_replay.request_signature = v_signature THEN
      RETURN jsonb_build_object('revision', v_replay.revision, 'replayed', true);
    END IF;
    RETURN jsonb_build_object('code', 'NAVIGATION_REQUEST_CONFLICT');
  END IF;

  SELECT * INTO v_published FROM public.marketplace_navigation_revisions
    WHERE kind IN ('publish', 'rollback') ORDER BY revision DESC LIMIT 1;
  v_live_revision := coalesce(v_published.revision, 0);
  SELECT * INTO v_draft FROM public.marketplace_navigation_revisions
    WHERE kind = 'draft' AND revision > v_live_revision ORDER BY revision DESC LIMIT 1;
  IF v_live_revision <> p_expected_published OR coalesce(v_draft.revision, 0) <> p_expected_draft THEN
    RETURN jsonb_build_object('code', 'NAVIGATION_REVISION_CONFLICT');
  END IF;

  IF p_action = 'draft' THEN
    IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN
      RETURN jsonb_build_object('code', 'NAVIGATION_INVALID_ENTRIES');
    END IF;
    IF jsonb_array_length(p_entries) NOT BETWEEN 9 AND 40 OR EXISTS (
      SELECT FROM jsonb_array_elements(p_entries) AS item(entry)
      LEFT JOIN public.marketplace_navigation_identities known ON known.key = entry->>'key'
      WHERE known.key IS NOT NULL AND
        (known.feature_key IS DISTINCT FROM entry->>'featureKey' OR known.route IS DISTINCT FROM entry->>'route')
    ) OR EXISTS (
      SELECT FROM jsonb_array_elements(coalesce(v_draft.entries, v_published.entries, '[]')) AS old(entry)
      WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(p_entries) AS candidate(item)
        WHERE item->>'key' = entry->>'key')
    ) THEN
      RETURN jsonb_build_object('code', 'NAVIGATION_IDENTITY_CONFLICT');
    END IF;
    v_entries := p_entries;
    INSERT INTO public.marketplace_navigation_identities (key, feature_key, route)
      SELECT item->>'key', item->>'featureKey', item->>'route'
      FROM jsonb_array_elements(v_entries) AS candidate(item)
      ON CONFLICT (key) DO NOTHING;
  ELSIF p_action = 'publish' THEN
    IF v_draft.revision IS NULL OR p_target_revision IS DISTINCT FROM v_draft.revision
      OR v_draft.base_revision <> v_live_revision THEN
      RETURN jsonb_build_object('code', 'NAVIGATION_DRAFT_CONFLICT');
    END IF;
    v_source_revision := v_draft.revision;
    v_entries := v_draft.entries;
  ELSE
    IF p_target_revision = v_live_revision OR p_target_revision IS NULL OR p_target_revision < 0 THEN
      RETURN jsonb_build_object('code', 'NAVIGATION_ROLLBACK_UNAVAILABLE');
    ELSIF p_target_revision = 0 THEN
      v_entries := p_entries;
    ELSE
      SELECT * INTO v_target FROM public.marketplace_navigation_revisions
        WHERE revision = p_target_revision AND kind IN ('publish', 'rollback');
      IF NOT FOUND THEN RETURN jsonb_build_object('code', 'NAVIGATION_ROLLBACK_UNAVAILABLE'); END IF;
      v_entries := v_target.entries;
    END IF;
    v_source_revision := p_target_revision;
  END IF;

  INSERT INTO public.marketplace_navigation_revisions (
    kind, entries, base_revision, source_revision, actor_id, request_id, request_signature
  ) VALUES (
    p_action, v_entries, v_live_revision, v_source_revision, p_actor_id, p_request_id, v_signature
  ) RETURNING revision INTO v_revision;
  RETURN jsonb_build_object('revision', v_revision, 'replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.read_marketplace_navigation_state(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_marketplace_navigation_revision(text, text, uuid, bigint, bigint, bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_marketplace_navigation_state(boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_marketplace_navigation_revision(text, text, uuid, bigint, bigint, bigint, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
