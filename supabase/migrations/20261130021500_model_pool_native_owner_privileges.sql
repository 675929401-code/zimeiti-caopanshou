BEGIN;
-- Native model publication runs as this non-login owner on production.
-- Restored databases may own physical model tables with postgres, so function
-- ownership alone does not confer table privileges or row policies.
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='zimeiti_owner' AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'MODEL_POOL_OWNER_ROLE_CONTRACT_INVALID';
  END IF;
  -- The local isolated development database already owns these tables through
  -- its login owner. Only tolerate login in that existing ownership case.
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='zimeiti_owner' AND rolcanlogin)
     AND EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname IN ('cover_models','video_models','llm_models','chat_models')
       AND pg_get_userbyid(c.relowner)<>'zimeiti_owner') THEN
    RAISE EXCEPTION 'MODEL_POOL_RESTORED_OWNER_MUST_NOT_LOGIN';
  END IF;
  IF EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid WHERE r.rolname='zimeiti_owner') THEN
    RAISE EXCEPTION 'MODEL_POOL_OWNER_MUST_NOT_BE_ASSUMABLE';
  END IF;
  IF EXISTS (SELECT FROM pg_proc p WHERE p.oid='public.publish_platform_configuration_release_atomic(text,uuid,uuid,text,uuid,text)'::regprocedure
    AND (NOT p.prosecdef OR pg_get_userbyid(p.proowner)<>'zimeiti_owner')) THEN
    RAISE EXCEPTION 'MODEL_POOL_PUBLISHER_OWNER_INVALID';
  END IF;
END $guard$;
GRANT SELECT,INSERT,UPDATE ON public.cover_models,public.video_models,public.llm_models,public.chat_models TO zimeiti_owner;
-- No DELETE, no login privilege, no public/member role grants. The existing
-- atomic publisher, pending-credential guard and deferred admission check remain.
DO $policies$
DECLARE tbl text; operation text; policy_name text; existing record;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['cover_models','video_models','llm_models','chat_models'] LOOP
    FOREACH operation IN ARRAY ARRAY['SELECT','INSERT','UPDATE'] LOOP
      policy_name='model_pool_owner_'||lower(operation);
      SELECT * INTO existing FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname=policy_name;
      IF FOUND THEN
        IF existing.cmd<>operation OR existing.roles<>ARRAY['zimeiti_owner']::name[] OR existing.permissive<>'PERMISSIVE'
          OR (operation<>'INSERT' AND existing.qual IS DISTINCT FROM 'true')
          OR (operation<>'SELECT' AND existing.with_check IS DISTINCT FROM 'true') THEN
          RAISE EXCEPTION 'MODEL_POOL_OWNER_POLICY_CONFLICT';
        END IF;
      ELSE
        EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO zimeiti_owner %s',
          policy_name,tbl,operation,CASE operation
            WHEN 'SELECT' THEN 'USING (true)'
            WHEN 'INSERT' THEN 'WITH CHECK (true)'
            ELSE 'USING (true) WITH CHECK (true)' END);
      END IF;
    END LOOP;
  END LOOP;
END $policies$;
COMMIT;
