BEGIN;

-- A member who was already formal before tracking began must not become a
-- first conversion merely because they renew or reactivate in a later window.
CREATE TABLE public.member_first_formal_observations (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  first_formal_at timestamptz
);
ALTER TABLE public.member_first_formal_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_first_formal_observations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.member_first_formal_observations TO service_role;

LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
WITH history(uid,stamp) AS (
  SELECT user_id::text,created_at FROM public.member_activation_events WHERE member_status='active'
  UNION ALL SELECT user_id::text,created_at FROM public.member_package_assignments WHERE membership_status='active'
  UNION ALL SELECT invitee_id::text,activated_at FROM public.invitation_records WHERE invitee_activated AND activated_at IS NOT NULL
  UNION ALL SELECT used_by::text,used_at FROM public.cami_codes WHERE is_used AND used_at IS NOT NULL AND profile_key IS NULL AND package_assignment_id IS NULL
)
INSERT INTO public.member_first_formal_observations(user_id,first_formal_at)
SELECT u.id,min(h.stamp) FROM public.users u LEFT JOIN history h ON h.uid=u.id
WHERE h.stamp IS NOT NULL OR u.member_status IN ('active','expired')
GROUP BY u.id;

CREATE FUNCTION public.record_member_first_formal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.member_first_formal_observations(user_id,first_formal_at)
  VALUES (NEW.id,CASE WHEN TG_OP='INSERT' THEN coalesce(NEW.created_at,statement_timestamp()) ELSE statement_timestamp() END)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_member_first_formal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER observe_first_formal_on_insert AFTER INSERT ON public.users
FOR EACH ROW WHEN (NEW.member_status='active') EXECUTE FUNCTION public.record_member_first_formal();
CREATE TRIGGER observe_first_formal_on_change AFTER UPDATE OF member_status ON public.users
FOR EACH ROW WHEN (NEW.member_status='active' AND OLD.member_status IS DISTINCT FROM NEW.member_status)
EXECUTE FUNCTION public.record_member_first_formal();

