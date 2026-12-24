-- Voice-only precision and settlement. The existing counters remain credit
-- equivalents for compatibility. The frozen snapshot selects the ledger.
-- No grants, balance columns or outstanding orders are rewritten.
DO $migration$
DECLARE
  fn regprocedure;
  src text;
  patched text;
BEGIN
  fn := 'public.apply_wallet_operation_atomic(text,text,text,numeric,text,jsonb)'::regprocedure;
  src := pg_get_functiondef(fn);
  IF position('voice-meter-v2' IN src) = 0 THEN
    patched := replace(src, $old$WHEN v_wallet = 'cash' THEN round(p_amount, 2)$old$,
      $new$WHEN v_wallet = 'cash' AND v_kind IN ('cash_charge','cash_refund')
        AND p_metadata->>'precision' = 'voice-meter-v2'
        AND ((v_key LIKE 'voice:%' AND p_metadata->>'route' = '/api/voice/tts')
          OR (v_key LIKE 'commerce-voice-%' AND p_metadata->>'source' = 'commerce.voice'))
        THEN round(p_amount, 6)
      WHEN v_wallet = 'cash' THEN round(p_amount, 2)$new$);
    IF patched = src THEN RAISE EXCEPTION 'VOICE_WALLET_PRECISION_CONTRACT_CHANGED'; END IF;
    EXECUTE patched;
  END IF;

  SELECT oid::regprocedure INTO STRICT fn FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='begin_voice_generation_atomic';
  src := pg_get_functiondef(fn);
  IF position('voice-meter-v2' IN src) = 0 THEN
    patched := replace(src,$old$OR v_request.charge_credits <> v_charge$old$,
      $new$OR v_request.charge_credits <> v_charge
       OR coalesce(v_request.price_snapshot->>'voiceWallet','credits') <> coalesce(p_price_snapshot->>'voiceWallet','credits')
       OR (v_request.price_snapshot->>'voiceWallet' = 'cash' AND v_request.price_snapshot->>'creditsPerYuan' IS DISTINCT FROM p_price_snapshot->>'creditsPerYuan')$new$);
    IF patched = src THEN RAISE EXCEPTION 'VOICE_BEGIN_GUARD_CHANGED'; END IF;
    src := patched;
    patched := replace(src, $old$'credit_charge',
      p_billing_idempotency_key,
      v_charge,$old$, $new$CASE WHEN p_price_snapshot->>'voiceWallet' = 'cash' THEN 'cash_charge' ELSE 'credit_charge' END,
      p_billing_idempotency_key,
      CASE WHEN p_price_snapshot->>'voiceWallet' = 'cash'
        THEN round(v_charge / nullif((p_price_snapshot->>'creditsPerYuan')::numeric, 0), 6)
        ELSE v_charge END,$new$);
    IF patched = src THEN RAISE EXCEPTION 'VOICE_BEGIN_CONTRACT_CHANGED'; END IF;
    patched := replace(patched,$old$'route', '/api/voice/tts',$old$,$new$'route', '/api/voice/tts', 'precision', 'voice-meter-v2',$new$);
    IF position('voice-meter-v2' IN patched) = 0 THEN RAISE EXCEPTION 'VOICE_BEGIN_ROUTE_CHANGED'; END IF;
    EXECUTE patched;
  END IF;

  SELECT oid::regprocedure INTO STRICT fn FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='refund_voice_generation_atomic';
  src := pg_get_functiondef(fn);
  IF position('voice-meter-v2' IN src) = 0 THEN
    patched := replace(src, $old$'credit_refund',
      v_refund_key,
      v_refund,$old$, $new$CASE WHEN v_request.price_snapshot->>'voiceWallet' = 'cash' THEN 'cash_refund' ELSE 'credit_refund' END,
      v_refund_key,
      CASE WHEN v_request.price_snapshot->>'voiceWallet' = 'cash'
        THEN round((v_request.charge_credits-v_request.refunded_credits)/nullif((v_request.price_snapshot->>'creditsPerYuan')::numeric,0),6)
           - round((v_request.charge_credits-v_new_refunded)/nullif((v_request.price_snapshot->>'creditsPerYuan')::numeric,0),6)
        ELSE v_refund END,$new$);
    IF patched = src THEN RAISE EXCEPTION 'VOICE_REFUND_CONTRACT_CHANGED'; END IF;
    patched := replace(patched,$old$'route', '/api/voice/tts',$old$,$new$'route', '/api/voice/tts', 'precision', 'voice-meter-v2',$new$);
    IF position('voice-meter-v2' IN patched) = 0 THEN RAISE EXCEPTION 'VOICE_REFUND_ROUTE_CHANGED'; END IF;
    EXECUTE patched;
  END IF;
END
$migration$;

CREATE OR REPLACE FUNCTION public.voice_metered_wallet_ready_v2()
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $check$
  SELECT count(*) = 3 AND bool_and(position('voice-meter-v2' in prosrc) > 0)
  FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname in ('apply_wallet_operation_atomic','begin_voice_generation_atomic','refund_voice_generation_atomic')
$check$;
REVOKE ALL ON FUNCTION public.voice_metered_wallet_ready_v2() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.voice_metered_wallet_ready_v2() TO service_role;
NOTIFY pgrst, 'reload schema';
