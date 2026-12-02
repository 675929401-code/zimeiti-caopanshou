BEGIN;
DROP FUNCTION public.settle_invitation_monthly_rewards();
DROP FUNCTION public.read_invitation_monthly_reward(text);
DROP FUNCTION public.invitation_monthly_qualifications(text);
DROP FUNCTION public.invitation_monthly_terms();
-- Preserve the settlement receipts and wallet history for reconciliation.
NOTIFY pgrst, 'reload schema';
COMMIT;
