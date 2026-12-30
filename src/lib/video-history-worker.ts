import 'server-only';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { refreshOwnedVideoTaskStatus } from '@/lib/video-task-status';
import { DurableQueueLoop } from '@/lib/durable-queue-loop';
import { reconcileStaleVideoSubmissionBatch } from '@/lib/video-submission-reconciliation';

const VIDEO_HISTORY_POLL_BATCH_SIZE = 16;
const VIDEO_HISTORY_POLL_CONCURRENCY = 4;
const VIDEO_HISTORY_POLL_LEASE_SECONDS = 180;
const VIDEO_HISTORY_POLL_FAILURE_COOLDOWN_SECONDS = 30;

type AcceptedTask = {
  id: string;
  user_id: string;
  model_id: string;
  task_id_external: string;
};

type ClaimedTask = AcceptedTask & { leaseOwner?: string };

type WorkerStatusSnapshot = {
  status?: unknown;
  processingStage?: unknown;
  providerPollFailures?: unknown;
  errorCode?: unknown;
  elapsedSeconds?: unknown;
};

function fixedWorkerDiagnostic(value: unknown) {
  return String(value || 'VIDEO_HISTORY_REFRESH_FAILED')
    .replace(/https?:\/\/\S+/giu, '[url]')
    .replace(/Bearer\s+\S+/giu, 'Bearer [redacted]')
    .slice(0, 240);
}

function workerId() {
  const runtimeProcess = typeof process === 'undefined'
    ? { pid: 0, env: {} as Record<string, string | undefined> }
    : process;
  const instance = String(
    runtimeProcess.env.MEDIA_QUEUE_WORKER_INSTANCE
      || runtimeProcess.env.NODE_APP_INSTANCE
      || runtimeProcess.env.pm_id
      || '0',
  ).replace(/[^A-Za-z0-9_.:-]/gu, '_').slice(0, 80);
  return `video-history:${runtimeProcess.pid}:${instance}`;
}

function missingLeaseRpc(error: unknown) {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const code = String(value.code || '');
  const description = `${String(value.message || '')} ${String(value.details || '')} ${String(value.hint || '')}`;
  return code === 'PGRST202'
    || code === '42883'
    || (/claim_video_history_poll_batch/iu.test(description)
      && /(?:schema cache|not find|does not exist|undefined function)/iu.test(description));
}

// For pre-migration installations and failed lease writes, retain a bounded
// local cooldown as well. Never use this map to infer an order's outcome.
const fallbackCooldowns = new Map<string, number>();
let legacyOffset = 0;
async function legacyVideoHistoryTasks(db: ReturnType<typeof getSupabaseAdminClient>): Promise<AcceptedTask[]> {
  const tasks = new Map<string, AcceptedTask>();
  const page = VIDEO_HISTORY_POLL_BATCH_SIZE * 4;
  const now = Date.now();
  // Scan past local H3 jobs and cooling tasks, without a full table scan per tick.
  for (let scan = 0; scan < 4 && tasks.size < VIDEO_HISTORY_POLL_BATCH_SIZE; scan++) {
    const { data, error } = await db.from('video_tasks')
      .select('id,user_id,model_id,task_id_external,task_label,provider_last_polled_at,provider_poll_failures,provider_status_message')
      .in('status', ['pending', 'queued', 'processing', 'generating', 'finalizing', 'billing_pending'])
      .not('task_id_external', 'is', null).neq('task_id_external', '')
      .or('task_label.is.null,task_label.not.like.digital-human:%')
      .order('provider_last_polled_at', { ascending: true, nullsFirst: true })
      .order('created_at', { ascending: true }).order('id', { ascending: true })
      .range(legacyOffset, legacyOffset + page - 1);
    if (error) throw new Error('VIDEO_HISTORY_WORKER_READ_FAILED');
    for (const task of data || []) {
      if (!task.id || !task.user_id || !task.model_id || !task.task_id_external
        || String(task.task_id_external).startsWith('h3q_') || (fallbackCooldowns.get(task.id) || 0) > now) continue;
      const last = Date.parse(String(task.provider_last_polled_at || ''));
      const failures = Number(task.provider_poll_failures) || 0;
      if (failures > 0 && last <= now && last + 1000 * pollCooldownSeconds(false, {
        providerPollFailures: failures,
        errorCode: String(task.provider_status_message || '').includes('查询权限异常') ? 'CHANNEL_AUTH_INVALID' : undefined,
      }) > now) continue;
      tasks.set(task.id, task);
      if (tasks.size === VIDEO_HISTORY_POLL_BATCH_SIZE) break;
    }
    if ((data || []).length < page || tasks.size === VIDEO_HISTORY_POLL_BATCH_SIZE) {
      legacyOffset = 0;
      break;
    }
    legacyOffset += page;
  }
  return [...tasks.values()];
}

