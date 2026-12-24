import { getSupabaseAdminClient } from '@/storage/database/supabase-client';

// The same SQL calculation guards video submissions, storyboard holds,
// publishing and every atomic wallet charge. Never infer spendable cash
// from a wallet total or a client-side list of in-flight tasks.
export async function availableCashForCharge(userId: string): Promise<number> {
  return (await cashAvailabilityForCharge(userId)).availableCents;
}

export async function cashAvailabilityForCharge(userId: string) {
  const { data, error } = await getSupabaseAdminClient().rpc('read_generation_cash_v1', { p_actor: userId });
  const view = data as { cashCents?: number; heldCents?: number } | null;
  const cashCents = view?.cashCents;
  const heldCents = view?.heldCents;
  if (error || typeof cashCents !== 'number' || typeof heldCents !== 'number'
    || !Number.isSafeInteger(cashCents) || !Number.isSafeInteger(heldCents) || heldCents < 0) {
    throw Error('主站余额与在途预留暂时无法核对');
  }
  return { cashCents, heldCents, availableCents: Math.max(0, cashCents - heldCents) };
}
