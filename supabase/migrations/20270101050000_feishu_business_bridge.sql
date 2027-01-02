BEGIN;
CREATE TABLE IF NOT EXISTS public.feishu_account_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_key text NOT NULL, union_id text NOT NULL,
  user_id text NOT NULL REFERENCES public.users(id), auth_session_id text NOT NULL,
  step_up_hash text, expires_at timestamptz NOT NULL, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_key,union_id)
);
CREATE TABLE IF NOT EXISTS public.feishu_bridge_nonces (
  nonce uuid PRIMARY KEY, actor_hash text NOT NULL, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.feishu_export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), binding_id uuid NOT NULL REFERENCES public.feishu_account_bindings(id),
  user_id text NOT NULL REFERENCES public.users(id), request_key text NOT NULL, dataset text NOT NULL,
  criteria jsonb NOT NULL, state text NOT NULL CHECK(state IN ('pending','running','completed','failed','expired')),
  row_count integer, payload jsonb, error_code text, expires_at timestamptz NOT NULL,
  lease_id uuid NOT NULL DEFAULT gen_random_uuid(), lease_until timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  UNIQUE(binding_id,request_key)
);
CREATE TABLE IF NOT EXISTS public.feishu_bridge_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_hash text NOT NULL,
  user_id text, operation text NOT NULL, resource_id text, outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feishu_account_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feishu_bridge_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feishu_export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feishu_bridge_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feishu_account_bindings, public.feishu_bridge_nonces, public.feishu_export_jobs, public.feishu_bridge_audit FROM anon, authenticated;
