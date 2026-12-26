import { requireIdentity } from '../../../../commerce/server/auth';
import { authorizeCurrentCommerceIdentity } from '../../../../commerce/server/main-account-access';
import { errorResponse, json } from '../../../../commerce/server/http';
import { cashAvailabilityForCharge } from '@/lib/available-cash-for-charge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The authenticated Commerce session chooses the wallet. No client-supplied account ID is accepted. */
export async function GET(request: Request) {
  try {
    const identity = requireIdentity(request);
    const {mainUserId} = await authorizeCurrentCommerceIdentity(identity);
    try {
      const snapshot = await cashAvailabilityForCharge(mainUserId);
      return json({userId:mainUserId,...snapshot});
    } catch {
      return json({error:'暂时无法核实钱包余额及在途预留，请稍后重试。'},503);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
