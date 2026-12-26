-- New paid storyboard images only. Keep prior wallet receipts and other
-- image surfaces unchanged. Rollback: drain unexpired holds, restore the
-- three readers from 20261221033000, then remove the trigger and functions.
CREATE TABLE IF NOT EXISTS public.storyboard_image_cash_holds (
  record_id text PRIMARY KEY REFERENCES public.image_generation_requests(record_id),
  user_id text NOT NULL,
  amount numeric(20,6) NOT NULL CHECK (amount > 0 AND amount < 'Infinity'::numeric),
  reference_id text NOT NULL,
  metadata jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held','captured','released','expired')),
  UNIQUE(user_id, reference_id)
);
CREATE INDEX IF NOT EXISTS storyboard_active_image_holds
  ON public.storyboard_image_cash_holds(user_id,expires_at) WHERE state='held';
ALTER TABLE public.storyboard_image_cash_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storyboard_image_cash_holds FROM PUBLIC,anon,authenticated,service_role;

-- All writers hold the users row before checking available cash. Receipt
-- verification must match the wallet trigger, including its own-task exclusion.
CREATE OR REPLACE FUNCTION public.generation_held_cash_v1(p_actor text,p_except_video text DEFAULT NULL)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(sum(h.amount),0) + (
    SELECT coalesce(sum(round(coalesce(task.billing_reserved_yuan, task.billing_price_yuan)::numeric, 2)), 0)
    FROM public.video_tasks task
   WHERE task.user_id::text = p_actor
     AND task.id::text IS DISTINCT FROM p_except_video
     AND task.status NOT IN ('completed', 'failed', 'cancelled', 'expired')
     AND coalesce(task.billing_exempt, false) IS NOT TRUE
     AND coalesce(task.explicitly_free, false) IS NOT TRUE
     AND round(coalesce(task.billing_reserved_yuan, task.billing_price_yuan, 0)::numeric, 2) > 0
     AND NOT coalesce((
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
     AND (task.billing_unit = 'token' OR coalesce(task.billing_state, 'reserved') NOT IN (
       'submission_failed', 'settled_pending_commit', 'settled', 'legacy_h3_settled', 'not_required'
     ))
     AND NOT EXISTS (
       SELECT 1 FROM public.wallet_operations operation
        WHERE operation.user_id = task.user_id::text AND operation.wallet = 'cash'
          AND operation.operation_kind = 'cash_charge' AND operation.status = 'completed'
          AND operation.idempotency_key = task.billing_idempotency_key
          AND round(operation.amount, 2) = round(task.billing_price_yuan, 2)
          AND round(operation.delta, 2) = -round(task.billing_price_yuan, 2)
     )
  ) FROM public.storyboard_image_cash_holds h WHERE h.user_id=p_actor
    AND h.state='held' AND h.expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION public.generation_held_cash_v1(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.read_generation_cash_v1(p_actor text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object('cashCents', round(cash_balance*100),
    'heldCents', round(public.generation_held_cash_v1(p_actor)*100))
    FROM public.users WHERE id::text=p_actor
$$;
REVOKE ALL ON FUNCTION public.read_generation_cash_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_generation_cash_v1(text) TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_storyboard_image_v1(
  p_actor text, p_record text, p_fingerprint text, p_reference text, p_amount numeric, p_metadata jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  r public.image_generation_requests%ROWTYPE;
  available numeric;
BEGIN
  SELECT * INTO r FROM public.image_generation_requests
    WHERE record_id=p_record AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND OR r.state <> 'intent' OR r.response IS NOT NULL
     OR r.provider_dispatch_receipt IS NOT NULL OR r.provider_submission_receipt IS NOT NULL
     OR r.payload_fingerprint IS DISTINCT FROM p_fingerprint
     OR r.request_snapshot->>'surface' IS DISTINCT FROM 'storyboard-workbench'
     OR r.request_snapshot->>'billingExempt' IS DISTINCT FROM 'false'
     OR (r.request_snapshot->>'quotedPriceYuan')::numeric IS DISTINCT FROM p_amount
     OR p_amount IS NULL OR p_amount<=0 OR p_amount<>round(p_amount,2)
     OR p_reference IS DISTINCT FROM 'image:h3_'||left(encode(sha256(convert_to(p_actor||':'||r.client_idempotency_key,'UTF8')),'hex'),48)
     OR EXISTS (SELECT FROM public.wallet_operations WHERE user_id=p_actor AND idempotency_key IN (p_reference,p_reference||':release'))
  THEN RAISE EXCEPTION 'STORYBOARD_HOLD_IDENTITY_CONFLICT'; END IF;
  SELECT round(cash_balance,2) INTO STRICT available FROM public.users WHERE id::text=p_actor FOR UPDATE;
  available := available - public.generation_held_cash_v1(p_actor);
  IF available IS NULL OR available<p_amount THEN
    RETURN jsonb_build_object('reserved',false,'availableCents',greatest(0,round(available*100)));
  END IF;
  INSERT INTO public.storyboard_image_cash_holds(record_id,user_id,amount,reference_id,metadata,expires_at)
    VALUES(p_record,p_actor,p_amount,p_reference,p_metadata,clock_timestamp()+interval '15 minutes');
  RETURN jsonb_build_object('reserved',true);
END $$;
REVOKE ALL ON FUNCTION public.reserve_storyboard_image_v1(text,text,text,text,numeric,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_storyboard_image_v1(text,text,text,text,numeric,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_video_budget_reservation_atomic()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_cash_balance numeric(20,6);
  v_requested_amount numeric(20,6);
  v_reserved_before numeric(20,6);
BEGIN
  v_requested_amount := round(coalesce(NEW.billing_reserved_yuan, NEW.billing_price_yuan, 0)::numeric, 2);
  IF coalesce(NEW.billing_exempt, false) OR coalesce(NEW.explicitly_free, false)
     OR v_requested_amount <= 0 THEN RETURN NEW; END IF;
  SELECT * INTO v_user FROM public.users WHERE id::text = NEW.user_id::text FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VIDEO_BUDGET_USER_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  v_reserved_before := public.generation_held_cash_v1(NEW.user_id::text);
  v_cash_balance := round(coalesce(v_user.cash_balance, 0)::numeric, 2);
  IF v_reserved_before + v_requested_amount > v_cash_balance THEN
    RAISE EXCEPTION 'VIDEO_BUDGET_RESERVATION_INSUFFICIENT' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('cash_balance', v_cash_balance, 'reserved_before', v_reserved_before,
        'requested_amount', v_requested_amount, 'available_before', v_cash_balance - v_reserved_before)::text;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_video_token_wallet_charge_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_task public.video_tasks%ROWTYPE;
  v_existing public.wallet_operations%ROWTYPE;
  v_id text;
  v_excluded_task text;
  v_balance numeric;
  v_held numeric;
BEGIN
  -- All currently supported cash debits are cash_charge. Testing delta too
  -- prevents a future debit kind from accidentally bypassing video holds.
  IF NEW.wallet <> 'cash' OR NEW.delta >= 0 THEN RETURN NEW; END IF;
  SELECT round(coalesce(cash_balance, 0), 2) INTO v_balance
    FROM public.users WHERE id::text = NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VIDEO_BUDGET_USER_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  -- BEFORE INSERT also executes before ON CONFLICT DO NOTHING. A completed
  -- matching operation is a read-only replay, even if the remaining cash is low.
  SELECT * INTO v_existing FROM public.wallet_operations
   WHERE user_id = NEW.user_id AND operation_kind = NEW.operation_kind AND idempotency_key = NEW.idempotency_key;
  IF FOUND AND v_existing.status = 'completed' AND v_existing.wallet = NEW.wallet
     AND v_existing.amount = NEW.amount AND v_existing.delta = NEW.delta THEN RETURN NEW; END IF;

  SELECT id::text INTO v_id FROM public.video_tasks
   WHERE (user_id::text = NEW.user_id AND billing_idempotency_key = NEW.idempotency_key)
      OR (billing_unit = 'token' AND id::text = coalesce(NEW.metadata->>'video_task_id', ''))
   ORDER BY (user_id::text = NEW.user_id AND billing_idempotency_key = NEW.idempotency_key) DESC, id::text LIMIT 1;
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_task FROM public.video_tasks WHERE id::text = v_id FOR UPDATE;
    IF v_task.billing_unit = 'token' AND (
       v_task.user_id::text IS DISTINCT FROM NEW.user_id
       OR NEW.metadata->>'video_task_id' IS DISTINCT FROM v_id
       OR NEW.metadata->>'phase' IS DISTINCT FROM 'video_terminal'
       OR NEW.idempotency_key IS DISTINCT FROM v_task.billing_idempotency_key
       OR NEW.status IS DISTINCT FROM 'processing'
       OR v_task.status IN ('failed', 'cancelled', 'expired')
       OR coalesce(v_task.billing_state, '') NOT IN ('billing_pending', 'failed', 'settled_pending_commit', 'settled')
       OR v_task.billing_token_usage IS NULL
       OR v_task.billing_token_usage->>'schema' IS DISTINCT FROM 'video_token_usage.v1'
       OR jsonb_typeof(v_task.billing_token_usage->'totalTokens') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_task.billing_token_usage->'completionTokens') IS DISTINCT FROM 'number'
       OR (v_task.billing_token_usage->>'totalTokens')::numeric <= 0
       OR v_task.billing_token_usage->>'totalTokens' IS DISTINCT FROM v_task.billing_token_usage->>'completionTokens'
       OR v_task.billing_token_usage->>'providerTaskId' IS DISTINCT FROM v_task.task_id_external
       OR NEW.amount IS DISTINCT FROM (v_task.billing_token_usage->>'saleAmountYuan')::numeric
       OR NEW.amount IS DISTINCT FROM v_task.billing_price_yuan
       OR NEW.delta IS DISTINCT FROM -NEW.amount
       OR NEW.amount > v_task.billing_reserved_yuan) THEN
      RAISE EXCEPTION 'VIDEO_TOKEN_WALLET_CHARGE_BLOCKED' USING ERRCODE = '23514';
    END IF;
    -- A metadata claim alone never authorizes releasing somebody else's hold.
    IF NEW.operation_kind = 'cash_charge' AND v_task.user_id::text = NEW.user_id
       AND NEW.idempotency_key = v_task.billing_idempotency_key
       AND NEW.amount = round(v_task.billing_price_yuan, 2) AND NEW.delta = -NEW.amount
       AND coalesce(v_task.billing_state, '') NOT IN ('usage_pending', 'billing_review', 'quote_exceeded')
       AND v_task.status NOT IN ('failed', 'cancelled', 'expired') THEN v_excluded_task := v_id; END IF;
  END IF;

  v_held := public.generation_held_cash_v1(NEW.user_id,v_excluded_task);
  IF v_balance - v_held < NEW.amount THEN
    RAISE EXCEPTION 'VIDEO_BUDGET_CASH_RESERVED' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.read_publish_cash_available(p_actor text) RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_balance numeric;v_held numeric;
BEGIN
 PERFORM public.pub_cash_assert_reader(p_actor);
 SELECT round(coalesce(cash_balance,0),2) INTO v_balance FROM public.users WHERE id=p_actor;
 v_held := public.generation_held_cash_v1(p_actor);
 RETURN greatest(0,round((v_balance-v_held)*100))::bigint;
END $$;

-- A verified private original and its unique debit commit together. Failed
-- saves and failed wallet operations roll back the entire transition.
CREATE OR REPLACE FUNCTION public.finalize_storyboard_image_hold_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  h public.storyboard_image_cash_holds%ROWTYPE;
  receipt jsonb;
  img jsonb := NEW.response;
BEGIN
  SELECT * INTO h FROM public.storyboard_image_cash_holds WHERE record_id=NEW.record_id FOR UPDATE;
  IF NOT FOUND OR h.state='captured' THEN RETURN NEW; END IF;
  IF NEW.user_id IS DISTINCT FROM h.user_id OR OLD.payload_fingerprint IS DISTINCT FROM NEW.payload_fingerprint
    THEN RAISE EXCEPTION 'STORYBOARD_HOLD_IDENTITY_CONFLICT'; END IF;
  IF NEW.state='failed_unknown' THEN
    UPDATE public.storyboard_image_cash_holds SET state=CASE WHEN expires_at<=clock_timestamp() THEN 'expired' ELSE 'released' END
      WHERE record_id=h.record_id AND state='held';
    RETURN NEW;
  END IF;
  IF NEW.state<>'completed' THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.users WHERE id::text=h.user_id FOR UPDATE;
  IF h.state<>'held' OR h.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'STORYBOARD_HOLD_EXPIRED'; END IF;
  IF img->>'storyboardArchive' IS DISTINCT FROM 'original.v1'
    OR img->>'storageProvider' IS DISTINCT FROM 'tencent_cos'
    OR coalesce(img->>'originalSha256','') !~ '^[a-f0-9]{64}$'
    OR coalesce(img->>'storageKey','') !~ ('^generated-images/storyboard/[0-9]{4}/[0-9]{2}/[0-9]{2}/'||h.record_id||'-'||(img->>'originalSha256')||'[.](jpg|png|webp)$')
    OR coalesce((img->>'fileSize')::numeric,0) NOT BETWEEN 1 AND 31457280
    OR coalesce((img->>'width')::integer,0)<1 OR coalesce((img->>'height')::integer,0)<1
    THEN RAISE EXCEPTION 'STORYBOARD_ORIGINAL_REQUIRED'; END IF;
  UPDATE public.storyboard_image_cash_holds SET state='captured' WHERE record_id=h.record_id;
  receipt := public.apply_wallet_operation_atomic(h.user_id,'cash_charge',h.reference_id,h.amount,
    '分镜图生成成功 '||coalesce(h.metadata->>'model_name',''),h.metadata);
  IF receipt->>'success' IS DISTINCT FROM 'true' OR receipt->>'operation_id' IS NULL
     OR (receipt->>'amount')::numeric IS DISTINCT FROM h.amount
    THEN RAISE EXCEPTION 'STORYBOARD_CHARGE_NOT_CONFIRMED'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.finalize_storyboard_image_hold_v1() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS finalize_storyboard_image_hold ON public.image_generation_requests;
CREATE TRIGGER finalize_storyboard_image_hold BEFORE UPDATE OF state ON public.image_generation_requests
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state AND OLD.request_snapshot->>'surface'='storyboard-workbench')
  EXECUTE FUNCTION public.finalize_storyboard_image_hold_v1();

-- Timeouts release spending capacity by expiry, even with no browser open.
-- Status reads also close the original request so no late callback may bill.
CREATE OR REPLACE FUNCTION public.expire_storyboard_image_v1(p_actor text,p_record text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.image_generation_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.image_generation_requests WHERE record_id=p_record AND user_id=p_actor FOR UPDATE;
  IF NOT FOUND OR r.state='completed' OR r.response->>'schema'='image_request_rejection.v1' THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT FROM public.storyboard_image_cash_holds WHERE record_id=r.record_id AND user_id=p_actor
      AND state IN ('held','released') AND expires_at<=clock_timestamp()) THEN RETURN false; END IF;
  UPDATE public.image_generation_requests SET state='failed_unknown',updated_at=now(),
    response=jsonb_build_object('schema','image_request_rejection.v1','source','platform',
       'code','STORYBOARD_IMAGE_TIMEOUT','payloadFingerprint',r.payload_fingerprint)
    WHERE record_id=p_record;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.expire_storyboard_image_v1(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.expire_storyboard_image_v1(text,text) TO service_role;
