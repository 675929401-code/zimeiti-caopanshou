-- Parallel requests can collide on a second unique index before PostgreSQL
-- sees the explicit ON CONFLICT target. Serialize only identical logical
-- requests. Keep each existing validation, billing check and replay branch.
-- V1 and V2 share the image ledger and therefore also share their lock key.
do $migration$
declare
  fn regprocedure;
  body text;
  needle text;
  guard_sql text;
  is_voice boolean;
begin
  foreach fn in array array[
    'public.claim_image_generation_request(text,text,text,text,text,text)'::regprocedure,
    'public.claim_image_generation_request_v2(text,text,text,text,text,text,jsonb)'::regprocedure,
    'public.begin_voice_generation_atomic(text,text,text,text,text,text,text,numeric,numeric,boolean,jsonb,jsonb)'::regprocedure
  ] loop
    body := pg_get_functiondef(fn);
    is_voice := fn::text like '%begin_voice_generation_atomic(%';
    needle := case when is_voice then 'INSERT INTO public.voice_generation_requests ('
                   else 'INSERT INTO public.image_generation_requests (' end;
    if strpos(body, needle) = 0 then needle := lower(needle); end if;
    guard_sql := case when is_voice then
      $voice$perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('media:voice:' || trim(p_user_id) || ':' || trim(p_phase) || ':' || trim(p_client_request_id), 0));$voice$
    else
      $image$perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('media:image:' || trim(p_user_id) || ':' || trim(p_client_idempotency_key), 0));$image$
    end;
    if strpos(body, guard_sql) > 0 then continue; end if;
    if array_length(string_to_array(body, needle), 1) is distinct from 2
       or strpos(lower(body), 'on conflict (user_id, client_') = 0 then
      raise exception 'Unexpected media claim function definition for %', fn;
    end if;
    execute replace(body, needle, guard_sql || E'\n  ' || needle);
  end loop;
end
$migration$;
