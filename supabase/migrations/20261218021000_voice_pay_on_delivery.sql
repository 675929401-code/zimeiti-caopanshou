-- New cash orders only. Preserve the original atomic lifecycle and all
-- pre-existing charge/refund and replay paths. Older clients remain valid.
-- Roll back the app first. Keep these guards for any in-flight delivery orders.
DO $migration$
DECLARE
  fn regprocedure;
  src text;
  patched text;
BEGIN
  IF public.voice_metered_wallet_ready_v2() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'VOICE_WALLET_V2_REQUIRED';
  END IF;
  ALTER TABLE public.voice_billing_records
    ADD COLUMN IF NOT EXISTS voice_request_id text,
    ADD COLUMN IF NOT EXISTS billing_unit text,
    ADD COLUMN IF NOT EXISTS original_seconds numeric(20,6),
    ADD COLUMN IF NOT EXISTS unit_cost numeric(20,8);
  CREATE UNIQUE INDEX IF NOT EXISTS voice_billing_records_request_once
    ON public.voice_billing_records(voice_request_id) WHERE voice_request_id IS NOT NULL;
  ALTER TABLE public.voice_generation_requests DROP CONSTRAINT voice_generation_exemption_valid;
  ALTER TABLE public.voice_generation_requests ADD CONSTRAINT voice_generation_exemption_valid CHECK (
    (billing_exempt AND charge_credits = 0)
    OR (NOT billing_exempt AND charge_credits > 0)
    OR (NOT billing_exempt AND state <> 'completed' AND charge_credits = 0
        AND wallet_operation_id IS NULL AND quoted_credits > 0
        AND coalesce(price_snapshot->>'settlement','')='delivery-v3'
        AND coalesce(price_snapshot->>'voiceWallet','')='cash')
  );

  SELECT oid::regprocedure INTO STRICT fn FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='begin_voice_generation_atomic';
  src := pg_get_functiondef(fn);
  IF position('delivery-v3' IN src) = 0 THEN
    patched := replace(src,$old$AND v_charge <= 0) THEN$old$,
      $new$AND v_charge <= 0 AND coalesce(p_price_snapshot->>'settlement','') <> 'delivery-v3') THEN$new$);
    IF patched=src THEN RAISE EXCEPTION 'VOICE_DELIVERY_BEGIN_GUARD'; END IF;
    src := patched;
    patched := replace(src,$old$IF v_charge > 0 THEN$old$,
      $new$IF p_price_snapshot->>'settlement' = 'delivery-v3' THEN
    IF p_price_snapshot->>'voiceWallet' IS DISTINCT FROM 'cash' OR v_charge <> 0 OR v_quoted <= 0
       OR coalesce(p_billing_exempt,false) OR coalesce((p_price_snapshot->>'creditsPerYuan')::numeric,0) <= 0
       OR coalesce((p_price_snapshot->>'unitPriceRmb')::numeric,0) <= 0 THEN
      RAISE EXCEPTION 'VOICE_LIFECYCLE_PRICE_INVALID';
    END IF;
    -- Read-only minimum balance check. No hold and no operation until delivery.
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_user_id AND cash_balance >=
       CASE WHEN p_phase='seed-audio' THEN round((p_price_snapshot->>'unitPriceRmb')::numeric / 60,6)
         ELSE round(v_quoted / (p_price_snapshot->>'creditsPerYuan')::numeric,6) END) THEN
      RAISE EXCEPTION 'INSUFFICIENT_CASH';
    END IF;
  ELSIF v_charge > 0 THEN$new$);
    IF patched=src THEN RAISE EXCEPTION 'VOICE_DELIVERY_BEGIN_REQUIRED'; END IF;
    EXECUTE patched;
  END IF;

  SELECT oid::regprocedure INTO STRICT fn FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='finalize_voice_generation_atomic';
  src := pg_get_functiondef(fn);
  IF position('delivery-v3' IN src) = 0 THEN
    patched := replace(src,$old$UPDATE public.voice_generation_requests
     SET state = 'completed',$old$,
      $new$IF v_request.price_snapshot->>'settlement' = 'delivery-v3' THEN
    DECLARE
      v_cash numeric(20,6) := (p_response#>>'{data,cashCharged}')::numeric;
      v_fx numeric := (v_request.price_snapshot->>'creditsPerYuan')::numeric;
      v_unit numeric := (v_request.price_snapshot->>'unitPriceRmb')::numeric;
      v_seconds numeric := (p_response#>>'{data,originalDuration}')::numeric;
      v_paid numeric(20,6) := round(v_cash*v_fx,6);
      v_wallet jsonb;
      v_metered boolean := v_request.phase='seed-audio';
      v_cost numeric(20,6) := (p_response#>>'{data,billing,costPriceRmb}')::numeric;
      v_cost_rate numeric := (v_request.price_snapshot->>'unitCostRmb')::numeric;
      v_chars integer := CASE WHEN v_metered THEN 0 ELSE (p_response#>>'{data,billing,charCount}')::integer END;
    BEGIN
      IF v_request.price_snapshot->>'voiceWallet' IS DISTINCT FROM 'cash' OR v_request.billing_exempt
        OR v_request.wallet_operation_id IS NOT NULL OR v_request.charge_credits <> 0
        OR v_cost IS NULL OR v_cost<0 OR v_cost_rate IS NULL OR v_cost_rate<=0
        OR (NOT v_metered AND (v_chars IS NULL OR v_chars<=0))
        OR (coalesce((v_request.price_snapshot->>'profitMargin')::numeric,0)=0 AND v_cash<>v_cost)
        OR v_cash IS NULL OR v_cash <= 0 OR v_paid IS NULL OR v_paid <= 0 OR v_paid > v_request.quoted_credits
        OR (v_request.phase IN ('tts','mix') AND v_paid <> v_request.quoted_credits)
        OR (p_response#>>'{data,paidAmount}')::numeric IS DISTINCT FROM v_cash
        OR (p_response#>>'{data,billing,cashCharged}')::numeric IS DISTINCT FROM v_cash
        OR (v_request.phase='seed-audio' AND (v_seconds IS NULL OR v_seconds<=0
          OR v_cash<>round(v_unit*v_seconds/60,6)))
        OR NOT EXISTS (SELECT 1 FROM public.user_files WHERE id::text=trim(p_asset_id) AND user_id::text = v_request.user_id)
      THEN RAISE EXCEPTION 'VOICE_LIFECYCLE_FINALIZE_INVALID'; END IF;
      v_wallet := public.apply_wallet_operation_atomic(v_request.user_id,'cash_charge',
        v_request.billing_idempotency_key,v_cash,'智音工坊成品结算',
        jsonb_build_object('route','/api/voice/tts','precision','voice-meter-v2',
          'voice_request_id',v_request.request_id,'client_request_id',v_request.client_request_id,
          'phase',v_request.phase,'model_id',v_request.model_id,'settlement','delivery-v3',
          'asset_id',p_asset_id,'price_snapshot',v_request.price_snapshot));
      IF (v_wallet->>'success')::boolean IS DISTINCT FROM true OR nullif(v_wallet->>'operation_id','') IS NULL
         OR coalesce((v_wallet->>'already_fulfilled')::boolean,false) THEN
        RAISE EXCEPTION 'VOICE_LIFECYCLE_WALLET_RESULT_INVALID';
      END IF;
      v_request.charge_credits := v_paid;
      v_request.wallet_operation_id := (v_wallet->>'operation_id')::bigint;
      -- Copy the actual cash ledger, including its before/after balances. Never use points here.
      INSERT INTO public.voice_billing_records
        (voice_request_id,user_id,model_id,model_name,voice_type,total_char,text_char,
         unit_cost,billing_unit,original_seconds,cost_per_10k,profit_rate,real_cost,
         charge_amount,profit,balance_before,balance_after,status,voice_id)
      SELECT v_request.request_id, v_request.user_id, v_request.model_id,
        coalesce(p_response#>>'{data,billing,modelName}',v_request.model_id),
        CASE v_request.phase WHEN 'seed-audio' THEN 'audio_gen' WHEN 'dual' THEN 'tts_dual' ELSE v_request.phase END,
        v_chars,v_chars,v_cost_rate,CASE WHEN v_metered THEN '分钟' ELSE '千字符' END,
        CASE WHEN v_metered THEN v_seconds END,CASE WHEN v_metered THEN 0 ELSE v_cost_rate*10 END,
        (v_request.price_snapshot->>'profitMargin')::numeric,v_cost,v_cash,v_cash-v_cost,
        w.balance_before,w.balance_after,'success',p_metadata->>'voice_id'
      FROM public.wallet_operations w WHERE w.id=v_request.wallet_operation_id AND w.user_id=v_request.user_id
        AND w.wallet='cash' AND w.delta=-v_cash;
      IF NOT FOUND THEN RAISE EXCEPTION 'VOICE_LIFECYCLE_WALLET_RESULT_INVALID'; END IF;
    END;
  END IF;
  UPDATE public.voice_generation_requests
     SET charge_credits = v_request.charge_credits,
         wallet_operation_id = v_request.wallet_operation_id,
         state = 'completed',$new$);
    IF patched=src THEN RAISE EXCEPTION 'VOICE_DELIVERY_FINALIZE_REQUIRED'; END IF;
    EXECUTE patched;
  END IF;
END
$migration$;
NOTIFY pgrst, 'reload schema';
