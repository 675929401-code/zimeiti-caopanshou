BEGIN;
-- Registration policy and operator directory lookups use only this profile projection.
GRANT SELECT(profile_id,published_release_id,site_paused,brand_name,site_key) ON public.white_label_profiles TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
