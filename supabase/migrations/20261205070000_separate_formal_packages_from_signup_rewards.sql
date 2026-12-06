BEGIN;
SET LOCAL lock_timeout = '10s';

-- Formal membership entitlements can reference an invitation for attribution.
-- Only a trial package may settle the invitation's registration welcome grant.
DROP TRIGGER member_package_assignments_sync_invitation_welcome
  ON public.member_package_assignments;

CREATE TRIGGER member_package_assignments_sync_invitation_welcome
AFTER INSERT ON public.member_package_assignments
FOR EACH ROW
WHEN (NEW.invitation_record_id IS NOT NULL AND NEW.membership_status = 'trial')
EXECUTE FUNCTION public.sync_invitation_welcome_reward_from_package_assignment();

COMMENT ON TRIGGER member_package_assignments_sync_invitation_welcome
  ON public.member_package_assignments
  IS 'Only trial package assignments can settle the invitee registration welcome grant';

COMMIT;
