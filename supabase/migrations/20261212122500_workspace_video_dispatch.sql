-- Apply before enabling the workspace worker. Drain before rollback. No user
-- credential, provider key, plaintext prompt or signed URL belongs in this table.
create table public.workspace_video_dispatch (
  task_id text primary key references public.video_tasks(id) on delete cascade,
  owner_id uuid not null,
  upstream text not null check (length(upstream) between 1 and 255),
  payload text,
  phase text not null default 'waiting' check(phase in ('waiting','posting','watching','review')),
  available_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  lease uuid,
  lease_until timestamptz,
  attempts int not null default 0,
  constraint workspace_video_inputs check (
    (phase='waiting' and payload is not null and length(payload) between 40 and 16777216)
    or (phase<>'waiting' and payload is null))
);
create index workspace_video_due on public.workspace_video_dispatch(available_at,task_id);
create index workspace_video_owner on public.workspace_video_dispatch(owner_id,phase);
alter table public.workspace_video_dispatch enable row level security;
revoke all on public.workspace_video_dispatch from public,anon,authenticated,service_role;

create function public.enqueue_workspace_video_v1(p_task jsonb,p_payload text,p_quote jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  res jsonb;
  uid uuid := (p_task->>'p_user_id')::uuid;
  tid text := p_task->>'p_task_id';
begin
  if p_task->>'p_provider_task_id' is not null or (p_task->>'p_billing_exempt')::boolean
    or p_payload is null then raise exception 'VIDEO_QUEUE_INVALID'; end if;
  if p_quote is not null then
    res := public.reserve_video_token_task_v1_atomic(p_task,p_task->'p_routing_snapshot',p_task->'p_request_snapshot',p_quote);
  else
    res := public.reserve_video_generation_task_request_snapshot_v1_atomic(
      tid,uid::text,p_task->>'p_model_id',p_task->>'p_client_request_id',p_task->>'p_request_fingerprint',
      (p_task->>'p_billing_price_yuan')::numeric,(p_task->>'p_billing_cost_price_yuan')::numeric,
      p_task->>'p_billing_unit',(p_task->>'p_billing_quantity')::numeric,(p_task->>'p_explicitly_free')::boolean,
      false,p_task->'p_routing_snapshot',p_task->'p_request_snapshot',p_task->>'p_request_snapshot_hash',
      null,p_task->>'p_task_label',p_task->>'p_batch_id',p_task->>'p_batch_topic',(p_task->>'p_card_index')::integer,
      p_task->>'p_prompt',p_task->>'p_first_frame_url',p_task->>'p_last_frame_url',p_task->>'p_reference_image_url',
      p_task->>'p_aspect_ratio',p_task->>'p_resolution',(p_task->>'p_duration_seconds')::numeric,p_task->>'p_content_url');
  end if;
  -- An idempotent replay never creates a new job, including after cleanup.
  if (res->>'created')::boolean is not true then return res; end if;
  perform pg_advisory_xact_lock(hashtextextended('workspace-video-cap-v1',0));
  if (select count(*) from public.workspace_video_dispatch where phase='waiting')>=512
     or (select count(*) from public.workspace_video_dispatch where phase='waiting' and owner_id=uid)>=64
    then raise exception 'VIDEO_WORKSPACE_QUEUE_FULL'; end if;
  update public.video_tasks set status='queued',provider_status_message='已加入后台队列，关闭页面后仍会继续处理'
    where id=tid and user_id=uid and status in ('queued','pending') and task_id_external is null;
  if not found then raise exception 'VIDEO_QUEUE_RESERVATION_MISMATCH'; end if;
  insert into public.workspace_video_dispatch(task_id,owner_id,upstream,payload)
    values(tid,uid,p_task->>'queue_upstream',p_payload);
  return res || jsonb_build_object('status','queued');
end $$;

-- Workers may reclaim expired pre-dispatch leases. Once armed no lease is
-- ever returned with a payload again. Only a bound upstream ID may be polled.
create function public.claim_workspace_video_v1(p_limit int,p_poll boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare jobs jsonb;
begin
  delete from public.workspace_video_dispatch q using public.video_tasks v
    where q.task_id=v.id and v.status in ('completed','failed','expired','cancelled');
  with ranked as (
    select q.task_id,row_number() over(partition by q.owner_id order by q.available_at,q.task_id) as turn
    from public.workspace_video_dispatch q
    where q.phase<>'review' and q.available_at<=now() and coalesce(q.lease_until,'-infinity')<=now()
      and (p_poll or q.phase<>'watching')
  ), picked as (
    select q.task_id from public.workspace_video_dispatch q join ranked r using(task_id)
    order by r.turn,q.available_at,q.task_id limit greatest(1,least(p_limit,32))
    for update of q skip locked
  ), claimed as (
    update public.workspace_video_dispatch q set lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '3 minutes',
      attempts=q.attempts+1,available_at=clock_timestamp()
    from picked p where q.task_id=p.task_id
    returning q.task_id,q.owner_id,q.lease,q.phase,q.created_at,q.attempts
  ) select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into jobs from claimed c;
  return jobs;
end $$;

create function public.advance_workspace_video_v1(p_task text,p_lease uuid,p_action text,p_delay int default 2)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  job public.workspace_video_dispatch%rowtype;
  task public.video_tasks%rowtype;
begin
  select * into job from public.workspace_video_dispatch where task_id=p_task and lease=p_lease
    and lease_until>clock_timestamp() for update;
  if not found then return 'lost'; end if;
  select * into task from public.video_tasks where id=job.task_id and user_id=job.owner_id for update;
  if not found or task.status in ('cancelled','completed','failed','expired') then
    delete from public.workspace_video_dispatch where task_id=p_task;
    return 'closed';
  end if;
  if p_action in ('arm','read','reject') and job.phase<>'waiting' then return 'lost'; end if;
  if nullif(task.task_id_external,'') is not null then
    update public.workspace_video_dispatch set phase='watching',payload=null,lease=null,lease_until=null,
      available_at=clock_timestamp()+make_interval(secs=>greatest(5,least(120,p_delay))) where task_id=p_task;
    return 'watching';
  end if;
  if job.phase='waiting' and task.provider_dispatch_started_at is null
     and task.provider_dispatch_receipt is null and task.provider_submission_receipt is null
     and task.status='queued' then
    if p_action='read' then return job.payload; end if;
    if p_action='reject' or job.created_at < clock_timestamp()-interval '30 minutes' then
      perform public.fail_video_generation_submission_atomic(p_task,job.owner_id::text,task.request_fingerprint,
        'VIDEO_QUEUE_REVALIDATION_FAILED','排队已超时或账号、素材、模型配置有变，未提交上游，未扣费。请检查后重试。');
      delete from public.workspace_video_dispatch where task_id=p_task;
      return 'closed';
    end if;
    if p_action='arm' then
      update public.workspace_video_dispatch set phase='posting',payload=null,
        lease_until=clock_timestamp()+interval '5 minutes' where task_id=p_task;
      update public.video_tasks set status='pending',provider_status_message='正在确认上游接收状态' where id=p_task;
      return 'armed';
    end if;
    if p_action='defer' then
      update public.workspace_video_dispatch set lease=null,lease_until=null,
        available_at=clock_timestamp()+make_interval(secs=>greatest(1,least(60,p_delay))) where task_id=p_task;
      return 'waiting';
    end if;
  end if;
  -- A crash during a POST or loss of its acknowledgement is never retryable.
  update public.workspace_video_dispatch set phase='review',payload=null,lease=null,lease_until=null where task_id=p_task;
  update public.video_tasks set status='pending',submission_error_code='VIDEO_SUBMIT_OUTCOME_UNKNOWN',
    provider_status_message='正在核对上游回执，请勿重复提交' where id=p_task;
  return 'review';
end $$;
revoke all on function public.enqueue_workspace_video_v1(jsonb,text,jsonb),
  public.claim_workspace_video_v1(int,boolean),public.advance_workspace_video_v1(text,uuid,text,int)
  from public,anon,authenticated;
grant execute on function public.enqueue_workspace_video_v1(jsonb,text,jsonb),
  public.claim_workspace_video_v1(int,boolean),public.advance_workspace_video_v1(text,uuid,text,int) to service_role;
-- Preserve the existing permission, revision and quota checks. Add only the
-- waiting tasks not already counted by a live provider admission ticket.
create function public.workspace_video_admin_v1(p_change jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('provider_dispatch_v1',0));
  result:=public.provider_dispatch_admin_v1(p_change);
  if result ? 'error' then return result; end if;
  return jsonb_set(result,'{items}',(
    select jsonb_agg(item || jsonb_build_object('waiting',(item->>'waiting')::int + (
      select count(*) from public.workspace_video_dispatch q
      join public.video_tasks v on v.id=q.task_id and v.user_id=q.owner_id
      where q.upstream=item->>'host' and q.phase='waiting' and v.status='queued'
      and not exists(select 1 from public.provider_dispatch_slots s where s.video_task=q.task_id and s.expires_at>clock_timestamp())
    )) order by pos) from jsonb_array_elements(result->'items') with ordinality as a(item,pos)
  ));
end $$;
revoke all on function public.workspace_video_admin_v1(jsonb) from public,anon,authenticated;
grant execute on function public.workspace_video_admin_v1(jsonb) to service_role;
notify pgrst,'reload schema';