function missingLeaseColumns(error: unknown) {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const code = String(value.code || '');
  const description = `${String(value.message || '')} ${String(value.details || '')}`;
  return ['42703', 'PGRST204'].includes(code)
    || /provider_poll_lease_(?:owner|until)/iu.test(description) && /(?:column|schema cache|not find|does not exist)/iu.test(description);
}

async function claimBillingPendingTasks(
  db: ReturnType<typeof getSupabaseAdminClient>,
  leaseOwner: string,
  limit: number,
): Promise<ClaimedTask[]> {
  if (limit <= 0) return [];
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + VIDEO_HISTORY_POLL_LEASE_SECONDS * 1000).toISOString();
  const { data, error } = await db.from('video_tasks')
    .select('id,user_id,model_id,task_id_external,task_label,provider_poll_lease_owner,provider_poll_lease_until,created_at')
    .eq('status', 'billing_pending')
    .not('task_id_external', 'is', null).neq('task_id_external', '')
    .or('task_label.is.null,task_label.not.like.digital-human:%')
    .order('provider_poll_lease_until', { ascending: true, nullsFirst: true })
    .order('created_at', { ascending: true })
    .range(0, Math.max(limit * 4, limit) - 1);
  if (error) {
    if (missingLeaseColumns(error)) return [];
    throw new Error('VIDEO_HISTORY_WORKER_BILLING_CLAIM_READ_FAILED');
  }
  const candidates = ((data || []) as Array<Record<string, unknown>>).filter((row) => {
    const providerTaskId = String(row.task_id_external || '');
    const leaseUntilMs = Date.parse(String(row.provider_poll_lease_until || ''));
    return providerTaskId
      && !providerTaskId.startsWith('h3q_')
      && (!Number.isFinite(leaseUntilMs) || leaseUntilMs <= now.getTime());
  });
  const claimed: ClaimedTask[] = [];
  for (const row of candidates) {
    if (claimed.length >= limit) break;
    let update = db.from('video_tasks').update({
      provider_poll_lease_owner: leaseOwner,
      provider_poll_lease_until: leaseUntil,
    }).eq('id', String(row.id || '')).eq('status', 'billing_pending');
    update = row.provider_poll_lease_owner == null
      ? update.is('provider_poll_lease_owner', null)
      : update.eq('provider_poll_lease_owner', String(row.provider_poll_lease_owner));
    update = row.provider_poll_lease_until == null
      ? update.is('provider_poll_lease_until', null)
      : update.eq('provider_poll_lease_until', String(row.provider_poll_lease_until));
    const { data: claimedRow, error: claimError } = await update
      .select('id,user_id,model_id,task_id_external').maybeSingle();
    if (claimError) {
      if (missingLeaseColumns(claimError)) return claimed;
      throw new Error('VIDEO_HISTORY_WORKER_BILLING_CLAIM_FAILED');
    }
    if (!claimedRow) continue;
    claimed.push({
      id: String(claimedRow.id || ''),
      user_id: String(claimedRow.user_id || ''),
      model_id: String(claimedRow.model_id || ''),
      task_id_external: String(claimedRow.task_id_external || ''),
      leaseOwner,
    });
  }
  return claimed.filter(task => task.id && task.user_id && task.model_id && task.task_id_external);
}

