import { getSupabaseAdminClient } from '@/storage/database/supabase-client';

export async function requireVoiceWalletReady() {
  const { data, error } = await getSupabaseAdminClient().rpc('voice_metered_wallet_ready_v2', {});
  if (error || data !== true) throw new Error('VOICE_WALLET_MIGRATION_NOT_READY');
}
