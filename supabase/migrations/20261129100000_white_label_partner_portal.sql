BEGIN;
SET LOCAL lock_timeout='8s';
CREATE TABLE public.white_label_partner_operators(
  partner_id uuid REFERENCES public.white_label_partners(id),user_id varchar REFERENCES public.users(id) ON DELETE CASCADE,
  PRIMARY KEY(partner_id,user_id)
);
CREATE INDEX white_label_operator_login ON public.white_label_partner_operators(user_id);
CREATE TABLE public.white_label_site_programs(
  profile_id uuid PRIMARY KEY REFERENCES public.white_label_profiles(profile_id),revision integer NOT NULL DEFAULT 1,
  invite_required boolean NOT NULL DEFAULT true, theme text CHECK(theme IN ('soft-white','lattice','crystal-aurora')),
  campaign boolean NOT NULL DEFAULT false, inviter_batch text, newcomer_batch text, approved_by text,
  CHECK(NOT campaign OR (approved_by IS NOT NULL AND (inviter_batch IS NOT NULL OR newcomer_batch IS NOT NULL)))
);
CREATE TABLE public.white_label_invitation_gifts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid NOT NULL REFERENCES public.white_label_profiles(profile_id),
  invitation_id varchar NOT NULL REFERENCES public.invitation_records(id), recipient varchar NOT NULL REFERENCES public.users(id),
  kind text NOT NULL CHECK(kind IN ('inviter','newcomer')), batch text NOT NULL, approved_by text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','delivered')),reason text NOT NULL DEFAULT '',
  card_id uuid REFERENCES public.cami_codes(id),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(invitation_id,kind)
);
CREATE INDEX white_label_gift_pending ON public.white_label_invitation_gifts(profile_id,state,created_at);
ALTER TABLE public.white_label_partner_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_site_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_invitation_gifts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.white_label_partner_operators,public.white_label_site_programs,public.white_label_invitation_gifts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,DELETE ON public.white_label_partner_operators TO service_role;
GRANT SELECT ON public.white_label_site_programs,public.white_label_invitation_gifts TO service_role;

CREATE FUNCTION public.white_label_program_save(p_site uuid,p_revision integer,p_actor text,p_platform boolean,p_required boolean,p_theme text,p_campaign boolean,p_inviter text,p_newcomer text,p_allocate boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE prev public.white_label_site_programs%ROWTYPE; sponsor text;
BEGIN
  IF p_platform THEN
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND is_active AND status IS DISTINCT FROM 'blocked') THEN RAISE EXCEPTION 'SCOPE_DENIED'; END IF;
  ELSE
    PERFORM 1 FROM public.white_label_partner_operators o JOIN public.white_label_partner_sites s USING(partner_id) WHERE o.user_id=p_actor AND s.profile_id=p_site FOR SHARE OF o,s;
    IF NOT FOUND OR p_allocate THEN RAISE EXCEPTION 'SCOPE_DENIED'; END IF;
  END IF;
  PERFORM 1 FROM public.white_label_profiles WHERE profile_id=p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SITE_NOT_FOUND'; END IF;
  SELECT * INTO prev FROM public.white_label_site_programs WHERE profile_id=p_site;
  IF coalesce(prev.revision,0)<>p_revision THEN RAISE EXCEPTION 'REVISION_CONFLICT'; END IF;
  IF NOT p_allocate THEN p_inviter:=prev.inviter_batch;p_newcomer:=prev.newcomer_batch; END IF;
  sponsor:=CASE WHEN p_allocate THEN p_actor ELSE prev.approved_by END;
  IF p_allocate AND EXISTS (SELECT 1 FROM unnest(ARRAY[p_inviter,p_newcomer]) b WHERE b IS NOT NULL AND NOT EXISTS
    (SELECT 1 FROM public.cami_codes c WHERE c.batch_id=b AND c.profile_key IS NOT NULL)) THEN RAISE EXCEPTION 'BATCH_INVALID'; END IF;
  IF p_campaign AND (sponsor IS NULL OR (p_inviter IS NULL AND p_newcomer IS NULL)) THEN RAISE EXCEPTION 'CAMPAIGN_UNFUNDED'; END IF;
  INSERT INTO public.white_label_site_programs(profile_id,revision,invite_required,theme,campaign,inviter_batch,newcomer_batch,approved_by)
  VALUES(p_site,p_revision+1,p_required,p_theme,p_campaign,p_inviter,p_newcomer,sponsor)
  ON CONFLICT(profile_id) DO UPDATE SET revision=excluded.revision,invite_required=excluded.invite_required,theme=excluded.theme,
  campaign=excluded.campaign,inviter_batch=excluded.inviter_batch,newcomer_batch=excluded.newcomer_batch,approved_by=excluded.approved_by;
  RETURN p_revision+1;
END $$;

