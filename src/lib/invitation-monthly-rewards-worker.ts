import "server-only";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const settlementIntervalMs = 30 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | undefined;
let pending: Promise<void> | undefined;

function settle() {
  if (pending) return;
  pending = (async () => {
    const { data, error } = await getSupabaseAdminClient()
      .rpc("settle_invitation_monthly_rewards")
      .abortSignal(AbortSignal.timeout(60_000));
    // The worker may start before the corresponding database release.
    if (error?.code === "PGRST202" || error?.code === "42883") return;
    if (error) {
      console.warn("[InvitationMonthlyRewards] settlement unavailable", error.code);
      return;
    }
    if (data?.credited || data?.failed) {
      console.info("[InvitationMonthlyRewards] settlement", { credited: data.credited, failed: data.failed });
    }
  })().catch(() => {
    console.warn("[InvitationMonthlyRewards] settlement interrupted");
  }).finally(() => {
    pending = undefined;
  });
}

export function startInvitationMonthlyRewardsWorker() {
  if (timer) return;
  settle();
  timer = setInterval(settle, settlementIntervalMs);
  timer.unref();
}

export async function stopInvitationMonthlyRewardsWorker(timeoutMs: number): Promise<boolean> {
  if (timer) clearInterval(timer);
  timer = undefined;
  if (!pending) return true;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending.then(() => true),
      new Promise<false>(resolve => { timeout = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
