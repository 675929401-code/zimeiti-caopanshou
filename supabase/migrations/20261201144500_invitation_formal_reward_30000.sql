BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.invitation_milestone_settings ALTER COLUMN activation_points SET DEFAULT 30000;

-- Replace the initial preset. Keep any explicitly saved administrator configuration.
UPDATE public.invitation_milestone_settings
SET activation_points = 30000, revision = revision + 1, updated_at = clock_timestamp()
WHERE singleton AND revision = 1 AND registration_points = 2000 AND activation_points = 5000 AND updated_by IS NULL;

NOTIFY pgrst, 'reload schema';
COMMIT;