CREATE FUNCTION public.white_label_deliver_gift(p_gift uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE g public.white_label_invitation_gifts%ROWTYPE; card uuid; result jsonb; why text;
BEGIN
  SELECT * INTO g FROM public.white_label_invitation_gifts WHERE id=p_gift FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF g.state='delivered' THEN RETURN 'delivered'; END IF;
  IF EXISTS(SELECT 1 FROM public.invitation_records WHERE id=g.invitation_id AND risk_status IN ('review','blocked')) THEN why:='RISK_REVIEW';
  ELSE
    SELECT id INTO card FROM public.cami_codes WHERE batch_id=g.batch AND profile_key IS NOT NULL AND NOT is_used AND assigned_to IS NULL
      AND (expires_at IS NULL OR expires_at>now()) ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF card IS NULL THEN why:='NO_STOCK';
    ELSE
      result:=public.assign_cami_to_user_atomic(g.approved_by,card::text,g.recipient,'wl-gift-'||g.id::text);
      IF (result->>'success')::boolean THEN
        UPDATE public.white_label_invitation_gifts SET state='delivered',card_id=card,reason='' WHERE id=g.id; RETURN 'delivered';
      END IF;
      why:=coalesce(result->>'code','DELIVERY_PENDING');
    END IF;
  END IF;
  UPDATE public.white_label_invitation_gifts SET reason=why WHERE id=g.id; RETURN why;
END $$;

-- The site campaign supplies its own newcomer entitlement only when explicitly enabled.
DROP TRIGGER zz_invitation_records_auto_welcome_package ON public.invitation_records;
CREATE TRIGGER zz_invitation_records_auto_welcome_package AFTER INSERT ON public.invitation_records FOR EACH ROW
WHEN (coalesce(current_setting('app.white_label_newcomer_gift',true),'') <> 'on')
EXECUTE FUNCTION public.maybe_assign_invited_registration_welcome_package();

CREATE OR REPLACE FUNCTION public.register_white_label_member(
 p_source_host text,p_release_id uuid,p_email text,p_phone text,p_username text,p_password_hash text,p_display_name text,
 p_invitation_code text,p_session_id text,p_registration_ip_hash text,p_registration_device_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE site uuid; cfg public.white_label_site_programs%ROWTYPE; result jsonb; uid text; rec public.invitation_records%ROWTYPE;
  gift record; previous_setting text; eligible boolean; gid uuid;
BEGIN
 SELECT profile_id INTO site FROM public.white_label_profiles WHERE published_release_id=p_release_id AND NOT site_paused FOR SHARE;
 IF site IS NULL OR (public.read_published_white_label_site(p_source_host)->>'revisionId') IS DISTINCT FROM p_release_id::text THEN
   RETURN jsonb_build_object('ok',false,'code','WHITE_LABEL_SOURCE_UNAVAILABLE'); END IF;
 SELECT * INTO cfg FROM public.white_label_site_programs WHERE profile_id=site;
 IF nullif(trim(p_invitation_code),'') IS NULL THEN
   IF coalesce(cfg.invite_required,true) THEN RETURN jsonb_build_object('ok',false,'code','INVITATION_REQUIRED'); END IF;
   IF nullif(trim(p_session_id),'') IS NULL OR length(p_session_id)>64 THEN RAISE EXCEPTION 'INVALID_SESSION_INPUT'; END IF;
   IF EXISTS(SELECT 1 FROM public.users WHERE email=p_email) THEN RETURN jsonb_build_object('ok',false,'code','EMAIL_EXISTS'); END IF;
   IF EXISTS(SELECT 1 FROM public.users WHERE phone=p_phone) THEN RETURN jsonb_build_object('ok',false,'code','PHONE_EXISTS'); END IF;
   INSERT INTO public.users(username,phone,email,password_hash,display_name,role,credits,is_active,status,member_status,allowed_categories,session_id,last_sign_in_at)
     VALUES(p_username,p_phone,p_email,p_password_hash,p_display_name,'student',0,true,'active','inactive','[]',p_session_id,now()) RETURNING id INTO uid;
   INSERT INTO public.user_auth_sessions(user_id,session_id,ip_hash,created_at,expires_at) VALUES(uid,p_session_id,p_registration_ip_hash,now(),now()+interval '3 days')
   ON CONFLICT(session_id) DO UPDATE SET ip_hash=coalesce(excluded.ip_hash,user_auth_sessions.ip_hash) WHERE user_auth_sessions.user_id=excluded.user_id;
   result:=jsonb_build_object('ok',true,'session_active',true,'user',jsonb_build_object('id',uid,'username',p_username,'phone',p_phone,'email',p_email,'display_name',p_display_name,'role','student'));
 ELSE
   SELECT EXISTS(SELECT 1 FROM public.invitation_codes c WHERE upper(c.code)=upper(trim(p_invitation_code)) AND
     (EXISTS(SELECT 1 FROM public.white_label_registrations r WHERE r.user_id=c.user_id::text AND r.profile_id=site)
      OR EXISTS(SELECT 1 FROM public.white_label_partner_operators o JOIN public.white_label_partner_sites s USING(partner_id) WHERE o.user_id=c.user_id::text AND s.profile_id=site))) INTO eligible;
   previous_setting:=current_setting('app.white_label_newcomer_gift',true);
   IF cfg.campaign AND cfg.newcomer_batch IS NOT NULL AND eligible THEN PERFORM set_config('app.white_label_newcomer_gift','on',true); END IF;
   result:=public.register_invited_user_secure_atomic(p_email,p_phone,p_username,p_password_hash,p_display_name,p_invitation_code,p_session_id,p_registration_ip_hash,p_registration_device_hash);
   PERFORM set_config('app.white_label_newcomer_gift',coalesce(previous_setting,''),true);
   IF NOT coalesce((result->>'ok')::boolean,false) THEN RETURN result; END IF;
   uid:=result#>>'{user,id}';
 END IF;
 INSERT INTO public.white_label_registrations(user_id,profile_id,source_host) VALUES(uid,site,p_source_host);
 IF eligible AND cfg.campaign THEN
   SELECT * INTO STRICT rec FROM public.invitation_records WHERE invitee_id::text=uid;
   FOR gift IN SELECT * FROM (VALUES ('inviter',rec.inviter_id::text,cfg.inviter_batch),('newcomer',uid,cfg.newcomer_batch)) AS g(kind,recipient,batch) WHERE batch IS NOT NULL LOOP
     INSERT INTO public.white_label_invitation_gifts(profile_id,invitation_id,recipient,kind,batch,approved_by)
       VALUES(site,rec.id,gift.recipient,gift.kind,gift.batch,cfg.approved_by) RETURNING id INTO gid;
     BEGIN PERFORM public.white_label_deliver_gift(gid);
     EXCEPTION WHEN OTHERS THEN UPDATE public.white_label_invitation_gifts SET reason='DELIVERY_PENDING' WHERE id=gid; END;
   END LOOP;
 END IF;
 RETURN result;
EXCEPTION WHEN unique_violation THEN
 IF EXISTS(SELECT 1 FROM public.users WHERE email=p_email) THEN RETURN jsonb_build_object('ok',false,'code','EMAIL_EXISTS'); END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE phone=p_phone) THEN RETURN jsonb_build_object('ok',false,'code','PHONE_EXISTS'); END IF;
 RAISE;
END $$;
REVOKE ALL ON FUNCTION public.white_label_deliver_gift(uuid),public.white_label_program_save(uuid,integer,text,boolean,boolean,text,boolean,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.white_label_deliver_gift(uuid),public.white_label_program_save(uuid,integer,text,boolean,boolean,text,boolean,text,text,boolean) TO service_role;
CREATE FUNCTION public.white_label_operator_directory(p_user text) RETURNS TABLE(partner_id uuid,partner_name text,profile_id uuid,brand_name text,hostname text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT o.partner_id,b.name,s.profile_id,p.brand_name,h.hostname::text FROM public.white_label_partner_operators o
 JOIN public.white_label_partners b ON b.id=o.partner_id LEFT JOIN public.white_label_partner_sites s ON s.partner_id=o.partner_id
 LEFT JOIN public.white_label_profiles p ON p.profile_id=s.profile_id
 LEFT JOIN public.site_hostnames h ON h.site_key=p.site_key AND h.tenant_key=p.tenant_key WHERE o.user_id=p_user
 ORDER BY b.name,p.brand_name,s.profile_id
$$;
CREATE FUNCTION public.white_label_gift_batches() RETURNS TABLE(batch text,label text,available bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT batch_id::text,min(plan_name)::text,count(*) FILTER(WHERE NOT is_used AND assigned_to IS NULL AND (expires_at IS NULL OR expires_at>now()))
 FROM public.cami_codes WHERE batch_id IS NOT NULL AND profile_key IS NOT NULL GROUP BY batch_id ORDER BY max(created_at) DESC,batch_id
$$;
CREATE FUNCTION public.white_label_invite_origin(p_code text) RETURNS TABLE(hostname text,release uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT r.source_host,p.published_release_id FROM public.invitation_codes c JOIN public.white_label_registrations r ON r.user_id=c.user_id::text
 JOIN public.white_label_profiles p ON p.profile_id=r.profile_id WHERE c.code=upper(p_code) AND NOT c.is_used AND NOT p.site_paused
 AND (public.read_published_white_label_site(r.source_host)->>'revisionId')=p.published_release_id::text LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.white_label_operator_directory(text),public.white_label_gift_batches(),public.white_label_invite_origin(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.white_label_operator_directory(text),public.white_label_gift_batches(),public.white_label_invite_origin(text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
