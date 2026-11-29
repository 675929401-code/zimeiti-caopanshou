-- Direct writes by the service role also evaluate the reliable-ingest CHECK
-- expression. Postgres resolves helper permissions even for legacy rows.
GRANT EXECUTE ON FUNCTION public.security_reliability_text_is_safe(text) TO service_role;
