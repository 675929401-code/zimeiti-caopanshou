BEGIN;
SET LOCAL lock_timeout='10s';

-- The platform issues registration benefits. Partner operators manage admission and appearance only.
ALTER FUNCTION public.white_label_operator_directory(text) SECURITY DEFINER;
ALTER FUNCTION public.white_label_invite_origin(text) SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION public.white_label_gift_batches(),public.white_label_deliver_gift(uuid),
 public.white_label_program_save(uuid,integer,text,boolean,boolean,text,boolean,text,text,boolean),
 public.register_white_label_member(text,uuid,text,text,text,text,text,text,text,text,text) FROM service_role;
UPDATE public.white_label_site_programs SET campaign=false,revision=revision+1 WHERE campaign;
CREATE FUNCTION public.save_white_label_registration_settings(p_site uuid,p_revision integer,p_actor text,p_platform boolean,p_required boolean,p_theme text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 RETURN public.white_label_program_save(p_site,p_revision,p_actor,p_platform,p_required,p_theme,false,NULL,NULL,false);
END $$;

-- Keep a stable keyed network fingerprint even if login keys rotate or a member deletes their account.
CREATE TABLE public.registration_reward_secret (singleton boolean PRIMARY KEY CHECK(singleton), salt uuid NOT NULL DEFAULT gen_random_uuid());
INSERT INTO public.registration_reward_secret(singleton) VALUES(true);
CREATE TABLE public.registration_reward_claims (
 ip_key text PRIMARY KEY, user_id text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.registration_reward_outcomes (
 user_id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('direct','invited')),
 state text NOT NULL CHECK(state IN ('reserved','sent','same_ip','unverified_ip')),
 amount numeric NOT NULL DEFAULT 0, receipt text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.registration_reward_secret ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_reward_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_reward_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.registration_reward_secret,public.registration_reward_claims,public.registration_reward_outcomes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.registration_reward_outcomes TO service_role;
CREATE FUNCTION public.reserve_registration_reward(p_user text,p_kind text,p_ip inet,p_legacy_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE disposition text:='unverified_ip'; fingerprint text;
BEGIN
 IF p_ip IS NOT NULL THEN
   SELECT encode(sha256(convert_to(salt::text||':'||host(p_ip),'UTF8')),'hex') INTO STRICT fingerprint FROM public.registration_reward_secret;
   INSERT INTO public.registration_reward_claims(ip_key,user_id) VALUES(fingerprint,p_user) ON CONFLICT(ip_key) DO NOTHING;
   IF NOT FOUND THEN disposition:='same_ip';
   ELSIF p_legacy_hash IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.invitation_records i JOIN public.invitation_reward_grants g ON g.invitation_record_id=i.id
    WHERE i.registration_ip_hash=p_legacy_hash AND g.reward_stage='invitee_welcome' AND g.status='sent'
   ) THEN disposition:='same_ip';
   ELSE disposition:='reserved'; END IF;
 END IF;
 INSERT INTO public.registration_reward_outcomes(user_id,kind,state) VALUES(p_user,p_kind,disposition);
 RETURN disposition;
END $$;
CREATE FUNCTION public.reserve_invitee_network() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF public.reserve_registration_reward(NEW.invitee_id::text,'invited',nullif(current_setting('app.registration_reward_network',true),'')::inet,NEW.registration_ip_hash)<>'reserved'
 THEN NEW.automatic_trial_eligible:=false; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reserve_platform_invitee_network BEFORE INSERT ON public.invitation_records FOR EACH ROW EXECUTE FUNCTION public.reserve_invitee_network();
DROP TRIGGER zz_invitation_records_auto_welcome_package ON public.invitation_records;
CREATE TRIGGER zz_invitation_records_auto_welcome_package AFTER INSERT ON public.invitation_records FOR EACH ROW EXECUTE FUNCTION public.maybe_assign_invited_registration_welcome_package();

CREATE FUNCTION public.record_invitee_reward_delivery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE prior text;
BEGIN
 IF NEW.reward_stage<>'invitee_welcome' OR NEW.status<>'sent' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.status='sent' THEN RETURN NEW; END IF;
 SELECT state INTO prior FROM public.registration_reward_outcomes WHERE user_id=NEW.recipient_user_id::text FOR UPDATE;
 IF prior='same_ip' THEN RAISE EXCEPTION 'REGISTRATION_REWARD_SAME_IP'; END IF;
 IF prior IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'REGISTRATION_REWARD_NO_VERIFIED_CLAIM'; END IF;
 UPDATE public.registration_reward_outcomes SET state='sent',amount=NEW.credits,receipt=coalesce(NEW.package_assignment_id::text,NEW.credit_operation_id::text,NEW.id::text)
 WHERE user_id=NEW.recipient_user_id::text;
 RETURN NEW;
END $$;
CREATE TRIGGER registration_reward_delivery BEFORE INSERT OR UPDATE OF status ON public.invitation_reward_grants FOR EACH ROW EXECUTE FUNCTION public.record_invitee_reward_delivery();

CREATE FUNCTION public.register_site_member_atomic(
 p_source_host text,p_release_id uuid,p_observed_ip inet,p_email text,p_phone text,p_username text,p_password_hash text,p_display_name text,
 p_invitation_code text,p_session_id text,p_registration_ip_hash text,p_registration_device_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE site uuid; required boolean; uid text; result jsonb; payment jsonb; eligibility text; previous_ip text;
BEGIN
 IF p_source_host IS NOT NULL OR p_release_id IS NOT NULL THEN
  SELECT profile_id INTO site FROM public.white_label_profiles WHERE published_release_id=p_release_id AND NOT site_paused FOR SHARE;
  IF site IS NULL OR p_source_host IS NULL OR (public.read_published_white_label_site(p_source_host)->>'revisionId') IS DISTINCT FROM p_release_id::text
  THEN RETURN jsonb_build_object('ok',false,'code','WHITE_LABEL_SOURCE_UNAVAILABLE'); END IF;
  SELECT invite_required INTO required FROM public.white_label_site_programs WHERE profile_id=site;
  required:=coalesce(required,true);
 END IF;
 IF nullif(trim(p_invitation_code),'') IS NOT NULL THEN
  previous_ip:=current_setting('app.registration_reward_network',true);
  PERFORM set_config('app.registration_reward_network',coalesce(host(p_observed_ip),''),true);
  result:=public.register_invited_user_secure_atomic(p_email,p_phone,p_username,p_password_hash,p_display_name,p_invitation_code,p_session_id,p_registration_ip_hash,p_registration_device_hash);
  PERFORM set_config('app.registration_reward_network',coalesce(previous_ip,''),true);
  IF NOT coalesce((result->>'ok')::boolean,false) THEN RETURN result; END IF;
  uid:=result#>>'{user,id}';
  SELECT state INTO STRICT eligibility FROM public.registration_reward_outcomes WHERE user_id=uid;
  IF eligibility IN ('same_ip','unverified_ip') THEN result:=result||jsonb_build_object('automatic_trial_eligible',false); END IF;
 ELSE
  IF required THEN RETURN jsonb_build_object('ok',false,'code','INVITATION_REQUIRED'); END IF;
  IF nullif(trim(p_session_id),'') IS NULL OR length(p_session_id)>64 THEN RAISE EXCEPTION 'INVALID_SESSION_INPUT'; END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE email=p_email) THEN RETURN jsonb_build_object('ok',false,'code','EMAIL_EXISTS'); END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE phone=p_phone) THEN RETURN jsonb_build_object('ok',false,'code','PHONE_EXISTS'); END IF;
  INSERT INTO public.users(username,phone,email,password_hash,display_name,role,credits,is_active,status,member_status,allowed_categories,session_id,last_sign_in_at)
   VALUES(p_username,p_phone,p_email,p_password_hash,p_display_name,'student',0,true,'active','inactive','[]',p_session_id,now()) RETURNING id INTO uid;
  INSERT INTO public.user_auth_sessions(user_id,session_id,ip_hash,created_at,expires_at) VALUES(uid,p_session_id,p_registration_ip_hash,now(),now()+interval '3 days')
   ON CONFLICT(session_id) DO UPDATE SET ip_hash=coalesce(excluded.ip_hash,user_auth_sessions.ip_hash) WHERE user_auth_sessions.user_id=excluded.user_id;
  eligibility:=public.reserve_registration_reward(uid,'direct',p_observed_ip,p_registration_ip_hash);
  IF eligibility='reserved' THEN
   payment:=public.apply_wallet_operation_atomic(uid,'credit_topup','signup-direct:'||uid,200,'自主注册体验积分',jsonb_build_object('source','registration_welcome'));
   IF NOT coalesce((payment->>'success')::boolean,false) THEN RAISE EXCEPTION 'REGISTRATION_CREDIT_FAILED'; END IF;
   UPDATE public.registration_reward_outcomes SET state='sent',amount=200,receipt=payment->>'operation_id' WHERE user_id=uid;
  END IF;
  result:=jsonb_build_object('ok',true,'session_active',true,'user',jsonb_build_object('id',uid,'username',p_username,'phone',p_phone,'email',p_email,'display_name',p_display_name,'role','student'));
 END IF;
 IF site IS NOT NULL THEN INSERT INTO public.white_label_registrations(user_id,profile_id,source_host) VALUES(uid,site,p_source_host); END IF;
 RETURN result;
EXCEPTION WHEN unique_violation THEN
 IF EXISTS(SELECT 1 FROM public.users WHERE email=p_email) THEN RETURN jsonb_build_object('ok',false,'code','EMAIL_EXISTS'); END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE phone=p_phone) THEN RETURN jsonb_build_object('ok',false,'code','PHONE_EXISTS'); END IF;
 RAISE;
END $$;
REVOKE ALL ON FUNCTION public.save_white_label_registration_settings(uuid,integer,text,boolean,boolean,text),
 public.register_site_member_atomic(text,uuid,inet,text,text,text,text,text,text,text,text,text), public.reserve_registration_reward(text,text,inet,text),
 public.reserve_invitee_network(),public.record_invitee_reward_delivery() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_white_label_registration_settings(uuid,integer,text,boolean,boolean,text),
 public.register_site_member_atomic(text,uuid,inet,text,text,text,text,text,text,text,text,text) TO service_role;
DO $$
DECLARE definition text; revised text;
BEGIN
 SELECT pg_get_functiondef('public.admin_operating_dashboard(text[],date,date,boolean)'::regprocedure) INTO definition;
 revised:=replace(definition,'''cami_redeem'',''member_package'',''invitation_reward''','''cami_redeem'',''member_package'',''invitation_reward'',''registration_welcome''');
 IF revised=definition THEN RAISE EXCEPTION 'Gift total definition changed'; END IF;
 EXECUTE revised;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;