CREATE OR REPLACE FUNCTION public.admin_operating_dashboard(
  p_members text[], p_start date, p_end date, p_finance boolean
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
WITH bounds AS (
  SELECT p_start::timestamp AT TIME ZONE 'Asia/Shanghai' AS lo,
         (p_end + 1)::timestamp AT TIME ZONE 'Asia/Shanghai' AS hi
), members AS MATERIALIZED (
  SELECT u.id, u.created_at,
    CASE WHEN u.member_status IN ('active','trial') AND u.member_expires_at <= now() THEN 'expired'
         ELSE coalesce(u.member_status,'inactive') END AS membership
  FROM public.users u
  WHERE u.id = ANY(p_members) AND u.role <> 'admin' AND u.status IS DISTINCT FROM 'retired_fixture'
), first_formal AS (
  SELECT f.user_id AS uid,f.first_formal_at AS stamp
  FROM public.member_first_formal_observations f JOIN members m ON m.id=f.user_id
  WHERE f.first_formal_at IS NOT NULL
), orders AS MATERIALIZED (
  SELECT o.trade_order_id,m.id uid,coalesce(o.paid_at,o.provider_confirmed_at) stamp,
         coalesce(o.provider_paid_amount,o.amount) amount,o.type,o.status,o.refunded_at,o.provider_refund_amount
  FROM public.payment_orders o JOIN members m ON m.id=o.user_id::text
  WHERE o.type IN ('cash','credits') AND o.status IN ('paid','refunded')
    AND coalesce(o.paid_at,o.provider_confirmed_at) IS NOT NULL
), refunds AS (
  SELECT o.uid,coalesce(a.completed_at,o.refunded_at) stamp,
         coalesce(a.provider_refund_amount,o.provider_refund_amount,a.paid_amount,o.amount) amount
  FROM orders o
  LEFT JOIN LATERAL (
    SELECT r.completed_at,r.provider_refund_amount,r.paid_amount FROM public.payment_refund_attempts r
    WHERE r.trade_order_id=o.trade_order_id AND r.state='completed' ORDER BY r.completed_at LIMIT 1
  ) a ON true
  WHERE p_finance AND (a.completed_at IS NOT NULL OR o.status='refunded')
), jobs AS MATERIALIZED (
  -- Each source is a logical submission table with an idempotency key, never its poll/transition log.
  SELECT m.id uid,t.created_at stamp,'对话' category,
    CASE t.state WHEN 'succeeded' THEN 'delivered' WHEN 'failed' THEN 'failed' WHEN 'running' THEN 'running' ELSE 'unknown' END outcome
  FROM public.llm_request_attempts t JOIN members m ON m.id=t.user_id CROSS JOIN bounds
  WHERE t.created_at>=lo AND t.created_at<hi AND (t.conversation_id IS NOT NULL OR t.client_request_id ~ '^llm_[0-9a-fA-F-]{36}$')
  UNION ALL SELECT m.id,t.created_at,'图片',
    CASE WHEN t.state='completed' AND t.delivery_state='delivered' THEN 'delivered'
         WHEN t.state='failed_unknown' AND t.response->>'schema'='image_request_rejection.v1' AND t.response->>'payloadFingerprint'=t.payload_fingerprint THEN 'failed'
         WHEN t.state IN ('intent','completed') THEN 'running' ELSE 'unknown' END
  FROM public.image_generation_requests t JOIN members m ON m.id=t.user_id CROSS JOIN bounds WHERE t.created_at>=lo AND t.created_at<hi
  UNION ALL SELECT m.id,t.created_at,'视频',
    CASE WHEN t.status='completed' AND coalesce(nullif(t.storage_url,''),nullif(t.video_url,''),nullif(t.provider_result_url,'')) IS NOT NULL THEN 'delivered'
         WHEN t.status IN ('failed','expired') THEN 'failed' WHEN t.status IN ('cancelled','canceled') THEN 'cancelled'
         WHEN t.billing_state IN ('submission_unknown','reconciliation_required') THEN 'unknown'
         WHEN t.status IN ('pending','queued','processing','running','submitted','submitting') THEN 'running' ELSE 'unknown' END
  FROM public.video_tasks t JOIN members m ON m.id=t.user_id::text CROSS JOIN bounds WHERE t.created_at>=lo AND t.created_at<hi
  UNION ALL SELECT m.id,t.started_at,'语音',
    CASE t.state WHEN 'completed' THEN 'delivered' WHEN 'refunded' THEN 'failed' WHEN 'submitting' THEN 'running' ELSE 'unknown' END
  FROM public.voice_generation_requests t JOIN members m ON m.id=t.user_id CROSS JOIN bounds WHERE t.started_at>=lo AND t.started_at<hi
  UNION ALL SELECT m.id,t.created_at,'文案提取与分段',
    CASE t.state WHEN 'succeeded' THEN 'delivered' WHEN 'failed' THEN 'failed' WHEN 'running' THEN 'running' ELSE 'unknown' END
  FROM public.extraction_attempts t JOIN members m ON m.id=t.user_id CROSS JOIN bounds WHERE t.created_at>=lo AND t.created_at<hi
), events(uid,stamp,k,amount,outcome) AS (
  SELECT uid,stamp,'job',0::numeric,outcome FROM jobs
  UNION ALL SELECT id,created_at,'registered',0,NULL FROM members
  UNION ALL SELECT uid,stamp,'formal',0,NULL FROM first_formal
  UNION ALL SELECT m.id,l.created_at,'action',0,NULL FROM public.login_logs l JOIN members m ON m.id=l.user_id WHERE l.status='success'
  UNION ALL SELECT m.id,c.created_at,'action',0,NULL FROM public.conversation_messages c JOIN members m ON m.id=c.user_id::text WHERE c.role='user'
  UNION ALL SELECT m.id,s.created_at,'action',0,NULL FROM public.storyboard_projects s JOIN members m ON m.id=s.owner_id::text
  UNION ALL SELECT m.id,s.created_at,'action',0,NULL FROM public.short_drama_projects s JOIN members m ON m.id=s.user_id::text
  UNION ALL SELECT uid,stamp,'paid',amount,type FROM orders
  UNION ALL SELECT uid,stamp,'refund',amount,NULL FROM refunds
  UNION ALL SELECT m.id,t.created_at,
    CASE WHEN t.metadata->>'source'='admin_manual' THEN 'manualCredits' ELSE 'gift' END,t.amount,NULL
  FROM public.credit_transactions t JOIN members m ON m.id=t.user_id::text WHERE p_finance
    AND (t.metadata->>'source'='admin_manual' OR (t.amount>0 AND t.type='topup' AND t.metadata->>'source' IN ('cami_redeem','member_package','invitation_reward')))
  UNION ALL SELECT m.id,t.created_at,'manualCash',
    CASE WHEN t.type IN ('charge','consume','consumption') THEN -abs(t.amount) ELSE t.amount END,NULL
  FROM public.cash_transactions t JOIN members m ON m.id=t.user_id::text WHERE p_finance AND t.metadata->>'source'='admin_manual'
), calendar AS (
  SELECT p_start+i AS day FROM generate_series(0,p_end-p_start) i
), dated AS (
  SELECT e.*,(e.stamp AT TIME ZONE 'Asia/Shanghai')::date AS day FROM events e CROSS JOIN bounds WHERE stamp>=lo AND stamp<hi
), metrics AS (
  SELECT c.day AS day, grouping(c.day) AS whole,
    jsonb_build_object(
      'newMembers',count(*) FILTER (WHERE k='registered'),'firstFormal',count(*) FILTER (WHERE k='formal'),
      'active',count(DISTINCT uid) FILTER (WHERE k IN ('job','action','paid')),
      'creators',count(DISTINCT uid) FILTER (WHERE k='job'),'jobs',count(*) FILTER (WHERE k='job'),
      'delivered',count(*) FILTER (WHERE k='job' AND outcome='delivered'),'failed',count(*) FILTER (WHERE k='job' AND outcome='failed'),
      'running',count(*) FILTER (WHERE k='job' AND outcome='running'),'unknown',count(*) FILTER (WHERE k='job' AND outcome='unknown'),
      'cancelled',count(*) FILTER (WHERE k='job' AND outcome='cancelled'),
      'finance', CASE WHEN p_finance THEN jsonb_build_object(
        'paid',coalesce(sum(amount) FILTER (WHERE k='paid'),0),'payers',count(DISTINCT uid) FILTER (WHERE k='paid'),
        'payments',count(*) FILTER (WHERE k='paid'),'cashPaid',coalesce(sum(amount) FILTER (WHERE k='paid' AND outcome='cash'),0),
        'creditsPaid',coalesce(sum(amount) FILTER (WHERE k='paid' AND outcome='credits'),0),
        'refund',coalesce(sum(amount) FILTER (WHERE k='refund'),0),'refunds',count(*) FILTER (WHERE k='refund'),
        'net',coalesce(sum(CASE WHEN k='paid' THEN amount WHEN k='refund' THEN -amount END),0),
        'gift',coalesce(sum(amount) FILTER (WHERE k='gift'),0),'manualCash',coalesce(sum(amount) FILTER (WHERE k='manualCash'),0),
        'manualCredits',coalesce(sum(amount) FILTER (WHERE k='manualCredits'),0)) END
    ) value
  FROM calendar c LEFT JOIN dated e ON e.day=c.day GROUP BY GROUPING SETS ((c.day),())
)
SELECT jsonb_build_object(
  'members',(SELECT jsonb_build_object('total',count(*),'formal',count(*) FILTER (WHERE membership='active'),
    'trial',count(*) FILTER (WHERE membership='trial'),'inactive',count(*) FILTER (WHERE membership='inactive'),
    'expired',count(*) FILTER (WHERE membership='expired'),
    'undatedFormal',count(*) FILTER (WHERE membership='active' AND NOT EXISTS (SELECT 1 FROM first_formal f WHERE f.uid=members.id))) FROM members),
  'period',(SELECT value FROM metrics WHERE whole=1),
  'days',(SELECT jsonb_agg(value || jsonb_build_object('date',day) ORDER BY day) FROM metrics WHERE whole=0),
  'lifetimePaid',CASE WHEN p_finance THEN (SELECT coalesce(sum(amount),0) FROM orders) END,
  'categories',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.jobs DESC,x.category) FROM
    (SELECT category,count(*) jobs,count(DISTINCT uid) creators,count(*) FILTER (WHERE outcome='delivered') delivered FROM jobs GROUP BY category) x),'[]'::jsonb)
);
$$;
REVOKE ALL ON FUNCTION public.admin_operating_dashboard(text[],date,date,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_operating_dashboard(text[],date,date,boolean) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
