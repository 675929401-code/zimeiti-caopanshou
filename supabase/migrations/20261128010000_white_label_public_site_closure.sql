-- Preserve the existing brand and domain control plane. Store optional design
-- data alongside the corresponding immutable release and keep old releases readable.
ALTER TABLE public.white_label_profiles
  ADD COLUMN IF NOT EXISTS site_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS site_last_check jsonb;

ALTER TABLE public.white_label_profile_events
  DROP CONSTRAINT IF EXISTS white_label_profile_events_action_check;
ALTER TABLE public.white_label_profile_events
  ADD CONSTRAINT white_label_profile_events_action_check
  CHECK (action IN ('draft_save','domain_verify','publish','public_access'));

CREATE OR REPLACE FUNCTION public.save_white_label_site_draft(
  p_draft jsonb, p_actor_id text, p_request_key text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_receipt jsonb;
  v_appearance jsonb := coalesce(p_draft->'appearance', '{}'::jsonb);
BEGIN
  IF jsonb_typeof(v_appearance) <> 'object'
     OR NOT v_appearance ?& ARRAY['companyName','publicName','welcomeMessage','primary','accent','font','layout']
     OR (v_appearance - ARRAY['companyName','publicName','welcomeMessage','primary','accent','font','layout']) <> '{}'::jsonb
     OR EXISTS (SELECT 1 FROM jsonb_each(v_appearance) item WHERE jsonb_typeof(item.value) <> 'string')
     OR char_length(v_appearance->>'companyName') > 120 OR char_length(v_appearance->>'publicName') > 80
     OR char_length(v_appearance->>'welcomeMessage') > 180
     OR v_appearance->>'primary' !~ '^#[A-Fa-f0-9]{6}$' OR v_appearance->>'accent' !~ '^#[A-Fa-f0-9]{6}$'
     OR v_appearance->>'font' NOT IN ('system','editorial','rounded')
     OR v_appearance->>'layout' NOT IN ('spacious','compact') THEN
    RAISE EXCEPTION 'WHITE_LABEL_REQUEST_INVALID' USING ERRCODE = '22023';
  END IF;

  v_receipt := public.save_white_label_draft_v2_atomic(
    (p_draft->>'profileId')::uuid, (p_draft->>'expectedRevision')::integer,
    p_draft->>'brandName', p_draft->>'brandShortName',
    p_draft->'contact'->>'name', p_draft->'contact'->>'wechat', p_draft->'contact'->>'phone', p_draft->'contact'->>'email',
    p_draft->'domain'->>'requestedHostname', p_draft->'domain'->>'asciiHostname',
    p_draft->'domain'->>'unicodeHostname', p_draft->'domain'->>'expectedTxtName',
    p_draft->>'tokenHash', left(p_draft->>'tokenHash', 8),
    p_draft->>'brandSlogan', p_draft->>'brandDescription', coalesce(p_draft->'assetIds','{}'::jsonb),
    p_actor_id, p_request_key
  );
  IF coalesce((v_receipt->>'replayed')::boolean, false) THEN RETURN v_receipt; END IF;
  UPDATE public.site_brand_releases r
     SET metadata = r.metadata || jsonb_build_object('appearance', v_appearance, 'hasPendingChanges', true)
    FROM public.white_label_profiles p
   WHERE p.profile_id = (v_receipt->>'profileId')::uuid
     AND r.release_id = p.brand_release_id AND r.release_status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'WHITE_LABEL_DRAFT_INVALID' USING ERRCODE = '55000'; END IF;
  RETURN v_receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_white_label_site_admin_state()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_set(base.state, '{profiles}', coalesce((
    SELECT jsonb_agg(entry.value || jsonb_build_object(
      'appearance', coalesce(d.metadata->'appearance', l.metadata->'appearance', '{}'::jsonb),
      'paused', p.site_paused,
      'accessCheck', p.site_last_check,
      'hasPendingDraft', l.release_id IS NULL OR d.metadata->'hasPendingChanges' = 'true'::jsonb
        OR coalesce(d.updated_at > l.published_at, false)
    ) ORDER BY entry.position)
    FROM jsonb_array_elements(base.state->'profiles') WITH ORDINALITY entry(value, position)
    JOIN public.white_label_profiles p ON p.profile_id = (entry.value->>'profileId')::uuid
    LEFT JOIN public.site_brand_releases d ON d.release_id = p.brand_release_id
    LEFT JOIN public.site_brand_releases l ON l.release_id = p.published_release_id
  ), '[]'::jsonb)) || jsonb_build_object('schemaVersion', 3)
  FROM (SELECT public.read_white_label_admin_state() AS state) base
$$;

-- Keep the appearance on the actual release. A later draft save never changes it.
CREATE OR REPLACE FUNCTION public.read_published_white_label_site(p_hostname text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT base.brand || jsonb_build_object(
    'appearance', coalesce(r.metadata->'appearance', '{}'::jsonb))
  FROM (SELECT public.read_published_white_label_brand(p_hostname) AS brand) base
  JOIN public.site_brand_releases r ON r.release_id = (base.brand->>'revisionId')::uuid
  JOIN public.white_label_profiles p ON p.published_release_id = r.release_id
  WHERE NOT p.site_paused
$$;

CREATE OR REPLACE FUNCTION public.record_white_label_site_verification(
  p_profile_id uuid, p_expected_revision integer, p_passed boolean, p_observed_values_hash text,
  p_evidence_sha256 text, p_resolver_name text, p_error_code text, p_actor_id text, p_request_key text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_receipt jsonb;
BEGIN
  v_receipt := public.record_white_label_domain_verification(
    p_profile_id, p_expected_revision, p_passed, p_observed_values_hash,
    p_evidence_sha256, p_resolver_name, p_error_code, p_actor_id, p_request_key
  );
  IF NOT coalesce((v_receipt->>'replayed')::boolean, false) THEN
    UPDATE public.white_label_profiles
       SET lifecycle_status = CASE WHEN p_passed AND published_release_id IS NOT NULL THEN 'published' ELSE lifecycle_status END,
           site_last_check = NULL
     WHERE profile_id = p_profile_id;
    UPDATE public.site_hostnames s SET verification_status = 'revoked', verified_at = NULL
      FROM public.white_label_profiles p
      WHERE p.profile_id = p_profile_id AND p.site_paused AND p.site_key = s.site_key AND p.tenant_key = s.tenant_key;
  END IF;
  RETURN v_receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_white_label_site_access(
  p_profile_id uuid, p_expected_revision integer, p_paused boolean, p_actor_id text, p_request_key text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_profile public.white_label_profiles%ROWTYPE;
  v_receipt jsonb;
  v_action text;
BEGIN
  SELECT * INTO v_profile FROM public.white_label_profiles WHERE profile_id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'WHITE_LABEL_PROFILE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  SELECT action, receipt INTO v_action, v_receipt FROM public.white_label_profile_events WHERE request_key = p_request_key;
  IF FOUND THEN
    IF v_action <> 'public_access' OR v_receipt->>'profileId' <> p_profile_id::text
       OR (v_receipt->>'paused')::boolean IS DISTINCT FROM p_paused THEN
      RAISE EXCEPTION 'WHITE_LABEL_IDEMPOTENCY_KEY_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN v_receipt || jsonb_build_object('replayed', true);
  END IF;
  IF v_profile.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'WHITE_LABEL_REVISION_CONFLICT' USING ERRCODE = '40001';
  END IF;
  IF v_profile.published_release_id IS NULL OR p_paused IS NULL OR char_length(coalesce(p_request_key,'')) NOT BETWEEN 8 AND 200 THEN
    RAISE EXCEPTION 'WHITE_LABEL_REQUEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT p_paused AND NOT EXISTS (
    SELECT 1 FROM public.domain_claims WHERE claim_id = v_profile.domain_claim_id AND claim_status = 'verified'
  ) THEN RAISE EXCEPTION 'WHITE_LABEL_DOMAIN_NOT_VERIFIED' USING ERRCODE = '55000'; END IF;

  UPDATE public.white_label_profiles SET site_paused = p_paused, site_last_check = NULL, revision = revision + 1,
    updated_by = p_actor_id, updated_at = now()
    WHERE profile_id = p_profile_id RETURNING revision INTO v_profile.revision;
  IF p_paused THEN
    UPDATE public.site_hostnames SET verification_status = 'revoked', verified_at = NULL, updated_at = now()
      WHERE site_key = v_profile.site_key AND tenant_key = v_profile.tenant_key;
  ELSE
    UPDATE public.site_hostnames SET verification_status = 'claimed', verified_at = NULL, updated_at = now()
      WHERE site_key = v_profile.site_key AND tenant_key = v_profile.tenant_key AND verification_status = 'revoked';
  END IF;
  v_receipt := jsonb_build_object('profileId', p_profile_id, 'revision', v_profile.revision, 'paused', p_paused);
  INSERT INTO public.white_label_profile_events(profile_id, request_key, action, result, actor_id, receipt)
    VALUES (p_profile_id, p_request_key, 'public_access', 'success', p_actor_id, v_receipt);
  RETURN v_receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_white_label_access_check(
  p_profile_id uuid, p_expected_revision integer, p_access_check jsonb
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.white_label_profiles SET site_last_check = p_access_check
    WHERE profile_id = p_profile_id AND revision = p_expected_revision
      AND coalesce(published_release_id::text,'') = coalesce(p_access_check->>'publishedReleaseId','');
  IF NOT FOUND THEN RAISE EXCEPTION 'WHITE_LABEL_REVISION_CONFLICT' USING ERRCODE = '40001'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_white_label_draft_asset(p_profile_id uuid, p_asset_id uuid)
RETURNS TABLE(id uuid, storage_provider text, storage_key text, sha256 text, mime_type text, bytes integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.asset_id, a.storage_provider, a.storage_key, a.sha256, a.mime_type, a.bytes
  FROM public.white_label_assets a
  JOIN public.white_label_profiles p ON p.profile_id = a.profile_id
  WHERE a.profile_id = p_profile_id AND a.asset_id = p_asset_id AND a.deleted_at IS NULL
    AND p.draft_asset_ids->>a.purpose = a.asset_id::text
$$;

REVOKE ALL ON FUNCTION
  public.save_white_label_site_draft(jsonb,text,text),
  public.read_white_label_site_admin_state(),
  public.read_published_white_label_site(text),
  public.record_white_label_site_verification(uuid,integer,boolean,text,text,text,text,text,text),
  public.set_white_label_site_access(uuid,integer,boolean,text,text),
  public.record_white_label_access_check(uuid,integer,jsonb),
  public.read_white_label_draft_asset(uuid,uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.save_white_label_site_draft(jsonb,text,text),
  public.read_white_label_site_admin_state(),
  public.read_published_white_label_site(text),
  public.record_white_label_site_verification(uuid,integer,boolean,text,text,text,text,text,text),
  public.set_white_label_site_access(uuid,integer,boolean,text,text),
  public.record_white_label_access_check(uuid,integer,jsonb),
  public.read_white_label_draft_asset(uuid,uuid)
TO service_role;

NOTIFY pgrst, 'reload schema';
