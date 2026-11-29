BEGIN;

DROP FUNCTION IF EXISTS public.purge_formatter_save_receipts(integer);
DROP FUNCTION IF EXISTS public.formatter_save_operation(uuid,uuid,text,text,text,text,jsonb,integer,integer);
DROP TABLE IF EXISTS public.formatter_save_receipts;

COMMIT;
