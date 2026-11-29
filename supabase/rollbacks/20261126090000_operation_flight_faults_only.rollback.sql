BEGIN;
DROP TRIGGER IF EXISTS operation_flight_faults_only ON public.operation_flight_events;
DROP FUNCTION IF EXISTS public.normalize_operation_fault_event();
COMMIT;
