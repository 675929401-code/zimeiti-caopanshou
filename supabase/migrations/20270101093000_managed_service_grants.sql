-- Restrict only the reviewed service objects. No member or model rows are changed.
DO $repair$
DECLARE
  signature regprocedure := 'public.remove_single_model_configuration(uuid,text,text,timestamptz,text,uuid,text,text,jsonb)'::regprocedure;
  s regclass;
BEGIN
  PERFORM set_config('lock_timeout','3s',true);
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid=signature AND prosecdef
    AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex') =
      'df1137e84f1415b5b1d787ddb484b7a794dc3dd0765813e7f2223cc503a2c6be'
  ) OR NOT has_function_privilege('service_role',signature,'EXECUTE') THEN
    RAISE EXCEPTION 'UNEXPECTED_MODEL_REMOVAL_DEFINITION_OR_AUTHORITY';
  END IF;
  REVOKE EXECUTE ON FUNCTION public.remove_single_model_configuration(uuid,text,text,timestamptz,text,uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
  IF has_function_privilege('anon',signature,'EXECUTE') OR has_function_privilege('authenticated',signature,'EXECUTE')
     OR NOT has_function_privilege('service_role',signature,'EXECUTE') THEN
    RAISE EXCEPTION 'MODEL_REMOVAL_GRANT_REVIEW';
  END IF;
  FOREACH s IN ARRAY ARRAY['public.provider_dispatch_slots_seq_seq'::regclass,'public.user_preference_events_id_seq'::regclass,'public.feishu_bridge_audit_id_seq'::regclass] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=s AND relkind='S') THEN RAISE EXCEPTION 'MISSING_EXPECTED_SEQUENCE'; END IF;
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated',s);
    IF has_sequence_privilege('anon',s,'SELECT,USAGE,UPDATE') OR has_sequence_privilege('authenticated',s,'SELECT,USAGE,UPDATE') THEN
      RAISE EXCEPTION 'SEQUENCE_GRANTS_UNCONFIRMED';
    END IF;
    IF NOT has_sequence_privilege('service_role',s,'USAGE') THEN
      RAISE EXCEPTION 'SERVICE_SEQUENCE_ACCESS_REQUIRED';
    END IF;
  END LOOP;
  -- The production role inherits broader default grants than local development.
  REVOKE ALL ON public.operation_fault_resolutions, public.feishu_account_bindings, public.feishu_bridge_nonces,
    public.feishu_export_jobs, public.feishu_bridge_audit FROM service_role;
  GRANT SELECT, INSERT, UPDATE ON public.operation_fault_resolutions TO service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.feishu_account_bindings, public.feishu_bridge_nonces,
    public.feishu_export_jobs, public.feishu_bridge_audit TO service_role;
END
$repair$;
