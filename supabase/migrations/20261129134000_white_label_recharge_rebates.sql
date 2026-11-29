BEGIN;
SET LOCAL lock_timeout = '8s';

-- Rates are versioned per merchant. Payment and refund entries retain the original rate.
CREATE TABLE public.white_label_rebate_rates (
  partner_id uuid NOT NULL REFERENCES public.white_label_partners(id),
  version integer NOT NULL CHECK (version > 0),
  rate_bps integer NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  starts_at timestamptz NOT NULL,
  changed_by text NOT NULL,
  PRIMARY KEY(partner_id,version)
);
CREATE TABLE public.white_label_rebate_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  partner_id uuid NOT NULL REFERENCES public.white_label_partners(id),
  profile_id uuid REFERENCES public.white_label_profiles(profile_id),
  kind text NOT NULL CHECK(kind IN ('earned','refund','settled')),
  reference text NOT NULL,
  occurred_at timestamptz NOT NULL,
  principal numeric(20,2) NOT NULL CHECK(principal>0),
  rate_bps integer,
  amount numeric(20,2) NOT NULL,
  recorded_by text,
  CHECK ((kind='settled' AND profile_id IS NULL AND rate_bps IS NULL AND amount=-principal AND recorded_by IS NOT NULL)
    OR (kind IN ('earned','refund') AND profile_id IS NOT NULL AND rate_bps BETWEEN 1 AND 10000 AND rate_bps IS NOT NULL AND recorded_by IS NULL
      AND amount=CASE kind WHEN 'earned' THEN round(principal*rate_bps/10000,2) ELSE -round(principal*rate_bps/10000,2) END)),
  UNIQUE(kind,reference)
);
CREATE INDEX white_label_rebate_statement ON public.white_label_rebate_entries(partner_id,occurred_at DESC,id DESC);
ALTER TABLE public.white_label_rebate_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_rebate_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.white_label_rebate_rates, public.white_label_rebate_entries FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.white_label_rebate_rate(p_partner uuid,p_version integer,p_bps integer,p_actor text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE current_version integer;
BEGIN
  IF p_bps IS NULL OR p_bps NOT BETWEEN 0 AND 10000 OR nullif(trim(p_actor),'') IS NULL THEN RAISE EXCEPTION 'INVALID_RATE'; END IF;
  PERFORM 1 FROM public.white_label_partners WHERE id=p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_MISSING'; END IF;
  SELECT coalesce(max(version),0) INTO current_version FROM public.white_label_rebate_rates WHERE partner_id=p_partner;
  IF current_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'RATE_CHANGED'; END IF;
  INSERT INTO public.white_label_rebate_rates VALUES (p_partner,current_version+1,p_bps,clock_timestamp(),p_actor);
  RETURN current_version+1;
END $$;

CREATE FUNCTION public.white_label_capture_rebate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE partner uuid; site uuid; rate integer; earned public.white_label_rebate_entries%ROWTYPE; refunded numeric; stamp timestamptz;
BEGIN
  IF NEW.type NOT IN ('cash','credits') THEN RETURN NEW; END IF;
  IF NEW.status='paid' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
    stamp := coalesce(NEW.provider_confirmed_at,NEW.paid_at);
    IF NEW.provider_paid_amount IS NULL OR NEW.provider_paid_amount<=0 OR stamp IS NULL THEN RETURN NEW; END IF;
    SELECT l.partner_id,r.profile_id INTO partner,site FROM public.white_label_registrations r
      JOIN public.white_label_partner_sites l USING(profile_id) JOIN public.users u ON u.id=r.user_id
      WHERE r.user_id=NEW.user_id::text AND u.role='student' AND u.status IS DISTINCT FROM 'retired_fixture';
    IF NOT FOUND THEN RETURN NEW; END IF;
    PERFORM 1 FROM public.white_label_partners WHERE id=partner FOR SHARE;
    SELECT rate_bps INTO rate FROM public.white_label_rebate_rates
      WHERE partner_id=partner AND starts_at<=stamp ORDER BY version DESC LIMIT 1;
    IF coalesce(rate,0)>0 THEN
      INSERT INTO public.white_label_rebate_entries(partner_id,profile_id,kind,reference,occurred_at,principal,rate_bps,amount)
      VALUES(partner,site,'earned',NEW.trade_order_id,stamp,NEW.provider_paid_amount,rate,round(NEW.provider_paid_amount*rate/10000,2))
      ON CONFLICT(kind,reference) DO NOTHING;
    END IF;
  ELSIF NEW.status='refunded' THEN
    SELECT * INTO earned FROM public.white_label_rebate_entries WHERE kind='earned' AND reference=NEW.trade_order_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    PERFORM 1 FROM public.white_label_partners WHERE id=earned.partner_id FOR SHARE;
    -- The payment engine records one terminal refund per order.
    refunded:=least(earned.principal,coalesce(NEW.provider_refund_amount,earned.principal));
    IF refunded>0 AND NEW.refunded_at IS NOT NULL THEN
      INSERT INTO public.white_label_rebate_entries(partner_id,profile_id,kind,reference,occurred_at,principal,rate_bps,amount)
      VALUES(earned.partner_id,earned.profile_id,'refund',earned.reference,NEW.refunded_at,refunded,earned.rate_bps,-round(refunded*earned.rate_bps/10000,2))
      ON CONFLICT(kind,reference) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER white_label_rebate_on_payment AFTER INSERT OR UPDATE OF status,refunded_at,provider_refund_amount ON public.payment_orders
  FOR EACH ROW WHEN (NEW.status IN ('paid','refunded')) EXECUTE FUNCTION public.white_label_capture_rebate();

-- One confirmed external payout reference can settle once. The balance can become negative after a later refund.
CREATE FUNCTION public.white_label_settle_rebate(p_partner uuid,p_amount numeric,p_receipt text,p_actor text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE prior public.white_label_rebate_entries%ROWTYPE; available numeric;
BEGIN
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2)
     OR p_receipt IS NULL OR length(btrim(p_receipt)) NOT BETWEEN 4 AND 100 OR nullif(trim(p_actor),'') IS NULL THEN RAISE EXCEPTION 'INVALID_SETTLEMENT'; END IF;
  PERFORM 1 FROM public.white_label_partners WHERE id=p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PARTNER_MISSING'; END IF;
  SELECT * INTO prior FROM public.white_label_rebate_entries WHERE kind='settled' AND reference=btrim(p_receipt);
  IF FOUND THEN
    IF prior.partner_id=p_partner AND prior.principal=p_amount THEN RETURN; END IF;
    RAISE EXCEPTION 'RECEIPT_TAKEN';
  END IF;
  SELECT coalesce(sum(amount),0) INTO available FROM public.white_label_rebate_entries WHERE partner_id=p_partner;
  IF available<p_amount THEN RAISE EXCEPTION 'INSUFFICIENT_REBATE'; END IF;
  INSERT INTO public.white_label_rebate_entries(partner_id,kind,reference,occurred_at,principal,amount,recorded_by)
    VALUES(p_partner,'settled',btrim(p_receipt),clock_timestamp(),p_amount,-p_amount,p_actor);
END $$;

CREATE FUNCTION public.white_label_rebate_statement(p_partner uuid,p_start date,p_end date,p_page integer,p_site uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH entries AS (SELECT * FROM public.white_label_rebate_entries WHERE partner_id=p_partner AND (p_site IS NULL OR profile_id=p_site)),
 period AS (SELECT * FROM entries WHERE occurred_at >= p_start::timestamp AT TIME ZONE 'Asia/Shanghai'
   AND occurred_at < (p_end+1)::timestamp AT TIME ZONE 'Asia/Shanghai'),
 page AS (SELECT id,kind,reference,occurred_at,principal,rate_bps,amount,profile_id FROM period
   ORDER BY occurred_at DESC,id DESC LIMIT 10 OFFSET (greatest(p_page,1)::bigint-1)*10),
 rate AS (SELECT version,rate_bps,starts_at FROM public.white_label_rebate_rates WHERE partner_id=p_partner ORDER BY version DESC LIMIT 1)
 SELECT jsonb_build_object('version',coalesce((SELECT version FROM rate),0),'rateBps',coalesce((SELECT rate_bps FROM rate),0),
 'startsAt',(SELECT starts_at FROM rate),'balance',CASE WHEN p_site IS NULL THEN (SELECT coalesce(sum(amount),0) FROM entries) END,
 'earned',coalesce(sum(amount) FILTER(WHERE kind='earned'),0),'refunded',-coalesce(sum(amount) FILTER(WHERE kind='refund'),0),
 'settled',-coalesce(sum(amount) FILTER(WHERE kind='settled'),0),'total',count(*),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY occurred_at DESC,id DESC) FROM page),'[]'::jsonb)) FROM period
$$;
REVOKE ALL ON FUNCTION public.white_label_capture_rebate(),public.white_label_rebate_rate(uuid,integer,integer,text),
 public.white_label_settle_rebate(uuid,numeric,text,text),public.white_label_rebate_statement(uuid,date,date,integer,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.white_label_rebate_rate(uuid,integer,integer,text),public.white_label_settle_rebate(uuid,numeric,text,text),
 public.white_label_rebate_statement(uuid,date,date,integer,uuid) TO service_role;

CREATE FUNCTION public.operating_dashboard_source_members(p_source text)
RETURNS TABLE(id text,username text,display_name text,email text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT u.id::text,u.username::text,u.display_name::text,u.email::text FROM public.users u
 LEFT JOIN public.white_label_registrations r ON r.user_id=u.id
 WHERE u.role <> 'admin' AND u.status IS DISTINCT FROM 'retired_fixture'
 AND ((p_source='main' AND r.user_id IS NULL) OR (p_source='partner' AND r.user_id IS NOT NULL))
$$;
REVOKE ALL ON FUNCTION public.operating_dashboard_source_members(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operating_dashboard_source_members(text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
