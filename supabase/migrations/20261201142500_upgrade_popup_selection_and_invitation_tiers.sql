BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.member_upgrade_offer_settings
  ADD COLUMN popup_profile_key text NOT NULL DEFAULT 'super_vip',
  ADD COLUMN popup_price_cents integer NOT NULL DEFAULT 398000 CHECK (popup_price_cents BETWEEN 1 AND 100000000);

CREATE FUNCTION public.invitation_latest_member_packages(p_user_ids text[])
RETURNS TABLE(user_id text, profile_key text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
  SELECT requested.id, assignment.profile_key
  FROM unnest(p_user_ids) AS requested(id)
  JOIN LATERAL (
    SELECT package.profile_key
    FROM public.member_package_assignments AS package
    WHERE package.user_id = requested.id AND package.membership_status = 'active'
    ORDER BY package.created_at DESC, package.id DESC LIMIT 1
  ) AS assignment ON true
$$;
REVOKE ALL ON FUNCTION public.invitation_latest_member_packages(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invitation_latest_member_packages(text[]) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
