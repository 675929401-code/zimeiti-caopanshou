BEGIN;
DROP FUNCTION public.segmenter_save_operation(uuid,uuid,jsonb);
DROP TABLE public.segmenter_save_receipts;
COMMIT;
