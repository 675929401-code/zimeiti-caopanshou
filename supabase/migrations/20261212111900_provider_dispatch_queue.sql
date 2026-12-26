-- Cross-worker admission only. No prompts, credentials, balances or replayable bodies.
-- Rollback: drain pending work, restore the earlier server, then remove this RPC
-- and the private bookkeeping tables. Never delete a video or billing row.
-- Per-account ceilings. Only the database operator can change a verified quota.
create table public.provider_dispatch_caps (
  upstream text primary key,
  vendor_cap integer not null check(vendor_cap between 1 and 1000),
  channel_cap integer not null check(channel_cap between 1 and vendor_cap),
  model_cap integer not null check(model_cap between 1 and channel_cap)
);
alter table public.provider_dispatch_caps enable row level security;
revoke all on public.provider_dispatch_caps from public,anon,authenticated,service_role;
create table public.provider_dispatch_slots (
  ticket uuid primary key,
  seq bigint generated always as identity,
  member_hash text not null,
  upstream text not null,
  channel_hash text not null,
  model_hash text not null,
  video_task text,
  phase text not null check (phase in ('waiting','offered','active','remote')),
  expires_at timestamptz not null,
  deadline timestamptz not null,
  global_cap integer not null,
  vendor_cap integer not null,
  channel_cap integer not null,
  model_cap integer not null,
  member_cap integer not null
);
create index provider_dispatch_phase_idx on public.provider_dispatch_slots(phase,expires_at);
create unique index provider_dispatch_video_once on public.provider_dispatch_slots(video_task) where video_task is not null;
create table public.provider_dispatch_clock (
  bucket text primary key,
  until_at timestamptz not null
);
alter table public.provider_dispatch_slots enable row level security;
alter table public.provider_dispatch_clock enable row level security;
revoke all on public.provider_dispatch_slots, public.provider_dispatch_clock from public,anon,authenticated,service_role;

