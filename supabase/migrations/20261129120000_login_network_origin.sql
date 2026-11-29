BEGIN;
SET LOCAL lock_timeout = '8s';
ALTER TABLE public.login_logs ADD COLUMN network_source text
  CHECK (network_source IN ('direct','proxy','loopback','unverified'));
COMMENT ON COLUMN public.login_logs.network_source IS '来源于登录当次服务端核验。NULL 表示旧记录没有来源标记。';
NOTIFY pgrst,'reload schema';
COMMIT;
