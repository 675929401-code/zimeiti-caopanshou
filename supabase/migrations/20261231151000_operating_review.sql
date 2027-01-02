-- Only the authenticated backend may query these restricted projections.
-- The recorder remains anonymous and optional. No changes to historic events or ledger rows.
create table public.operation_fault_resolutions (
  fingerprint text primary key check (fingerprint ~ '^[a-f0-9]{64}$'),
  fixed_version text not null check (fixed_version ~ '^[A-Za-z0-9._-]{1,128}$'),
  fixed_at timestamptz not null default clock_timestamp(),
  fixed_by text not null
);
alter table public.operation_fault_resolutions enable row level security;
revoke all on public.operation_fault_resolutions from public,anon,authenticated;
grant select,insert,update on public.operation_fault_resolutions to service_role;
create index if not exists operation_fault_incident_idx on public.operation_flight_events(error_fingerprint,created_at desc)
  where metadata->>'capture'='fault-v1';

-- Extend the existing allowlist without reintroducing free text or user identifiers.
do $migration$
declare def text := pg_get_functiondef('public.normalize_operation_fault_event'::regproc);
begin
  if position('NEW.metadata := safe_metadata;' in def)=0 then raise exception 'fault contract changed'; end if;
  execute replace(def,'NEW.metadata := safe_metadata;', $patch$
    if NEW.metadata->>'page' in ('admin','profile','video','image','storyboard','storyboard-workbench','commerce','cover','voice','media-history','tools','payment','chat','publish-center','login','home','other') then
      safe_metadata := safe_metadata || jsonb_build_object('page',NEW.metadata->>'page');
    end if;
    if NEW.domain='video' and NEW.metadata->>'record_id' ~ '^vt_[a-f0-9]{40}$' then
      safe_metadata := safe_metadata || jsonb_build_object('task_id',NEW.metadata->>'record_id');
    end if;
    if NEW.source='database' then
      begin
        value := current_setting('request.headers',true)::jsonb->>'x-runtime-build';
        if value ~ '^[A-Za-z0-9_-]{1,128}$' then NEW.build_id:=value; end if;
        value := current_setting('request.headers',true)::jsonb->>'x-runtime-version';
        if value ~ '^[A-Za-z0-9._-]{1,128}$' then NEW.source_version:=value; end if;
      exception when others then null;
      end;
    end if;
    NEW.metadata := safe_metadata;
  $patch$);
end $migration$;

create function public.review_trace(v text) returns text language sql immutable strict
set search_path=pg_catalog as $$
  select case when v ~* '^([0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{64}|trace_[0-9a-f]{32})$'
    then v else 'trace_'||md5('operation-trace:'||v) end
$$;

-- The same service-generated alias is returned in the lookup and the corresponding order list.
create function public.review_alias(label text,v text) returns text language sql immutable strict
set search_path=pg_catalog as $$
  select label||'_'||left(encode(sha256(convert_to(label||':'||v,'UTF8')),'hex'),20)
$$;

create function public.review_ledger_ok(op public.wallet_operations) returns boolean language sql stable
set search_path=pg_catalog,public as $$
  select op.status='completed' and op.balance_after=op.balance_before+op.delta
    and (select count(*)=1 and bool_and(l.wallet=op.wallet and l.user_id=op.user_id and l.delta=op.delta
      and l.operation_kind=op.operation_kind and l.idempotency_key=op.idempotency_key
      and l.balance_before=op.balance_before and l.balance_after=op.balance_after)
      from public.wallet_ledger_entries l where l.operation_id=op.id)
$$;

