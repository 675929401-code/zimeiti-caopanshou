BEGIN;
SET LOCAL lock_timeout = '8s';

CREATE TABLE public.white_label_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  contact text NOT NULL DEFAULT '' CHECK (length(contact)<=80),
  phone text NOT NULL DEFAULT '' CHECK (length(phone)<=60),
  note text NOT NULL DEFAULT '' CHECK (length(note)<=500),
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE public.white_label_partner_sites (
  profile_id uuid PRIMARY KEY REFERENCES public.white_label_profiles(profile_id),
  partner_id uuid NOT NULL REFERENCES public.white_label_partners(id)
);
CREATE INDEX white_label_partner_sites_by_partner ON public.white_label_partner_sites(partner_id);
CREATE TABLE public.white_label_registrations (
  user_id varchar PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.white_label_profiles(profile_id),
  source_host text NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX white_label_signup_site_date ON public.white_label_registrations(profile_id,registered_at DESC);
ALTER TABLE public.white_label_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_partner_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.white_label_partners,public.white_label_partner_sites,public.white_label_registrations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.white_label_partners TO service_role;
GRANT SELECT,INSERT ON public.white_label_partner_sites TO service_role;
GRANT SELECT ON public.white_label_registrations TO service_role;

-- Accept the attributed signup only while the signed release still serves this domain.
-- Both the existing invitation transaction and the acquisition row commit together.
CREATE FUNCTION public.register_white_label_member(
  p_source_host text,p_release_id uuid,p_email text,p_phone text,p_username text,p_password_hash text,
  p_display_name text,p_invitation_code text,p_session_id text,p_registration_ip_hash text,p_registration_device_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE site uuid; result jsonb;
BEGIN
  SELECT profile_id INTO site FROM public.white_label_profiles WHERE published_release_id=p_release_id AND NOT site_paused FOR SHARE;
  IF site IS NULL OR (public.read_published_white_label_site(p_source_host)->>'revisionId') IS DISTINCT FROM p_release_id::text THEN
    RETURN jsonb_build_object('ok',false,'code','WHITE_LABEL_SOURCE_UNAVAILABLE');
  END IF;
  result := public.register_invited_user_secure_atomic(p_email,p_phone,p_username,p_password_hash,p_display_name,
    p_invitation_code,p_session_id,p_registration_ip_hash,p_registration_device_hash);
  IF (result->>'ok')::boolean THEN
    INSERT INTO public.white_label_registrations(user_id,profile_id,source_host) VALUES (result#>>'{user,id}',site,p_source_host);
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.white_label_member_roster(p_partner uuid,p_site uuid,p_search text DEFAULT '')
RETURNS TABLE (id text,username text,display_name text,email text,phone text,member_status text,created_at timestamptz,
               profile_id uuid,source_host text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT u.id::text,u.username::text,u.display_name::text,u.email::text,u.phone::text,
    CASE WHEN u.member_status IN ('active','trial') AND u.member_expires_at<=now() THEN 'expired' ELSE coalesce(u.member_status,'inactive') END,
    u.created_at,r.profile_id,r.source_host
 FROM public.white_label_registrations r JOIN public.users u ON u.id=r.user_id
 LEFT JOIN public.white_label_partner_sites l ON l.profile_id=r.profile_id
 WHERE (p_site IS NULL OR r.profile_id=p_site) AND (p_partner IS NULL OR l.partner_id=p_partner)
 AND u.role<>'admin' AND u.status IS DISTINCT FROM 'retired_fixture'
 AND (coalesce(p_search,'')='' OR strpos(lower(concat_ws(' ',u.display_name,u.username,u.phone)),lower(p_search))>0)
$$;
REVOKE ALL ON FUNCTION public.register_white_label_member(text,uuid,text,text,text,text,text,text,text,text,text),
  public.white_label_member_roster(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_white_label_member(text,uuid,text,text,text,text,text,text,text,text,text),
  public.white_label_member_roster(uuid,uuid,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
