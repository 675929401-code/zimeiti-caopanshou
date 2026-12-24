-- A confirmed over-cap token receipt is ineligible for automatic settlement.
-- Keep the original task, accepted cap and usage for review. A later, separate
-- settlement would require fresh authorization and a new balance check.
-- Replace the same predicate in all three readers without resetting their
-- existing locks, provider binding, idempotency checks, owners or grants.
-- Rollback: restore the pre-migration definitions of these three functions.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  anchor constant text := 'AND (task.billing_unit';
  filter_sql constant text := $predicate$AND NOT coalesce((
       task.status = 'finalizing' AND task.billing_unit = 'token'
       AND task.billing_state = 'quote_exceeded'
       AND task.billing_operation_id IS NULL AND coalesce(task.price_charged,0) = 0
       AND task.billing_token_usage_conflict IS NULL
       AND task.billing_token_quote->>'schema' = 'video_token_quote.v1'
       AND task.billing_token_usage->>'schema' = 'video_token_usage.v1'
       AND nullif(task.task_id_external, '') = task.billing_token_usage->>'providerTaskId'
       AND task.billing_reserved_yuan > 0
       AND task.billing_token_quote->'maxChargeYuan' = to_jsonb(task.billing_reserved_yuan)
       AND jsonb_typeof(task.billing_token_usage->'saleAmountYuan') = 'number'
       AND task.billing_token_usage->'saleAmountYuan' > to_jsonb(task.billing_reserved_yuan)
     ), false)
     $predicate$;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.enforce_video_budget_reservation_atomic()'::regprocedure,
    'public.guard_video_token_wallet_charge_v1()'::regprocedure,
    'public.read_publish_cash_available(text)'::regprocedure
  ] LOOP
    definition := pg_get_functiondef(target);
    IF strpos(definition, filter_sql || anchor) > 0 THEN CONTINUE; END IF;
    IF array_length(string_to_array(definition, anchor), 1) <> 2
       OR strpos(definition, 'task.billing_reserved_yuan') = 0 THEN
      RAISE EXCEPTION 'Unexpected reservation logic in %', target;
    END IF;
    EXECUTE replace(definition, anchor, filter_sql || anchor);
  END LOOP;
END
$migration$;