create function public.review_orders(p_members text[],p_q text) returns jsonb language sql stable
set search_path=pg_catalog,public as $$
with orders as (
  select o.*,review_alias('order',o.trade_order_id) ref,encode(sha256(convert_to('order:'||o.trade_order_id,'UTF8')),'hex') link,
    case when o.type='credits' then o.credits_amount else o.amount end expected
  from payment_orders o where o.user_id::text=any(p_members)
), proof as (
  select o.*, r.state refund_state,r.created_at refund_started,r.completed_at refund_done,
    r.provider_refund_amount refund_total,r.paid_amount refund_expected,
    (o.provider_confirmed_at is not null and nullif(o.payment_provider,'') is not null
      and nullif(o.provider_transaction_id,'') is not null and o.provider_trade_order_id=o.trade_order_id
      and o.provider_paid_amount=o.amount and o.amount>0) is true provider_ok,
    case when o.type='membership' then exists(select 1 from member_package_assignments a
      where a.id=o.membership_assignment_id and a.user_id=o.user_id::text and o.membership_review_code is null
        and a.profile_key=o.membership_snapshot->>'profile_key' and a.profile_version::text=o.membership_snapshot->>'profile_version'
        and to_jsonb(a.credits)=o.membership_snapshot->'points' and to_jsonb(a.cash_amount)=o.membership_snapshot->'cash_amount'
        and (coalesce(a.cash_amount,0)=0 or exists(select 1 from wallet_operations w where w.id=a.cash_operation_id and w.wallet='cash'
              and w.user_id=a.user_id and w.delta=a.cash_amount and review_ledger_ok(w)))
        and (coalesce(a.credits,0)=0 or exists(select 1 from wallet_operations w where w.id=a.credit_operation_id and w.wallet='credits'
              and w.user_id=a.user_id and w.delta=a.credits and review_ledger_ok(w))))
      else (select count(*)=1 and bool_and(w.wallet=o.type and w.operation_kind=case when o.type='cash' then 'cash_topup' else 'credit_topup' end
        and w.amount=o.expected and w.delta=o.expected and o.expected>0 and review_ledger_ok(w))
        from wallet_operations w where w.user_id=o.user_id::text and w.idempotency_key='payment:'||o.trade_order_id) end as credited,
    (select max(w.completed_at) from wallet_operations w where w.user_id=o.user_id::text and w.idempotency_key='payment:'||o.trade_order_id) credited_at,
    (select a.created_at from member_package_assignments a where a.id=o.membership_assignment_id and a.user_id=o.user_id::text) issued_at,
    (r.state='completed' and r.completed_at is not null and r.provider_refund_amount=r.paid_amount
      and o.status='refunded' and r.user_id::text=o.user_id::text
      and exists(select 1 from wallet_operations w where w.id::text=r.wallet_operation_id and w.user_id=o.user_id::text
        and w.wallet=o.type and w.delta=-r.wallet_amount and review_ledger_ok(w))) is true refund_ok
  from orders o left join lateral (select * from payment_refund_attempts a where a.trade_order_id=o.trade_order_id
      order by (a.state<>'released') desc,a.created_at desc limit 1) r on true
  where (p_q='' and (o.provider_confirmed_at is not null or o.status in ('paid','refunded') or r.state is not null or o.membership_review_code is not null))
     or (p_q<>'' and (p_q in (o.ref,o.link,review_trace(o.client_idempotency_key)) or exists (
       select 1 from operation_flight_events f where f.metadata->>'capture'='fault-v1' and f.metadata->>'task_id'=o.link
       and p_q in (f.id::text,f.trace_id,f.metadata->>'request_id'))))
), results as (
  select *, case
    when (status='refunded' or refund_state in ('reserved','provider_started','reconciliation_required','completed')) and not refund_ok then 'refund'
    when refund_ok then 'returned'
    when (status='paid' or provider_confirmed_at is not null or membership_review_code is not null)
      and (not provider_ok or credited is not true or status<>'paid') then 'unsettled'
    when status='paid' then 'settled' else 'pending' end bucket from proof
)
select coalesce(jsonb_agg(jsonb_build_object('id',ref,'link',link,'kind',type,'state',bucket,'created',created_at,
  'stamp',case when bucket='refund' then coalesce(refund_started,refunded_at,paid_at,created_at) else coalesce(provider_confirmed_at,paid_at,created_at) end,
  'amount',case when bucket='refund' then coalesce(refund_expected,provider_refund_amount,amount) else coalesce(provider_paid_amount,amount) end,
  'provider',provider_ok,'confirmed',provider_confirmed_at,'credited',credited,'booked',coalesce(issued_at,credited_at),
  'refund',refund_state,'refundAt',refund_started,'returned',refund_done,'refundOk',refund_ok) order by created_at desc),'[]'::jsonb)
