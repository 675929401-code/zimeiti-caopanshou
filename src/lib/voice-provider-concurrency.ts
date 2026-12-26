import { AsyncLocalStorage } from 'node:async_hooks';
import { enterDispatchQueue, retrySeconds } from './provider-dispatch-queue';
import { createHash } from 'node:crypto';

type Waiter = { start: () => void; timer: ReturnType<typeof setTimeout> };
type SlotPool = { active: number; waiters: Waiter[] };
const shared = globalThis as typeof globalThis & { __voiceProviderSlots?: Map<string, SlotPool> };
const pools = shared.__voiceProviderSlots ??= new Map<string, SlotPool>();

// Propagate the authenticated member to parallel dialogue turns without
// attaching user details to the provider request or storing a raw credential.
const contexts = new AsyncLocalStorage<{ memberId: string; signal: AbortSignal }>();
export function withVoiceMember<T>(memberId: string, signal: AbortSignal, run: () => Promise<T>) {
  return contexts.run({ memberId, signal }, run);
}

export async function withVoiceProviderSlot<T>(credential: string, run: () => Promise<T>): Promise<T> {
  const actor = contexts.getStore();
  if (!actor) return withLocalSlot(credential, run);
  const lease = await enterDispatchQueue({
    ...actor, provider: 'voice', channel: 'voice', model: 'tts',
  }).catch(() => { throw new Error('VOICE_PROVIDER_QUEUE_BUSY'); });
  try {
    return await withLocalSlot(credential, async () => {
      actor.signal.throwIfAborted();
      const reply = await run();
      if (reply instanceof Response && reply.status === 429) {
        await lease.cooldown?.(retrySeconds(reply.headers.get('retry-after')));
      }
      return reply;
    });
  } catch (error) {
    if (error instanceof Error && /\b429\b|45000292|quota exceeded for types: concurrency|too many requests/i.test(error.message)) {
      await lease.cooldown?.();
    }
    throw error;
  } finally {
    await lease.release().catch(() => console.warn('[Voice] admission release not confirmed'));
  }
}

// Preserve the per-credential limit shared with preview and legacy jobs.
async function withLocalSlot<T>(credential: string, run: () => Promise<T>): Promise<T> {
  const key = createHash('sha256').update(credential).digest('hex');
  const pool = pools.get(key) ?? { active: 0, waiters: [] };
  pools.set(key, pool);
  const limit = 4;
  const grant = () => { pool.active++; };
  if (pool.active < limit && pool.waiters.length === 0) grant();
  else {
    if (pool.waiters.length >= 100) throw new Error('VOICE_PROVIDER_QUEUE_BUSY');
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        start: () => { clearTimeout(waiter.timer); grant(); resolve(); },
        timer: setTimeout(() => {
          const index = pool.waiters.indexOf(waiter);
          if (index >= 0) pool.waiters.splice(index, 1);
          reject(new Error('VOICE_PROVIDER_QUEUE_BUSY'));
        }, 90000),
      };
      pool.waiters.push(waiter);
    });
  }
  try { return await run(); }
  finally {
    pool.active--;
    while (pool.active < limit && pool.waiters.length) pool.waiters.shift()!.start();
    if (pool.active === 0 && pool.waiters.length === 0) pools.delete(key);
  }
}
