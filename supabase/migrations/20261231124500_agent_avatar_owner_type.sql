-- Only compare the avatar owner UUID in the actor's text representation.
-- Preserve the ownership, asset, permission, expiry and revision checks.
DO $patch$
DECLARE
  p pg_proc%ROWTYPE;
  updated pg_proc%ROWTYPE;
  body text;
  stmt text;
BEGIN
  SELECT * INTO STRICT p FROM pg_proc WHERE oid='public.apply_agent_catalog_publication_v1(text,text,jsonb,jsonb,text,jsonb)'::regprocedure;
  IF p.prosecdef OR NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.user_files'::regclass
       AND attname='user_id' AND atttypid='uuid'::regtype AND NOT attisdropped) THEN
    RAISE EXCEPTION 'UNEXPECTED_PUBLICATION_CONTEXT';
  END IF;
  IF encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') = '386c1c8b8fd620ebccb8eaef563935d68ec267b1f962a1ad9e6785e23a00d001' THEN
    RETURN;
  END IF;
  IF encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') <> 'adce1c197ddc88308fa6a90592788be9900d79af38224447af8ced2a72a76a70' THEN
    RAISE EXCEPTION 'UNEXPECTED_INITIAL_PUBLICATION_FUNCTION';
  END IF;
  body := replace(replace(p.prosrc,chr(13),''),'f.user_id=p_actor AND f.storage_key=v_asset','f.user_id::text=p_actor AND f.storage_key=v_asset');
  IF encode(sha256(convert_to(body,'UTF8')),'hex') <> '386c1c8b8fd620ebccb8eaef563935d68ec267b1f962a1ad9e6785e23a00d001' THEN
    RAISE EXCEPTION 'UNEXPECTED_ASSET_OWNERSHIP_PATCH';
  END IF;
  stmt := pg_get_functiondef(p.oid);
  EXECUTE replace(stmt,p.prosrc,body);
  SELECT * INTO STRICT updated FROM pg_proc WHERE oid=p.oid;
  IF updated.prosrc<>body OR updated.proowner<>p.proowner OR updated.proacl IS DISTINCT FROM p.proacl
     OR updated.proconfig IS DISTINCT FROM p.proconfig OR updated.prosecdef<>p.prosecdef THEN
    RAISE EXCEPTION 'PUBLICATION_FUNCTION_IDENTITY_CHANGED';
  END IF;
END
$patch$;