from results where p_q<>'' or bucket in ('refund','unsettled')
$$;

-- One logical request per row, never one per polling event.
create function public.review_jobs(p_members text[],p_start date,p_end date,p_finance boolean,p_models boolean,p_q text,p_live boolean)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
with jobs as (
 select '视频' kind,t.id rid,t.user_id::text uid,t.client_request_id cid,t.created_at stamp,t.completed_at ended,
   t.model_id model,t.routing_snapshot->>'provider' channel,t.billing_operation_id wid,null::text charge_key,
   t.provider_dispatch_started_at dispatched,t.provider_acknowledged_at ack,
   case when nullif(t.storage_url,'') is not null then 'saved' when coalesce(nullif(t.video_url,''),nullif(t.provider_result_url,'')) is not null then 'provider' end saved,
   case when t.status='completed' and coalesce(nullif(t.storage_url,''),nullif(t.video_url,''),nullif(t.provider_result_url,'')) is not null then 'delivered'
     when t.status in ('cancelled','canceled') then 'cancelled' when t.status in ('expired','failed') then 'failed'
     when t.billing_state in ('submission_unknown','reconciliation_required','quote_exceeded') then 'unknown'
     when t.status in ('pending','queued','processing','running','submitted','submitting','finalizing') then 'running' else 'unknown' end state,
   t.billing_price_yuan-t.billing_cost_price_yuan quote
 from video_tasks t where t.user_id::text=any(p_members)
 union all
 select '图片',t.record_id,t.user_id,t.client_trace_id,t.created_at,t.updated_at,coalesce(t.response->>'selectedModelId',t.request_snapshot->>'publicModelId'),
   t.response->>'provider',null,'image:h3_'||left(encode(sha256(convert_to(t.user_id||':'||t.client_idempotency_key,'UTF8')),'hex'),48),
   null,null,case when t.delivery_asset_id is not null or nullif(t.response->>'storageKey','') is not null then 'saved' end,
   case when t.state='completed' and t.delivery_state='delivered' then 'delivered'
    when t.state='failed_unknown' and t.response->>'schema'='image_request_rejection.v1' and t.response->>'payloadFingerprint'=t.payload_fingerprint then 'failed'
    when t.delivery_state in ('failed','save_failed','recovery_required') then 'failed'
    when t.state in ('completed','intent') then 'running' else 'unknown' end,null
 from image_generation_requests t where t.user_id=any(p_members)
 union all
 select '对话',t.record_id,t.user_id,t.client_request_id,t.created_at,t.updated_at,null,null,null,'llm:'||t.client_request_id||':response',
   t.provider_call_started_at,null,case when nullif(t.result_reference,'') is not null then 'saved' end,
   case t.state when 'succeeded' then 'delivered' when 'failed' then 'failed' when 'running' then 'running' else 'unknown' end,null
 from llm_request_attempts t where t.user_id=any(p_members) and (t.conversation_id is not null or t.client_request_id ~ '^llm_[0-9a-fA-F-]{36}$')
 union all
 select '语音',t.request_id,t.user_id,t.client_request_id,t.started_at,coalesce(t.completed_at,t.refunded_at,t.updated_at),t.model_id,null,t.wallet_operation_id,null,
   null,null,case when t.asset_id is not null then 'saved' end,
   case t.state when 'completed' then 'delivered' when 'refunded' then 'failed' when 'submitting' then 'running' else 'unknown' end,null
 from voice_generation_requests t where t.user_id=any(p_members)
 union all
 select '提取与分段',t.record_id,t.user_id,t.client_request_id,t.created_at,t.updated_at,t.request_kind,t.provider_evidence->>'channel',null,'extract:'||t.client_request_id,
   null,null,null,case t.state when 'succeeded' then 'delivered' when 'failed' then 'failed' when 'running' then 'running' else 'unknown' end,null
 from extraction_attempts t where t.user_id=any(p_members)
), candidates as (
 select *, review_trace(coalesce(nullif(cid,''),rid)) trace,case when rid ~* '^([0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{64}|vt_[0-9a-f]{40})$' then rid else review_alias('task',rid) end ref
 from jobs where state<>'cancelled' and (case when p_q<>'' then true when p_live then state<>'delivered'
    else stamp>=p_start::timestamp at time zone 'Asia/Shanghai' and stamp<(p_end+1)::timestamp at time zone 'Asia/Shanghai' end)
), linked as (
 select t.*,w.id,w.wallet,w.created_at charged_at,-w.delta amount,w.metadata meta,review_ledger_ok(w) ok,
   r.returned,r.refund_at,
   coalesce(t.model,w.metadata->>'model',w.metadata->>'model_id',w.metadata->>'public_model_id') model_name
 from candidates t
 left join lateral (select w.* from wallet_operations w where w.user_id=t.uid and w.operation_kind in ('credit_charge','cash_charge')
     and (w.id=t.wid or (t.wid is null and w.idempotency_key=any(array[t.charge_key,t.charge_key||':coze-charge',t.charge_key||':coze-video',t.charge_key||':video-charge'])))
     order by w.id limit 1) w on true
 left join lateral (select sum(b.delta) returned,max(b.completed_at) refund_at from wallet_operations b where b.user_id=t.uid and b.wallet=w.wallet
   and b.operation_kind in ('credit_refund','cash_refund') and (b.metadata->>'charge_operation_id'=w.id::text
    or b.metadata->>'charge_idempotency_key'=w.idempotency_key or b.idempotency_key=w.idempotency_key||':release') and review_ledger_ok(b)) r on w.id is not null
 where p_q='' or p_q in (t.rid,t.ref,t.trace,t.cid) or exists (select 1 from operation_flight_events f
    where f.metadata->>'capture'='fault-v1' and p_q in (f.id::text,f.trace_id,f.metadata->>'request_id',f.metadata->>'task_id',f.metadata->>'record_id')
    and (f.trace_id=t.trace or t.rid in (f.metadata->>'task_id',f.metadata->>'record_id')))
)
select coalesce(jsonb_agg(jsonb_build_object(
  'id',ref,'trace',trace,'kind',kind,'stamp',stamp,'end',case when state in ('failed','delivered') then ended end,'state',state,
  'sent',dispatched,'ack',ack,'saved',saved,'timeout',state in ('running','unknown') and stamp<=now()-interval '30 minutes',
  'model',case when p_models and model_name ~ '^[A-Za-z0-9_./:一-龥 +()-]{1,100}$' and model_name not like '%://%' and model_name not like 'sk-%' then model_name end,
  'channel',case when p_models and channel ~ '^[A-Za-z0-9_.一-龥 -]{1,64}$' and channel not like 'sk-%' then channel end
 ) || case when p_finance then jsonb_build_object(
    'wallet',wallet,'charged',case when ok and amount>0 then amount end,'chargedAt',charged_at,'refunded',returned,'refundAt',refund_at,
    'billing',case when id is null then 'unknown' when ok is not true or amount<=0 then 'check'
      when returned>=amount then 'returned' when returned>0 then 'partial' else 'charged' end,
    'quote',case when p_models then coalesce(quote,case when meta#>>'{price_snapshot,quoted_profit_yuan}' ~ '^-?[0-9]{1,12}([.][0-9]+)?$' then (meta#>>'{price_snapshot,quoted_profit_yuan}')::numeric end) end,
    'profit',case when p_models and ok and coalesce(returned,0)=0 and state='delivered' and meta->>'actual_cost_rmb' ~ '^[0-9]{1,12}([.][0-9]+)?$'
      and meta->>'sell_price_rmb' ~ '^[0-9]{1,12}([.][0-9]+)?$' then (meta->>'sell_price_rmb')::numeric-(meta->>'actual_cost_rmb')::numeric end
 ) else '{}'::jsonb end order by stamp desc),'[]'::jsonb) from linked
$$;

create function public.review_cards(p_members text[],p_all boolean,p_q text) returns jsonb language sql stable
set search_path=pg_catalog,public as $$
with inventory as (
 select c.*,c.created_by is null and c.profile_key is null and c.card_kind='membership' legacy,
   u.role='admin' admin, c.used_by is not null and u.id is null unlinked, review_alias('card',c.id::text) ref,
   review_trace(coalesce(c.redemption_request_key,'cami-admin:'||c.id::text)) trace
 from cami_codes c left join users u on u.id=c.used_by::text
 where coalesce(c.used_by,c.assigned_to)::text=any(p_members)
   or p_all
), verified as (
 select c.*,case when not c.is_used then null
   when c.used_by is null or c.used_at is null or (c.assigned_to is not null and c.assigned_to<>c.used_by) then false
   when c.legacy then
     (coalesce(c.cash_balance,0)=0 or (select count(*)=1 from cash_transactions t where t.user_id::text=c.used_by::text and t.amount=c.cash_balance and abs(extract(epoch from t.created_at-c.used_at))<5 and position(c.code in t.description)>0))
     and (coalesce(c.credits,0)=0 or (select count(*)=1 from credit_transactions t where t.user_id::text=c.used_by::text and t.amount=c.credits and abs(extract(epoch from t.created_at-c.used_at))<5 and position(c.code in t.description)>0))
   else not exists (
    select 1 from (values ('credits',c.credits),('cash',c.cash_balance)) d(wallet,amount)
    where d.amount>0 and (select count(*)=1 and bool_and(w.wallet=d.wallet and w.delta=d.amount and review_ledger_ok(w))
      from wallet_operations w where w.user_id=c.used_by::text and w.idempotency_key='cami:'||c.id::text||':'||d.wallet) is not true
   ) end ok
 from inventory c where p_q='' or p_q in (c.ref,c.trace,c.id::text)
 or exists(select 1 from operation_flight_events e where e.metadata->>'capture'='fault-v1' and e.trace_id=c.trace
     and p_q in (e.id::text,e.metadata->>'request_id'))
)
select coalesce(jsonb_agg(jsonb_build_object('id',ref,'trace',trace,'kind',card_kind,'batch',review_alias('batch',coalesce(batch_id,id::text)),
  'stamp',created_at,'assigned',assigned_at,'used',used_at,'expires',expires_at,'cash',coalesce(cash_balance,0),'points',coalesce(credits,0),
  'legacy',legacy,'unlinked',unlinked,'ok',ok,'admin',coalesce(admin,false),'redeemed',is_used,'valid',not (legacy and not is_used) and created_at is not null,
  'state',case when is_used and ok is not true then 'check' when is_used then 'used' when expires_at<=now() then 'expired'
     when legacy or used_at is not null or used_by is not null then 'check' when assigned_to is not null then 'assigned' else 'available' end)
  order by created_at desc),'[]'::jsonb) from verified
$$;

create function public.review_retention(p_members text[],p_start date,p_end date)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
with cohort as (
 select id,created_at stamp,(created_at at time zone 'Asia/Shanghai')::date d from users
 where id=any(p_members) and (created_at at time zone 'Asia/Shanghai')::date between p_start and p_end
), jobs as (
 select t.user_id uid,t.created_at stamp from llm_request_attempts t join cohort c on t.user_id=c.id
    where t.conversation_id is not null or t.client_request_id ~ '^llm_[0-9a-fA-F-]{36}$'
 union all select t.user_id,t.created_at from image_generation_requests t join cohort c on t.user_id=c.id
 union all select t.user_id::text,t.created_at from video_tasks t join cohort c on t.user_id::text=c.id
 union all select t.user_id,t.started_at from voice_generation_requests t join cohort c on t.user_id=c.id
 union all select t.user_id,t.created_at from extraction_attempts t join cohort c on t.user_id=c.id
), visits as (
 select * from jobs
 union all select t.user_id,t.created_at from login_logs t join cohort c on t.user_id=c.id where t.status='success'
 union all select t.user_id::text,t.created_at from conversation_messages t join cohort c on t.user_id::text=c.id where t.role='user'
 union all select t.owner_id::text,t.created_at from storyboard_projects t join cohort c on t.owner_id::text=c.id
 union all select t.user_id::text,t.created_at from short_drama_projects t join cohort c on t.user_id::text=c.id
 union all select t.user_id::text,coalesce(t.paid_at,t.provider_confirmed_at) from payment_orders t join cohort c on t.user_id::text=c.id
  where t.type in ('cash','credits') and t.status in ('paid','refunded')
), trials as (
 select user_id::text uid,activated_at stamp from user_trial_activations
 union all select user_id::text,created_at from member_activation_events where member_status='trial'
 union all select user_id::text,created_at from member_package_assignments where membership_status='trial'
), activity as (
 select uid,min(v.stamp) filter(where (v.stamp at time zone 'Asia/Shanghai')::date=c.d+1) d1,
   min(v.stamp) filter(where (v.stamp at time zone 'Asia/Shanghai')::date=c.d+7) d7
 from visits v join cohort c on c.id=v.uid group by uid
)
select coalesce(jsonb_agg(jsonb_build_object('id',review_alias('cohort',c.id||c.d::text),'stamp',c.stamp,'day',c.d,
  'first',j.first_job,'trial',t.first_trial,'formal',f.first_formal_at,
  'd1',case when c.d+1<(now() at time zone 'Asia/Shanghai')::date then a.d1 is not null end,
  'd7',case when c.d+7<(now() at time zone 'Asia/Shanghai')::date then a.d7 is not null end)
  order by c.d desc,c.id),'[]'::jsonb)
from cohort c left join activity a on a.uid=c.id left join member_first_formal_observations f on f.user_id=c.id
left join (select uid,min(stamp) first_job from jobs group by uid) j on j.uid=c.id
left join (select uid,min(stamp) first_trial from trials group by uid) t on t.uid=c.id
$$;

-- Anonymous records cannot be assigned to a particular partner. Only platform logs.view may call through the HTTP layer.
create function public.review_faults(p_start date,p_end date,p_refs text[],p_finance boolean)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
with events as materialized (
 select e.id,e.trace_id,e.source,e.domain,e.operation,e.phase,e.duration_ms,e.http_status,e.error_code,e.error_fingerprint,
  e.metadata,e.source_version,e.build_id,e.occurred_at,e.created_at
 from operation_flight_events e where e.metadata->>'capture'='fault-v1' and e.created_at>=now()-interval '90 days'
), selected as (
 select trace_id from events where cardinality(p_refs)>0 and (id::text=any(p_refs) or trace_id=any(p_refs)
  or metadata->>'task_id'=any(p_refs) or metadata->>'request_id'=any(p_refs) or metadata->>'record_id'=any(p_refs))
), matches as (
 select e.*,r.fixed_at,r.fixed_version from events e left join operation_fault_resolutions r on r.fingerprint=e.error_fingerprint
 where case when cardinality(p_refs)>0 then e.trace_id in (select trace_id from selected)
   else e.occurred_at>=p_start::timestamp at time zone 'Asia/Shanghai' and e.occurred_at<(p_end+1)::timestamp at time zone 'Asia/Shanghai' end
)
select coalesce(jsonb_agg(jsonb_build_object('id',id,'trace',trace_id,'source',source,'side',
  case when domain='admin' or metadata->>'page'='admin' then 'admin' else 'user' end,
  'page',metadata->>'page','operation',operation,'phase',phase,'duration',duration_ms,'http',http_status,
  'code',error_code,'signature',error_fingerprint,'version',source_version,'build',build_id,
  'stamp',occurred_at,'recorded',created_at,'task',coalesce(metadata->>'task_id',metadata->>'record_id'),'request',metadata->>'request_id',
  'fixed',fixed_at,'release',fixed_version,'delivery',metadata->>'delivery_state','billing',case when p_finance then metadata->>'billing_state' end)
 order by occurred_at desc,created_at desc),'[]'::jsonb) from matches
$$;

create function public.review_receipts(p_members text[],p_q text) returns jsonb language sql stable
set search_path=pg_catalog,public as $$
with receipts as (
 select id::text ref,created_at stamp,status,case when context->>'message_id' ~ '^[A-Za-z0-9_-]{1,128}$'
    then review_trace(context->>'message_id') end link from diagnostic_logs
 where id::text=p_q and user_id::text=any(p_members)
 union all select id::text,created_at,status,review_trace(reference_id) from member_feedback
 where (id::text=p_q or reference_id=p_q) and member_id=any(p_members)
)
select coalesce(jsonb_agg(jsonb_build_object('id',ref,'stamp',stamp,'state',status,'trace',link)),'[]'::jsonb) from receipts
$$;

-- A concurrent occurrence must not be accidentally closed from a stale list.
create function public.review_resolve(p_signature text,p_seen timestamptz,p_version text,p_actor text)
returns boolean language plpgsql set search_path=pg_catalog,public as $$
declare latest timestamptz; observed timestamptz:=clock_timestamp();
begin
  select max(created_at) into latest from operation_flight_events where metadata->>'capture'='fault-v1'
    and error_fingerprint=p_signature and created_at>=now()-interval '90 days';
  if latest is null or latest is distinct from p_seen then return false; end if;
  insert into operation_fault_resolutions(fingerprint,fixed_version,fixed_by,fixed_at)
  values(p_signature,p_version,p_actor,observed)
  on conflict(fingerprint) do update set fixed_at=excluded.fixed_at,fixed_version=excluded.fixed_version,fixed_by=excluded.fixed_by
  where operation_fault_resolutions.fixed_at<latest;
  return found;
end $$;

revoke all on function public.review_trace(text) from public,anon,authenticated;
grant execute on function public.review_trace(text) to service_role;
revoke all on function public.review_alias(text,text) from public,anon,authenticated;
grant execute on function public.review_alias(text,text) to service_role;
revoke all on function public.review_ledger_ok(public.wallet_operations) from public,anon,authenticated;
grant execute on function public.review_ledger_ok(public.wallet_operations) to service_role;
revoke all on function public.review_orders(text[],text) from public,anon,authenticated;
grant execute on function public.review_orders(text[],text) to service_role;
revoke all on function public.review_jobs(text[],date,date,boolean,boolean,text,boolean) from public,anon,authenticated;
grant execute on function public.review_jobs(text[],date,date,boolean,boolean,text,boolean) to service_role;
revoke all on function public.review_cards(text[],boolean,text) from public,anon,authenticated;
grant execute on function public.review_cards(text[],boolean,text) to service_role;
revoke all on function public.review_retention(text[],date,date) from public,anon,authenticated;
grant execute on function public.review_retention(text[],date,date) to service_role;
revoke all on function public.review_faults(date,date,text[],boolean) from public,anon,authenticated;
grant execute on function public.review_faults(date,date,text[],boolean) to service_role;
revoke all on function public.review_receipts(text[],text) from public,anon,authenticated;
grant execute on function public.review_receipts(text[],text) to service_role;
revoke all on function public.review_resolve(text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.review_resolve(text,timestamptz,text,text) to service_role;