async function claimVideoHistoryTasks(
  db: ReturnType<typeof getSupabaseAdminClient>,
  leaseOwner: string,
): Promise<ClaimedTask[]> {
  if (typeof db.rpc !== 'function') return legacyVideoHistoryTasks(db);
  const { data, error } = await db.rpc('claim_video_history_poll_batch', {
    p_worker_id: leaseOwner,
    p_limit: VIDEO_HISTORY_POLL_BATCH_SIZE,
    p_lease_seconds: VIDEO_HISTORY_POLL_LEASE_SECONDS,
  });
  if (!error) {
    const claimed = ((data || []) as Array<Record<string, unknown>>).map(row => ({
      id: String(row.task_id || ''),
      user_id: String(row.owner_user_id || ''),
      model_id: String(row.internal_model_id || ''),
      task_id_external: String(row.provider_task_id || ''),
      leaseOwner,
    })).filter(task => task.id && task.user_id && task.model_id && task.task_id_external);
    // A continuously full generation queue must not starve completed jobs awaiting billing.
    const billingPending = await claimBillingPendingTasks(db, leaseOwner,
      Math.max(1, VIDEO_HISTORY_POLL_BATCH_SIZE - claimed.length)).catch(() => []);
    return [...claimed, ...billingPending.filter(job => !claimed.some(task => task.id === job.id))];
  }
  if (!missingLeaseRpc(error)) throw new Error('VIDEO_HISTORY_WORKER_CLAIM_FAILED');
  if (!globalWorker.__videoHistoryLeaseFallbackWarned) {
    globalWorker.__videoHistoryLeaseFallbackWarned = true;
    console.warn('[VideoHistoryWorker] poll lease migration unavailable; using legacy selection');
  }
  return legacyVideoHistoryTasks(db);
}

function pollCooldownSeconds(responseOk: boolean, snapshot: WorkerStatusSnapshot) {
  const status = String(snapshot.status || '').toLowerCase();
  const stage = String(snapshot.processingStage || '').toLowerCase();
  if (['completed', 'failed', 'cancelled', 'expired'].includes(status)) return 0;
  if (!responseOk) {
    // An accepted task with invalid query credentials must retain its original
    // route and reservation. Keep checking, but avoid hammering it every 30s.
    if (snapshot.errorCode === 'CHANNEL_AUTH_INVALID' && Number(snapshot.providerPollFailures) >= 10) return 6 * 3600;
    if (snapshot.errorCode === 'VIDEO_ROUTING_SNAPSHOT_UNAVAILABLE') return 300;
    const cap = snapshot.errorCode === 'CHANNEL_AUTH_INVALID' ? 7 : 3;
    const failures = Math.max(0, Math.min(cap, Math.trunc(Number(snapshot.providerPollFailures) || 0)));
    return VIDEO_HISTORY_POLL_FAILURE_COOLDOWN_SECONDS * (2 ** failures);
  }
  if (stage === 'billing_review' || snapshot.errorCode === 'VIDEO_TOKEN_BILLING_REVIEW') return 3600;
  if (snapshot.errorCode === 'VIDEO_TOKEN_USAGE_PENDING') return 120;
  if (['pending', 'queued', 'processing', 'generating'].includes(status) && stage !== 'finalizing') {
    const age = Number(snapshot.elapsedSeconds);
    if (age >= 24 * 3600) return 900;
    if (age >= 3600) return 180;
    if (age >= 20 * 60) return 60;
  }
  if (status === 'queued') return 30;
  if (status === 'billing_pending' || stage === 'billing') return 15;
  if (status === 'processing' && stage === 'finalizing') return 10;
  if (['pending', 'processing', 'generating'].includes(status)) return 15;
  return 30;
}

async function deferVideoHistoryTask(
  db: ReturnType<typeof getSupabaseAdminClient>,
  task: ClaimedTask,
  seconds: number,
) {
  if (seconds <= 0) return;
  const until = Date.now() + seconds * 1000;
  if (task.leaseOwner) {
    try {
      const { data, error } = await db.from('video_tasks').update({
        provider_poll_lease_owner: null,
        provider_poll_lease_until: new Date(until).toISOString(),
      }).eq('id', task.id).eq('provider_poll_lease_owner', task.leaseOwner)
        .select('id').maybeSingle();
      if (!error && data?.id) {
        fallbackCooldowns.delete(task.id);
        return;
      }
    } catch { /* Keep the original lease until expiry. */ }
    console.warn('[VideoHistoryWorker] poll delay not persisted, retaining existing lease');
  }
  fallbackCooldowns.set(task.id, until);
}

