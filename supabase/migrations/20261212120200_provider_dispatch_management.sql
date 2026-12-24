-- Administrative limits are scoped to this business database, never a public model DTO.
alter table public.provider_dispatch_caps
  add column revision integer not null default 1,
  add column verified_cap integer check(verified_cap between 1 and 1000),
  add constraint provider_dispatch_known_ceiling check(verified_cap is null or vendor_cap <= verified_cap);
create table public.provider_dispatch_changes (
  upstream text not null, revision integer not null, actor text not null,
  changed_at timestamptz not null default now(), old_config jsonb, new_config jsonb not null,
  primary key(upstream,revision)
);
create table public.provider_dispatch_rates (
  bucket text primary key, tokens numeric not null, measured_at timestamptz not null
);
alter table public.provider_dispatch_changes enable row level security;
alter table public.provider_dispatch_rates enable row level security;
revoke all on public.provider_dispatch_changes, public.provider_dispatch_rates from public,anon,authenticated,service_role;

-- ToAPIs default async group. Separate user buckets for submission and query.
-- Daily or monthly budgets and number of running jobs are different dimensions.
create function public.provider_dispatch_take_v1(p_bucket text) returns boolean
language plpgsql security definer set search_path = pg_catalog,public as $$
declare
  ts timestamptz;
  r public.provider_dispatch_rates%rowtype;
  per_second integer;
  available numeric;
begin
  per_second := case p_bucket when 'submit' then 5 when 'query' then 50 end;
  if per_second is null then raise exception 'INVALID_BUCKET'; end if;
  insert into public.provider_dispatch_rates values(p_bucket,10*per_second,clock_timestamp())
    on conflict(bucket) do nothing;
  select * into r from public.provider_dispatch_rates where bucket=p_bucket for update;
  ts:=clock_timestamp();
  available:=least(10*per_second,r.tokens+greatest(0,extract(epoch from ts-r.measured_at))*per_second);
  if available<1 then return false; end if;
  update public.provider_dispatch_rates set tokens=available-1,measured_at=ts where bucket=p_bucket;
  return true;
end;
$$;
revoke all on function public.provider_dispatch_take_v1(text) from public,anon,authenticated,service_role;

create function public.provider_dispatch_query_v1() returns boolean language sql security definer
set search_path = pg_catalog,public as $$select public.provider_dispatch_take_v1('query')$$;
revoke all on function public.provider_dispatch_query_v1() from public,anon,authenticated;
grant execute on function public.provider_dispatch_query_v1() to service_role;

-- Suppressing an activation leaves the offer pending. The scheduler only
-- returns "active" when UPDATE actually changed the row. No external retry.
create function public.provider_dispatch_submit_v1() returns trigger
language plpgsql security definer set search_path = pg_catalog,public as $$
begin
  if not public.provider_dispatch_take_v1('submit') then return null; end if;
  return new;
end;
$$;
revoke all on function public.provider_dispatch_submit_v1() from public,anon,authenticated,service_role;
create trigger dispatch_toapis before update of phase on public.provider_dispatch_slots
  for each row when (new.phase='active' and old.phase='offered' and new.upstream='toapis.com')
  execute function public.provider_dispatch_submit_v1();

-- Only server-side models.manage with step-up may call the write branch.
create function public.provider_dispatch_admin_v1(p_change jsonb default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog,public as $$
declare
  host text;
  prior public.provider_dispatch_caps%rowtype;
  saved public.provider_dispatch_caps%rowtype;
  vendor integer;
  one_channel integer;
  one_model integer;
  allowed constant text[] := array['token.secure-skill.com','lconai.com','gaorui.cc','toapis.com','pro.nat6.net'];
begin
  if p_change is not null then
    host:=p_change->>'host';
    vendor:=(p_change->>'vendor')::int;
    one_channel:=(p_change->>'channel')::int;
    one_model:=(p_change->>'model')::int;
    if host is null or not (host=any(allowed)) or nullif(p_change->>'actor','') is null
      or vendor is null or one_channel is null or one_model is null or one_model<1
      or one_model>one_channel or one_channel>vendor or vendor>1000 then
      return '{"error":"INVALID"}';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('provider_dispatch_v1',0));
    select * into prior from public.provider_dispatch_caps where upstream=host for update;
    if coalesce(prior.revision,0) is distinct from (p_change->>'revision')::integer then
      return '{"error":"STALE"}';
    end if;
    if prior.verified_cap is not null and vendor>prior.verified_cap then return '{"error":"QUOTA"}'; end if;
    insert into public.provider_dispatch_caps as c (upstream,vendor_cap,channel_cap,model_cap)
      values (host,vendor,one_channel,one_model)
      on conflict(upstream) do update set vendor_cap=excluded.vendor_cap,channel_cap=excluded.channel_cap,
        model_cap=excluded.model_cap,revision=c.revision+1 returning * into saved;
    insert into public.provider_dispatch_changes(upstream,revision,actor,old_config,new_config)
      values(host,saved.revision,p_change->>'actor',to_jsonb(prior),to_jsonb(saved));
    -- Existing active jobs continue. Waiting and unclaimed offers are re-evaluated.
    update public.provider_dispatch_slots set phase='waiting',vendor_cap=vendor,channel_cap=one_channel,
      model_cap=one_model where upstream=host and phase in ('waiting','offered');
    delete from public.provider_dispatch_clock where bucket='poll';
  end if;
  return jsonb_build_object('items',(
    select jsonb_agg(jsonb_build_object('host',h,'vendor',c.vendor_cap,'channel',c.channel_cap,
      'model',c.model_cap,'verified',c.verified_cap,'revision',coalesce(c.revision,0),
      'running',stats.running,'waiting',stats.waiting) order by pos)
    from unnest(allowed) with ordinality as hosts(h,pos)
    left join public.provider_dispatch_caps c on c.upstream=h
    cross join lateral (
      select count(*) filter(where s.phase in ('remote','active')) running,
        count(*) filter(where s.phase in ('waiting','offered')) waiting
      from public.provider_dispatch_slots s where s.upstream=h and s.expires_at>clock_timestamp()
        and not (s.phase='remote' and exists(select 1 from public.video_tasks v where v.id=s.video_task and v.status in ('completed','failed','cancelled','expired')))
    ) stats
  ));
end;
$$;
revoke all on function public.provider_dispatch_admin_v1(jsonb) from public,anon,authenticated;
grant execute on function public.provider_dispatch_admin_v1(jsonb) to service_role;
notify pgrst,'reload schema';
