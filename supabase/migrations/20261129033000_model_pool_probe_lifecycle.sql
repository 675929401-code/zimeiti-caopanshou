-- A private verifier keeps its historical ID and receipts after a release decision.
-- Only the active model or the editable draft needs the actual credential.
create or replace function public.keep_pool_probe_private() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare release_status text;
begin
 select r.status into release_status from public.model_pool_admission_checks c
 join public.model_pool_config_releases r on r.id=c.release_id
 where c.probe_id::text=new.id::text and c.model_table=tg_table_name;
 if found then
   if tg_op='UPDATE' and public.pool_admission_hash(to_jsonb(old))<>public.pool_admission_hash(to_jsonb(new)) then
     if release_status not in ('published','superseded','failed') or new.api_key is distinct from ''
       or public.pool_admission_hash(to_jsonb(old)-'api_key')<>public.pool_admission_hash(to_jsonb(new)-'api_key') then
       raise exception 'POOL_PROBE_IMMUTABLE';
     end if;
   end if;
   new.is_active=false;
   new.is_hidden=true;
   if tg_table_name='llm_models' then new.user_access='hidden'; end if;
 elsif tg_table_name='llm_models' and tg_op='UPDATE' then
   if old.user_access='available' and new.user_access='pending_model_activation' and not new.is_hidden
     and public.pool_admission_hash(to_jsonb(old))=public.pool_admission_hash(to_jsonb(new)) then
     new.user_access='available'; new.is_active=true;
   end if;
 end if;
 return new;
end $$;

create function public.clear_finished_pool_probe_credentials() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare c record;
begin
 for c in select model_table,probe_id from public.model_pool_admission_checks where release_id=new.id loop
   execute format('update public.%I set api_key='''' where id::text=$1 and api_key is distinct from ''''',c.model_table) using c.probe_id::text;
 end loop;
 return null;
end $$;
-- Deferred admission checks run first, then the private verifier can be scrubbed.
create constraint trigger zz_clear_finished_pool_probe_credentials after update on public.model_pool_config_releases
 deferrable initially deferred for each row when (new.status in ('published','failed') and old.status is distinct from new.status)
 execute function public.clear_finished_pool_probe_credentials();
revoke all on function public.clear_finished_pool_probe_credentials() from public,anon,authenticated,service_role;