create function public.provider_dispatch_v1(p_op text, p_ticket uuid, p_spec jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  ts timestamptz;
  slot public.provider_dispatch_slots%rowtype;
  candidate record;
  retry_at timestamptz;
  policy public.provider_dispatch_caps%rowtype;
  room integer;
  offered integer := 0;
begin
  if p_ticket is null or p_op is null or p_op not in ('join','poll','renew','release','detach','cooldown') then
    raise exception 'INVALID_DISPATCH_OPERATION';
  end if;
  -- Transactions are short. No connection, transaction or lock survives a network wait.
  perform pg_advisory_xact_lock(hashtextextended('provider_dispatch_v1',0));
  ts := clock_timestamp();
  select * into slot from public.provider_dispatch_slots where ticket=p_ticket;
  if p_op='renew' then
    update public.provider_dispatch_slots set expires_at=ts+interval '120 seconds'
      where ticket=p_ticket and phase='active' and expires_at>ts;
    return jsonb_build_object('state',case when found then 'active' else 'expired' end);
  end if;
  if p_op='cooldown' then
    if slot.phase='active' then
      insert into public.provider_dispatch_clock as c values ('pause:'||slot.upstream,
        ts+make_interval(secs=>greatest(1,least(3600,(p_spec->>'seconds')::int))))
        on conflict(bucket) do update set until_at=greatest(c.until_at,excluded.until_at);
    end if;
    return jsonb_build_object('state','ok');
  end if;
  if p_op in ('release','detach') then
    -- Submission HTTP completion is not the end of an asynchronous video.
    -- A repeated close must not remove the remote slot.
    if p_op='detach' and slot.phase='active' and slot.video_task is not null then
      update public.provider_dispatch_slots set phase='remote',expires_at=ts+interval '30 minutes' where ticket=p_ticket;
    else
      delete from public.provider_dispatch_slots where ticket=p_ticket and phase<>'remote';
    end if;
    delete from public.provider_dispatch_clock where bucket='poll';
    return jsonb_build_object('state','released');
  end if;
  -- A dead submitter with an actual outbound receipt is quarantined, never re-posted.
  update public.provider_dispatch_slots q set phase='remote',expires_at=ts+interval '30 minutes'
    where q.phase='active' and q.expires_at<=ts and q.video_task is not null and exists (
      select 1 from public.video_tasks v where v.id=q.video_task
      and (v.provider_dispatch_started_at is not null or nullif(v.task_id_external,'') is not null)
      and v.status not in ('failed','cancelled','completed','expired'));
  delete from public.provider_dispatch_slots q where expires_at<=ts
    or (q.phase='remote' and exists (select 1 from public.video_tasks v where v.id=q.video_task
      and v.status in ('failed','cancelled','completed','expired')));
  if found then delete from public.provider_dispatch_clock where bucket='poll'; end if;
  if p_op='join' then
    delete from public.provider_dispatch_clock where until_at<ts-interval '5 minutes';
    if slot.ticket is not null or p_spec->>'member' is null or p_spec->>'upstream' is null then
      raise exception 'INVALID_DISPATCH_TICKET';
    end if;
    if (select count(*) from public.provider_dispatch_slots where phase='waiting')>=512 then
      return '{"state":"full","scope":"global"}';
    end if;
    if (select count(*) from public.provider_dispatch_slots where phase='waiting' and member_hash=p_spec->>'member')>=64 then
      return '{"state":"full","scope":"member"}';
    end if;
    select * into policy from public.provider_dispatch_caps where upstream=p_spec->>'upstream';
    insert into public.provider_dispatch_slots(ticket,member_hash,upstream,channel_hash,model_hash,video_task,
      phase,expires_at,deadline,global_cap,vendor_cap,channel_cap,model_cap,member_cap)
    values(p_ticket,p_spec->>'member',p_spec->>'upstream',p_spec->>'channel',p_spec->>'model',nullif(p_spec->>'video',''),
      'waiting',ts+interval '10 seconds',ts+make_interval(secs=>greatest(1,least(120,(p_spec->>'wait')::int))),
      (p_spec->>'globalCap')::int,coalesce(policy.vendor_cap,(p_spec->>'vendorCap')::int),
      coalesce(policy.channel_cap,(p_spec->>'channelCap')::int),
      coalesce(policy.model_cap,(p_spec->>'modelCap')::int),(p_spec->>'memberCap')::int);
  end if;
  select * into slot from public.provider_dispatch_slots where ticket=p_ticket;
  if not found then return '{"state":"expired"}'; end if;
  if slot.phase in ('waiting','offered') and slot.deadline<=ts then
    delete from public.provider_dispatch_slots where ticket=p_ticket;
    return '{"state":"expired"}';
  end if;
  if slot.phase='waiting' then
    update public.provider_dispatch_slots set expires_at=least(deadline,ts+interval '10 seconds') where ticket=p_ticket;
    if p_op='poll' and exists(select 1 from public.provider_dispatch_clock where bucket='poll' and until_at>ts) then
      return '{"state":"waiting"}';
    end if;
    insert into public.provider_dispatch_clock values ('poll',ts+interval '150 milliseconds')
      on conflict(bucket) do update set until_at=excluded.until_at;
    -- Round robin across members, FIFO within a member, skip a blocked channel.
    -- Only the ticket owner can accept an offer. An abandoned offer expires.
    select count(*) into room from public.provider_dispatch_slots where phase<>'waiting';
    for candidate in
      select q.*,row_number() over(partition by q.member_hash order by q.seq) as turn
      from public.provider_dispatch_slots q
      left join public.provider_dispatch_clock c on c.bucket='member:'||q.member_hash
      where q.phase='waiting' and q.deadline>ts
        and not exists(select 1 from public.provider_dispatch_clock b where b.bucket='pause:'||q.upstream and b.until_at>ts)
      order by turn,c.until_at nulls first,q.seq
    loop
      if room>=candidate.global_cap then continue; end if;
      if exists (
        select 1 from public.provider_dispatch_slots r where r.phase<>'waiting'
        having count(*) filter(where r.member_hash=candidate.member_hash)>=candidate.member_cap
          or count(*) filter(where r.upstream=candidate.upstream)>=candidate.vendor_cap
          or count(*) filter(where r.channel_hash=candidate.channel_hash)>=candidate.channel_cap
          or count(*) filter(where r.model_hash=candidate.model_hash)>=candidate.model_cap
      ) then continue; end if;
      update public.provider_dispatch_slots set phase='offered',expires_at=least(deadline,ts+interval '6 seconds')
        where ticket=candidate.ticket;
      insert into public.provider_dispatch_clock values('member:'||candidate.member_hash,clock_timestamp())
        on conflict(bucket) do update set until_at=excluded.until_at;
      room:=room+1;
      offered:=offered+1;
      exit when offered>=16;
    end loop;
  end if;
  select until_at into retry_at from public.provider_dispatch_clock where bucket='pause:'||slot.upstream and until_at>ts;
  if retry_at is not null then
    update public.provider_dispatch_slots set phase='waiting',expires_at=least(deadline,ts+interval '10 seconds')
      where ticket=p_ticket and phase='offered';
    return jsonb_build_object('state','waiting','retry',ceil(extract(epoch from retry_at-ts)));
  end if;
  if slot.video_task is not null and exists (
    select 1 from public.video_tasks where id=slot.video_task and status in ('cancelled','failed','expired','completed')
  ) then
    delete from public.provider_dispatch_slots where ticket=p_ticket;
    return '{"state":"expired"}';
  end if;
  update public.provider_dispatch_slots set phase='active',expires_at=ts+interval '120 seconds'
    where ticket=p_ticket and phase='offered' and deadline>clock_timestamp();
  if found then return '{"state":"active"}'; end if;
  return '{"state":"waiting"}';
end;
$$;
revoke all on function public.provider_dispatch_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.provider_dispatch_v1(text,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