async function releaseVideoHistoryTask(
  db: ReturnType<typeof getSupabaseAdminClient>,
  task: ClaimedTask,
) {
  if (!task.leaseOwner) return;
  const { error } = await db.rpc('release_video_history_poll_claim', {
    p_task_id: task.id,
    p_worker_id: task.leaseOwner,
  });
  if (error) console.warn('[VideoHistoryWorker] poll lease release deferred');
}

// This worker checks accepted provider jobs and safely closes stale unknown
// reservations. It has no submission API, never replays a provider POST, and
// does not depend on a browser being open.
export async function reconcileVideoHistoryBatch() {
  const db = getSupabaseAdminClient();
  const [, claimed] = await Promise.allSettled([
    reconcileStaleVideoSubmissionBatch({ supabase: db }),
    claimVideoHistoryTasks(db, workerId()),
  ]);
  if (claimed.status === 'rejected') throw claimed.reason;
  for (const [id, until] of fallbackCooldowns) if (until <= Date.now()) fallbackCooldowns.delete(id);
  const tasks = claimed.value;
  for (let i = 0; i < tasks.length; i += VIDEO_HISTORY_POLL_CONCURRENCY) {
    await Promise.allSettled(tasks.slice(i, i + VIDEO_HISTORY_POLL_CONCURRENCY).map(async task => {
      let cooldown = VIDEO_HISTORY_POLL_FAILURE_COOLDOWN_SECONDS;
      try {
        const remaining = (fallbackCooldowns.get(task.id) || 0) - Date.now();
        if (remaining > 0) {
          cooldown = Math.ceil(remaining / 1000);
          return;
        }
        const owner = await db.from('users').select('id,role').eq('id', task.user_id).maybeSingle();
        if (owner.error || !owner.data) {
          cooldown = 120;
          return;
        }
        const response = await refreshOwnedVideoTaskStatus({ userId: owner.data.id, role: owner.data.role === 'admin' ? 'admin' : 'student' },
          new URLSearchParams({ taskId: task.task_id_external, modelId: task.model_id }), task.id);
        // Consume the in-process response; no credentials or provider URLs enter logs.
        const snapshot = await response.json().catch(() => ({})) as WorkerStatusSnapshot;
        if (!response.ok) {
          console.warn('[VideoHistoryWorker] task refresh deferred', {
            taskId: task.id,
            modelId: task.model_id,
            httpStatus: response.status,
            errorCode: fixedWorkerDiagnostic(snapshot.errorCode),
          });
        }
        cooldown = pollCooldownSeconds(response.ok, snapshot);
      } catch (error) {
        console.warn('[VideoHistoryWorker] task refresh exception', {
          taskId: task.id,
          modelId: task.model_id,
          error: fixedWorkerDiagnostic(error instanceof Error ? error.message : error),
        });
      } finally {
        if (cooldown > 0) await deferVideoHistoryTask(db, task, cooldown);
        else await releaseVideoHistoryTask(db, task);
      }
    }));
  }
}
const globalWorker = globalThis as typeof globalThis & {
  __videoHistoryWorker?: DurableQueueLoop;
  __videoHistoryLeaseFallbackWarned?: boolean;
};
function loop() {
  return globalWorker.__videoHistoryWorker ??= new DurableQueueLoop({ name: 'video-history', intervalMs: 10000,
    runOnce: reconcileVideoHistoryBatch, onError: () => console.warn('[VideoHistoryWorker] status refresh deferred') });
}
export function startVideoHistoryWorker() { return loop().start(); }
export function stopVideoHistoryWorker(timeout: number) { return loop().stop(timeout); }
export function videoHistoryWorkerStatus() { return loop().snapshot(); }
