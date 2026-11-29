import type { getSupabaseClient } from '@/storage/database/supabase-client';

type VoiceDatabase = ReturnType<typeof getSupabaseClient>;
type OwnedVoiceBinding = { id: string | number; speakerId: string };

/** Resolve the same owner, voice record and provider speaker for one or many voices. */
export async function readCompletedOwnedVoiceBindings(
  db: VoiceDatabase,
  userId: string,
  voices: ReadonlyArray<OwnedVoiceBinding>,
): Promise<Set<string> | null> {
  const expected = new Map(voices.map(voice => [String(voice.id), voice.speakerId]));
  if (!expected.size) return new Set();
  const jobs = await db
    .from('voice_training_authorization_jobs')
    .select('voice_id,provider_speaker_id', { count: 'exact' })
    .eq('user_id', userId)
    .eq('status', 'completed')
    .in('voice_id', [...expected.keys()])
    .in('provider_speaker_id', [...new Set(expected.values())]);
  if (jobs.error || !Array.isArray(jobs.data) || jobs.count !== jobs.data.length) return null;

  const completed = new Set<string>();
  for (const job of jobs.data) {
    const id = String(job.voice_id);
    if (expected.get(id) === job.provider_speaker_id) completed.add(id);
  }
  return completed;
}

export async function hasActiveOwnedVoice(
  db: VoiceDatabase,
  userId: string,
  speakerId: string,
): Promise<boolean> {
  const voice = await db
    .from('user_voices')
    .select('id,is_active')
    .eq('user_id', userId)
    .eq('speaker_id', speakerId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (voice.error || voice.data?.is_active !== true) return false;

  const completed = await readCompletedOwnedVoiceBindings(db, userId, [{ id: voice.data.id, speakerId }]);
  return completed?.has(String(voice.data.id)) === true;
}
