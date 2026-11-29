-- Keep the candidate receipt while clearing its staged secret on discard.
alter table public.platform_model_pending_credentials
  drop constraint platform_model_pending_credentials_state_check,
  drop constraint platform_model_pending_credentials_check1,
  add check (state in ('pending','applied','discarded')),
  add check (
    (state='pending' and secret_value is not null and length(secret_value)>0 and applied_at is null)
    or (state='applied' and secret_value is null and applied_at is not null)
    or (state='discarded' and secret_value is null and applied_at is null)
  );

create or replace function public.platform_model_pending_credential_immutable_guard()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and old.state='pending' and new.secret_value is null
    and (to_jsonb(new)-'state'-'secret_value'-'applied_at')=(to_jsonb(old)-'state'-'secret_value'-'applied_at') then
    if new.state='applied' and new.applied_at is not null then return new; end if;
    if new.state='discarded' and new.applied_at is null and exists (
      select 1 from public.model_pool_config_releases r
      where r.id=old.release_id and r.status='failed' and not r.is_current
    ) then return new; end if;
  end if;
  raise exception 'PLATFORM_CONFIGURATION_PENDING_CREDENTIAL_IMMUTABLE';
end $$;

create function public.clear_discarded_model_pool_candidate_credentials()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  update public.platform_model_pending_credentials
    set state='discarded',secret_value=null
    where release_id=new.id and state='pending';
  return null;
end $$;
create trigger clear_discarded_model_pool_candidate_credentials after update on public.model_pool_config_releases
  for each row when (new.status='failed' and not new.is_current and old.status is distinct from new.status)
  execute function public.clear_discarded_model_pool_candidate_credentials();
revoke all on function public.clear_discarded_model_pool_candidate_credentials() from public,anon,authenticated,service_role;
