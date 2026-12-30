-- Additive. Deploy before the UI. Roll back by disabling the UI; retain saved member documents.
create table if not exists public.business_ip_creator_works (
 id uuid primary key,
 user_id varchar not null references public.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 90),
 entries jsonb not null default '[]'::jsonb check(jsonb_typeof(entries)='array' and jsonb_array_length(entries) between 1 and 100 and octet_length(entries::text)<=800000),
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists business_ip_creator_works_owner_recent on public.business_ip_creator_works(user_id,updated_at desc,id);
alter table public.business_ip_creator_works enable row level security;
revoke all on public.business_ip_creator_works from anon,authenticated,public;
grant select,insert,update,delete on public.business_ip_creator_works to service_role;
notify pgrst, 'reload schema';