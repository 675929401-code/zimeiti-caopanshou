begin;

-- 用户偏好是长期数据：部署只替换 release 目录与指针，不触碰本表。
-- 智能体/功能下线时不删除偏好，只让它进入 dormant 状态；账号删除时随用户级联删除。
create table if not exists public.user_preferences (
  user_id varchar(36) not null references public.users(id) on delete cascade,
  scope text not null,
  target_id text not null,
  preference_key text not null,
  value jsonb not null,
  schema_version integer not null default 1,
  source text not null default 'user',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_preferences_scope_check check (scope in ('agent', 'feature', 'ui')),
  constraint user_preferences_target_check check (target_id <> '' and length(target_id) <= 128),
  constraint user_preferences_key_check check (preference_key ~ '^[a-z0-9_]{1,64}$'),
  constraint user_preferences_schema_check check (schema_version >= 1),
  constraint user_preferences_source_check check (source in ('user', 'migration')),
  primary key (user_id, scope, target_id, preference_key)
);

create index if not exists user_preferences_updated_idx
  on public.user_preferences (updated_at desc);

alter table public.user_preferences enable row level security;
drop policy if exists user_preferences_client_deny on public.user_preferences;
create policy user_preferences_client_deny
  on public.user_preferences
  for all
  to authenticated
  using (false)
  with check (false);

-- 只追加的偏好变更审计：谁、何时、从什么改成什么。删除账号时一并级联删除。
create table if not exists public.user_preference_events (
  id bigserial primary key,
  user_id varchar(36) not null references public.users(id) on delete cascade,
  scope text not null,
  target_id text not null,
  preference_key text not null,
  previous_value jsonb,
  new_value jsonb,
  schema_version integer not null,
  operation text not null,
  actor text not null default 'user',
  created_at timestamptz not null default now(),
  constraint user_preference_events_operation_check check (operation in ('set', 'reset', 'migrate')),
  constraint user_preference_events_actor_check check (actor in ('user', 'admin', 'system'))
);

create index if not exists user_preference_events_user_idx
  on public.user_preference_events (user_id, created_at desc);

alter table public.user_preference_events enable row level security;
drop policy if exists user_preference_events_client_deny on public.user_preference_events;
create policy user_preference_events_client_deny
  on public.user_preference_events
  for all
  to authenticated
  using (false)
  with check (false);

-- 只有服务端 service role 可以读写偏好；客户端必须走 API。
revoke all on table public.user_preferences from anon;
revoke all on table public.user_preferences from authenticated;
grant select, insert, update, delete on table public.user_preferences to service_role;

revoke all on table public.user_preference_events from anon;
revoke all on table public.user_preference_events from authenticated;
grant select, insert on table public.user_preference_events to service_role;
grant usage, select on sequence public.user_preference_events_id_seq to service_role;

commit;
