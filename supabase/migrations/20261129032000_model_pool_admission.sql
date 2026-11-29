-- Candidate probes use the same provider adapters and billing paths as ordinary admin verification.
-- Their hidden, immutable model rows never replace an existing member of the pool.
create table public.model_pool_admission_checks (
  release_id uuid not null references public.model_pool_config_releases(id),
  model_table text not null check (model_table in ('llm_models','video_models','cover_models')),
  target_id text not null, probe_id uuid not null unique,
  binding_hash text not null, text_evidence_id uuid, vision_evidence_id uuid, created_at timestamptz not null default now(),
  primary key(release_id,model_table,target_id)
);
alter table public.model_pool_admission_checks enable row level security;
revoke all on public.model_pool_admission_checks from public,anon,authenticated,service_role;
grant select on public.model_pool_admission_checks to service_role;

create function public.pool_admission_contract(entry jsonb) returns jsonb
language sql immutable set search_path=pg_catalog as $$
  select (entry - array['name','sortOrder','configuration','capabilities']) ||
    jsonb_build_object('configuration',(coalesce(entry->'configuration','{}') -
      array['userAccess','description','iconUrl','adminNotes','protocolConfig']) ||
      jsonb_build_object('protocolConfig',coalesce(entry#>'{configuration,protocolConfig}','{}')-'__model_activation_gate'),
      'capabilities',(coalesce(entry->'capabilities','{}')-'protocol') ||
      jsonb_build_object('protocol',coalesce(entry#>'{capabilities,protocol}','{}')-'__model_activation_gate'));
$$;
create function public.pool_admission_targets(p_release uuid)
returns table(model_table text,target_id text,model_name text)
language sql stable security definer set search_path=pg_catalog,public as $$
  select n#>>'{configuration,legacyTable}', n#>>'{configuration,legacyId}', n->>'name'
  from public.model_pool_config_releases r left join public.model_pool_config_releases parent on parent.id=r.parent_release_id
  cross join lateral jsonb_array_elements(r.snapshot->'models') n
  left join lateral (select e from jsonb_array_elements(parent.snapshot->'models') e where e->>'id'=n->>'id' and e->>'kind'=n->>'kind') prior on true
  where r.id=p_release and n->>'catalogState'='enabled'
    and n#>>'{configuration,legacyTable}' in ('llm_models','video_models','cover_models')
    and (prior.e is null or public.pool_admission_contract(n) is distinct from public.pool_admission_contract(prior.e)
      or exists(select from public.platform_model_pending_credentials k where k.release_id=r.id and k.model_key=concat(n#>>'{configuration,legacyTable}',':',n#>>'{configuration,legacyId}')));
$$;
create function public.pool_admission_hash(m jsonb) returns text
language sql immutable set search_path=pg_catalog as $$
 select encode(sha256(convert_to(((m-array['id','name','description','admin_notes','icon_url','is_active','is_hidden','user_access','sort_order','updated_at','created_at','last_tested_at','last_success_at','total_requests','success_count','fail_count','api_protocol_config'])
 || jsonb_build_object('protocol',coalesce(nullif(m->'api_protocol_config','null'::jsonb),'{}')-'__model_activation_gate'))::text,'UTF8')),'hex')
$$;
create function public.pool_admission_physical(t text,k text) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if t not in ('llm_models','cover_models','video_models') then raise exception 'POOL_ADMISSION_TABLE_INVALID'; end if;
 execute format('select to_jsonb(m) from public.%I m where id::text=$1',t) into v using k;
 return v;
end $$;

create function public.keep_pool_probe_private() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.model_pool_admission_checks where probe_id::text=new.id::text and model_table=tg_table_name) then
   if tg_op='UPDATE' and public.pool_admission_hash(to_jsonb(old))<>public.pool_admission_hash(to_jsonb(new)) then raise exception 'POOL_PROBE_IMMUTABLE'; end if;
   new.is_active=false; new.is_hidden=true;
   if tg_table_name='llm_models' then new.user_access='hidden'; end if;
 elsif tg_table_name='llm_models' and tg_op='UPDATE' then
   if old.user_access='available' and new.user_access='pending_model_activation' and not new.is_hidden
     and public.pool_admission_hash(to_jsonb(old))=public.pool_admission_hash(to_jsonb(new)) then
     new.user_access='available'; new.is_active=true;
   end if;
 end if;
 return new;
end $$;
create trigger zzzz_pool_probe_private before insert or update on public.llm_models for each row execute function public.keep_pool_probe_private();
create trigger zzzz_pool_probe_private before insert or update on public.cover_models for each row execute function public.keep_pool_probe_private();
create trigger zzzz_pool_probe_private before insert or update on public.video_models for each row execute function public.keep_pool_probe_private();

create function public.pool_probe_passed(t text,k uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select case t
 when 'llm_models' then exists(select from public.llm_model_validation_evidence e join public.model_pool_admission_checks c on c.text_evidence_id=e.id where c.probe_id=k and e.model_id=k and e.checked_at is not null and exists(select from public.llm_models m where m.id=k and (m.image_parsing is distinct from 'gpt_vision' or exists(select from public.llm_model_validation_evidence ve where ve.id=c.vision_evidence_id and ve.model_id=k and ve.id<>e.id))))
 when 'cover_models' then exists(select from public.image_model_validations v join public.image_generation_requests i on i.record_id=v.image_record_id and i.user_id::text=v.user_id::text
   where v.model_id=k::text and v.state in ('completed','published') and i.delivery_state='delivered' and i.state='completed')
 when 'video_models' then exists(select from public.video_tasks v where v.model_id=k::text and v.status='completed'
   and v.completed_at is not null and nullif(v.task_id_external,'') is not null and coalesce(nullif(v.storage_url,''),nullif(v.video_url,'')) is not null and v.billing_state in ('settled','not_required'))
 else false end;
$$;

-- Project the exact candidate in a subtransaction and roll it back before exposing the private check.
-- This uses the established projection and credential revision checks even for a batch or a key rotation.
create function public.prepare_pool_admission(p_release uuid,p_actor uuid,p_snapshot_hash text,p_base uuid,p_base_hash text,p_image_only text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.model_pool_config_releases; b public.model_pool_config_releases; t record; m jsonb; models jsonb='[]'; result jsonb='[]'; c public.model_pool_admission_checks; clone uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('platform-configuration-publish:model-pool',0));
 select * into r from public.model_pool_config_releases where id=p_release for update;
 select * into b from public.model_pool_config_releases where is_current for share;
 if r.id is null or r.status<>'validated' or r.is_current or r.snapshot_sha256<>p_snapshot_hash
   or r.parent_release_id is distinct from b.id or b.id is distinct from p_base or b.snapshot_sha256 is distinct from p_base_hash then raise exception 'POOL_ADMISSION_STALE'; end if;
 if not exists(select from public.pool_admission_targets(r.id)) then return result; end if;
 begin
   if p_image_only is not null then
     perform public.publish_image_model_addition_only_atomic(p_actor,r.id,r.snapshot_sha256,b.id,b.snapshot_sha256,p_image_only,false,b.snapshot,r.snapshot);
   else
     perform public.publish_platform_configuration_release_atomic('model-pool',r.id,p_actor,r.snapshot_sha256,b.id,b.snapshot_sha256);
   end if;
   for t in select * from public.pool_admission_targets(r.id) loop
     m=public.pool_admission_physical(t.model_table,t.target_id);
     if m is null then raise exception 'POOL_ADMISSION_PROJECTION_MISSING'; end if;
     models=models||jsonb_build_array(jsonb_build_object('table',t.model_table,'name',t.model_name,'row',m));
   end loop;
   raise exception using errcode='ZX831',message='roll back admission rehearsal';
 exception when sqlstate 'ZX831' then null; end;
 for m in select value from jsonb_array_elements(models) loop
   select * into c from public.model_pool_admission_checks where release_id=p_release and model_table=m->>'table' and target_id=m#>>'{row,id}';
   if not found then
     clone=gen_random_uuid();
     -- A reserved namespace makes admin inventories and legacy bootstraps cheaply exclude probe records.
     clone=('ad17cafe-'||substr(clone::text,10))::uuid;
     insert into public.model_pool_admission_checks(release_id,model_table,target_id,probe_id,binding_hash)
       values(r.id,m->>'table',m#>>'{row,id}',clone,public.pool_admission_hash(m->'row')) returning * into c;
     execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I,$1)).*',c.model_table)
       using (m->'row')||jsonb_build_object('id',clone,'is_hidden',true,'is_active',false,'created_at',now(),'updated_at',now());
   elsif c.binding_hash<>public.pool_admission_hash(m->'row') then raise exception 'POOL_ADMISSION_STALE'; end if;
   result=result||jsonb_build_array(jsonb_build_object('modelTable',c.model_table,'name',m->>'name','targetId',c.target_id,'probeId',c.probe_id,'textPassed',c.text_evidence_id is not null,'needsVision',c.model_table='llm_models' and m#>>'{row,image_parsing}'='gpt_vision','visionPassed',c.vision_evidence_id is not null,'passed',public.pool_probe_passed(c.model_table,c.probe_id)));
 end loop;
 return result;
end $$;
-- Extend the existing video-only writer only for additional new non-video rows in a bulk import.
-- Reuse the established credential and video projections. Freeze the exact additional delta
-- so an unrelated text or image binding can never be projected by a mixed batch.
do $patch$
declare src text; before text; after text;
begin
 select pg_get_functiondef(p.oid) into src from pg_proc p where p.oid='public.publish_platform_configuration_release_atomic(text,uuid,uuid,text,uuid,text)'::regprocedure and md5(p.prosrc)='89e7097255d1dfdebef2ec401a7664d1';
 if src is null then raise exception 'POOL_ADMISSION_PUBLISHER_REVISION_UNKNOWN'; end if;
 src=replace(src,'v_video_upsert boolean := false;', 'v_extra jsonb :=''[]''; v_video_upsert boolean := false;');
 before='      IF v_model->>''kind'' IS DISTINCT FROM ''video'' OR';
 after=$addition$      IF v_pair.old_model is null and v_model->>'catalogState'='enabled' and
       ((v_model->>'kind'='image' and v_model#>>'{configuration,legacyTable}'='cover_models' and v_model->>'id'=v_model#>>'{configuration,legacyId}') or
        (v_model->>'kind'='agent' and v_model#>>'{configuration,legacyTable}'='llm_models' and v_model->>'id'='llm:'||(v_model#>>'{configuration,legacyId}'))) THEN
       if v_model#>>'{configuration,legacyId}' like 'ad17cafe-%' or public.pool_admission_physical(v_model#>>'{configuration,legacyTable}',v_model#>>'{configuration,legacyId}') is not null
          or not exists(select from public.platform_model_pending_credentials pc where pc.release_id=p_release_id and not pc.expected_exists and
            pc.model_key=concat(v_model#>>'{configuration,legacyTable}',':',v_model#>>'{configuration,legacyId}') and pc.credential_ref=v_model->>'credentialRef')
         then raise exception 'POOL_ADMISSION_BATCH_BINDING_CONFLICT'; end if;
       v_extra=v_extra||jsonb_build_array(jsonb_build_object('legacy_table',v_model#>>'{configuration,legacyTable}','legacy_id',v_model#>>'{configuration,legacyId}','removed',false));
       continue;
      END IF;
$addition$||before;
 if strpos(src,before)=0 then raise exception 'POOL_ADMISSION_PUBLISHER_REVISION_UNKNOWN'; end if;
 src=replace(src,before,after);
 before='      IF v_pending.model_key !~ ''^video_models:';
 src=replace(src,before,'      IF exists(select from jsonb_array_elements(v_extra) x where concat(x->>''legacy_table'','':'',x->>''legacy_id'')=v_pending.model_key) THEN continue; END IF;'||chr(10)||before);
 before='    -- Exact original model-pool pointer finalization';
 src=replace(src,before,$extra$    IF jsonb_array_length(v_extra)>0 THEN
       perform public.project_model_pool_configuration_atomic_before_explicit_protoco(v_candidate.snapshot,v_extra);
       update public.llm_models m set api_protocol_config=e#>'{configuration,protocolConfig}' from jsonb_array_elements(v_candidate.snapshot->'models') e
         where m.id::text=e#>>'{configuration,legacyId}' and e#>>'{configuration,legacyTable}'='llm_models'
          and exists(select from jsonb_array_elements(v_extra) x where x->>'legacy_table'='llm_models' and x->>'legacy_id'=m.id::text);
    END IF;
$extra$||before);
 execute src;
end $patch$;

-- A deferred trigger protects every publication path and sees only the final effective binding.
-- The rehearsal always rolls back before this constraint fires.
create function public.enforce_pool_admission() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare t record; c public.model_pool_admission_checks; v jsonb;
begin
 for t in select * from public.pool_admission_targets(new.id) loop
   select * into c from public.model_pool_admission_checks where release_id=new.id and model_table=t.model_table and target_id=t.target_id;
   v=public.pool_admission_physical(t.model_table,t.target_id);
   if c.probe_id is null or v is null or public.pool_admission_hash(v)<>c.binding_hash or not public.pool_probe_passed(t.model_table,c.probe_id) then raise exception 'POOL_ADMISSION_CHECK_REQUIRED'; end if;
   if t.model_table='llm_models' then update public.llm_models set user_access='available',is_active=true,is_hidden=false where id=t.target_id::uuid;
   elsif t.model_table='cover_models' then update public.cover_models set is_active=true,is_hidden=false where id=t.target_id;
   else update public.video_models set is_active=true,is_hidden=false,api_protocol_config=coalesce(api_protocol_config,'{}')-'__model_activation_gate' where id=t.target_id; end if;
   v=public.pool_admission_physical(t.model_table,t.target_id);
   if v is null or (v->>'is_active')::boolean is not true or (v->>'is_hidden')::boolean is not false or
     (t.model_table='llm_models' and v->>'user_access' is distinct from 'available') then raise exception 'POOL_ADMISSION_ACTIVATION_INCOMPLETE'; end if;
 end loop;
 return null;
end $$;
create constraint trigger enforce_pool_admission after update on public.model_pool_config_releases deferrable initially deferred
 for each row when (new.is_current and new.status='published' and not old.is_current) execute function public.enforce_pool_admission();

revoke all on function public.pool_admission_contract(jsonb),public.pool_admission_targets(uuid),public.pool_admission_hash(jsonb),public.pool_admission_physical(text,text),public.pool_probe_passed(text,uuid),public.keep_pool_probe_private(),public.enforce_pool_admission(),public.prepare_pool_admission(uuid,uuid,text,uuid,text,text) from public,anon,authenticated,service_role;
create function public.record_pool_text_probe(p_probe uuid,p_evidence uuid,p_hash text,p_vision boolean default false) returns boolean
language sql security definer set search_path=pg_catalog,public as $$
 with saved as (update public.model_pool_admission_checks c set text_evidence_id=case when p_vision then c.text_evidence_id else e.id end, vision_evidence_id=case when p_vision then e.id else c.vision_evidence_id end from public.llm_model_validation_evidence e
   where c.probe_id=p_probe and c.model_table='llm_models' and e.model_id=p_probe and e.id=p_evidence and e.configuration_hash=p_hash returning 1)
 select exists(select from saved);
$$;
revoke all on function public.record_pool_text_probe(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.record_pool_text_probe(uuid,uuid,text,boolean) to service_role;
grant execute on function public.prepare_pool_admission(uuid,uuid,text,uuid,text,text) to service_role;
notify pgrst,'reload schema';