GRANT ALL ON public.feishu_account_bindings, public.feishu_bridge_nonces, public.feishu_export_jobs, public.feishu_bridge_audit TO service_role;
GRANT USAGE,SELECT ON SEQUENCE public.feishu_bridge_audit_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.claim_feishu_export(p_binding uuid,p_user text,p_key text,p_dataset text,p_criteria jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE j public.feishu_export_jobs; inserted integer;
BEGIN
  INSERT INTO public.feishu_export_jobs(binding_id,user_id,request_key,dataset,criteria,state,expires_at,lease_until)
    VALUES(p_binding,p_user,p_key,p_dataset,p_criteria,'running',now()+interval '24 hours',now()+interval '5 minutes')
    ON CONFLICT(binding_id,request_key) DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  SELECT * INTO j FROM public.feishu_export_jobs WHERE binding_id=p_binding AND request_key=p_key FOR UPDATE;
  IF j.user_id<>p_user OR j.dataset<>p_dataset OR j.criteria<>p_criteria THEN RAISE EXCEPTION 'request_conflict'; END IF;
  IF inserted=1 THEN RETURN to_jsonb(j)||jsonb_build_object('claimed',true); END IF;
  IF (j.state='completed' AND j.expires_at>now()) OR (j.state='running' AND j.lease_until>now()) THEN
    RETURN to_jsonb(j)-'payload'||jsonb_build_object('claimed',false);
  END IF;
  UPDATE public.feishu_export_jobs SET state='running',payload=NULL,error_code=NULL,
    lease_id=gen_random_uuid(),lease_until=now()+interval '5 minutes',expires_at=now()+interval '24 hours'
    WHERE id=j.id RETURNING * INTO j;
  RETURN to_jsonb(j)||jsonb_build_object('claimed',true);
END $$;
REVOKE ALL ON FUNCTION public.claim_feishu_export(uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_feishu_export(uuid,text,text,text,jsonb) TO service_role;
CREATE INDEX IF NOT EXISTS feishu_bindings_user_idx ON public.feishu_account_bindings(user_id);
CREATE INDEX IF NOT EXISTS feishu_export_jobs_user_idx ON public.feishu_export_jobs(user_id,created_at DESC);
CREATE OR REPLACE FUNCTION public.maintain_feishu_bridge()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE expired integer; stalled integer;
BEGIN
  UPDATE public.feishu_export_jobs SET state='expired',payload=NULL WHERE expires_at<=now() AND (state<>'expired' OR payload IS NOT NULL);
  GET DIAGNOSTICS expired=ROW_COUNT;
  UPDATE public.feishu_export_jobs SET state='failed',payload=NULL,error_code='LEASE_EXPIRED' WHERE state='running' AND lease_until<=now();
  GET DIAGNOSTICS stalled=ROW_COUNT;
  DELETE FROM public.feishu_bridge_nonces WHERE expires_at<now()-interval '7 days';
  RETURN jsonb_build_object('expiredArtifacts',expired,'stalledJobs',stalled);
END $$;
REVOKE ALL ON FUNCTION public.maintain_feishu_bridge() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maintain_feishu_bridge() TO service_role;

-- A single PostgreSQL snapshot supplies every export page. No contact details,
-- passwords, configuration secrets, conversation contents, or provider responses.
CREATE OR REPLACE FUNCTION public.feishu_business_snapshot(p_dataset text,p_start date,p_end date,p_roster text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; lo timestamptz := p_start::timestamp AT TIME ZONE 'Asia/Shanghai';
  hi timestamptz := (p_end+1)::timestamp AT TIME ZONE 'Asia/Shanghai';
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>365 THEN RAISE EXCEPTION 'range_invalid'; END IF;
  IF p_dataset='members' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO result FROM (
      SELECT u.id,u.display_name,u.member_status,u.is_active,u.created_at,u.credits,u.cash_balance
      FROM public.users u WHERE u.id=ANY(p_roster) AND u.role<>'admin'
      AND u.created_at>=lo AND u.created_at<hi ORDER BY u.id LIMIT 50001
    )x;
  ELSIF p_dataset='transactions' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.wallet,x.id),'[]') INTO result FROM (
      SELECT id::text,user_id::text,'cash'::text wallet,type,amount,created_at FROM public.cash_transactions
        WHERE created_at>=lo AND created_at<hi
      UNION ALL
      SELECT id::text,user_id::text,'credits'::text wallet,type,amount,created_at FROM public.credit_transactions
        WHERE created_at>=lo AND created_at<hi
      ORDER BY created_at,wallet,id LIMIT 50001
    )x;
  ELSIF p_dataset='revenue' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]') INTO result FROM (
      SELECT id::text,user_id::text,model_id,record_type,task_id,created_at,cost_price,selling_price,
        CASE WHEN cost_price IS NULL OR selling_price IS NULL THEN NULL ELSE selling_price-cost_price END profit,
        credits_charged,cash_charged
      FROM public.revenue_records WHERE billing_exempt=false AND created_at>=lo AND created_at<hi
      ORDER BY created_at,id LIMIT 50001
    )x;
  ELSIF p_dataset='summary' THEN
    SELECT public.admin_operating_dashboard(p_roster,p_start,p_end,true) || jsonb_build_object(
      'wallets',(SELECT jsonb_build_object('credits',coalesce(sum(credits),0),'cash',coalesce(sum(cash_balance),0)) FROM public.users WHERE id=ANY(p_roster)),
      'revenue',(SELECT jsonb_build_object('count',count(*),'selling',coalesce(sum(selling_price),0),'knownCost',coalesce(sum(cost_price),0),
        'missingCostRows',count(*) FILTER(WHERE cost_price IS NULL),
        'profit',CASE WHEN count(*) FILTER(WHERE cost_price IS NULL OR selling_price IS NULL)>0 THEN NULL ELSE coalesce(sum(selling_price-cost_price),0) END)
        FROM public.revenue_records WHERE billing_exempt=false AND created_at>=lo AND created_at<hi)
    ) INTO result;
  ELSE RAISE EXCEPTION 'dataset_invalid'; END IF;
  IF jsonb_typeof(result)='array' AND jsonb_array_length(result)>50000 THEN RAISE EXCEPTION 'export_too_large'; END IF;
  RETURN jsonb_build_object('dataset',p_dataset,'start',p_start,'end',p_end,'timezone','Asia/Shanghai',
    'generatedAt',statement_timestamp(),'snapshot',result,'source','自媒体操盘手原业务数据库；会员经营口径不含管理员，钱包流水与计费收益包含管理员真实记录');
END $$;
REVOKE ALL ON FUNCTION public.feishu_business_snapshot(text,date,date,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.feishu_business_snapshot(text,date,date,text[]) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
