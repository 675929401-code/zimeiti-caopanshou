import 'server-only';
import path from 'node:path';
import { coverHistoryCutoff } from '@/lib/cover-history-retention';
import { DurableQueueLoop } from '@/lib/durable-queue-loop';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { checkImageProviderSourcesBatch } from '@/lib/image-provider-delivery';
import { resolveAppRuntimeDir } from '@/lib/runtime-paths';
import { removeVideoThumbnailCacheFiles } from '@/lib/video-thumbnail-cache';

const RETENTION_INTERVAL_MS = 15 * 60_000;
const RETENTION_BATCH_LIMIT = 500;
const RETENTION_MAX_BATCHES_PER_TICK = 10;

type RetentionResult = {
  conversation_settings_deleted?: number;
  conversation_attachments_deleted?: number;
  conversation_messages_deleted?: number;
  conversations_deleted?: number;
  extractions_purged?: number;
  has_more?: boolean;
};

function isMissingRetentionRpc(error: unknown) {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const code = String(value.code || '');
  const description = `${String(value.message || '')} ${String(value.details || '')}`;
  return code === 'PGRST202'
    || code === '42883'
    || (/purge_expired_user_content/iu.test(description)
      && /(?:schema cache|not find|does not exist|undefined function)/iu.test(description));
}

const retentionGlobal = globalThis as typeof globalThis & {
  __userContentRetentionWorker?: DurableQueueLoop;
  __userContentRetentionMigrationWarned?: boolean;
};

export async function purgeExpiredUserContentBatch() {
  const db = getSupabaseAdminClient();
  const totals = {
    conversationSettingsDeleted: 0,
    conversationAttachmentsDeleted: 0,
    conversationMessagesDeleted: 0,
    conversationsDeleted: 0,
    extractionsPurged: 0,
  };

  for (let batch = 0; batch < RETENTION_MAX_BATCHES_PER_TICK; batch += 1) {
    const { data, error } = await db.rpc('purge_expired_user_content', {
      p_conversation_days: 30,
      p_extraction_days: 10,
      p_limit: RETENTION_BATCH_LIMIT,
    });
    if (error) {
      if (isMissingRetentionRpc(error)) {
        if (!retentionGlobal.__userContentRetentionMigrationWarned) {
          retentionGlobal.__userContentRetentionMigrationWarned = true;
          console.warn('[UserContentRetention] migration unavailable; cleanup remains fail-closed');
        }
        return totals;
      }
      throw new Error('USER_CONTENT_RETENTION_RPC_FAILED');
    }

    const result = (data || {}) as RetentionResult;
    totals.conversationSettingsDeleted += Number(result.conversation_settings_deleted || 0);
    totals.conversationAttachmentsDeleted += Number(result.conversation_attachments_deleted || 0);
    totals.conversationMessagesDeleted += Number(result.conversation_messages_deleted || 0);
    totals.conversationsDeleted += Number(result.conversations_deleted || 0);
    totals.extractionsPurged += Number(result.extractions_purged || 0);
    if (!result.has_more) break;
  }

  if (Object.values(totals).some((count) => count > 0)) {
    console.info('[UserContentRetention] expired content removed', totals);
  }
  return totals;
}

export async function purgeExpiredFormatterSaveReceiptsBatch() {
  const db = getSupabaseAdminClient();
  let removed = 0;
  for (let batch = 0; batch < RETENTION_MAX_BATCHES_PER_TICK; batch += 1) {
    const { data, error } = await db.rpc('purge_formatter_save_receipts', { p_limit: RETENTION_BATCH_LIMIT });
    if (error?.code === 'PGRST202' && error.message.includes('purge_formatter_save_receipts')) return removed;
    if (error || typeof data !== 'number' || !Number.isInteger(data) || data < 0 || data > RETENTION_BATCH_LIMIT) {
      throw new Error('FORMATTER_SAVE_RECEIPT_PURGE_RPC_FAILED');
    }
    removed += data;
    if (data < RETENTION_BATCH_LIMIT) break;
  }
  if (removed > 0) console.info('[FormatterSaveReceiptPurge] expired receipts removed', { removed });
  return removed;
}

export async function purgeExpiredOperationFaultEventsBatch() {
  if (process.env.OPERATION_FAULT_RETENTION_ENABLED !== '1') return 0;
  const db = getSupabaseAdminClient();
  let removed = 0;
  for (let batch = 0; batch < RETENTION_MAX_BATCHES_PER_TICK; batch += 1) {
    const { data, error } = await db.rpc('purge_expired_operation_fault_events', { p_limit: RETENTION_BATCH_LIMIT });
    if (error?.code === 'PGRST202' || error?.code === '42883') return removed;
    if (error || typeof data !== 'number' || !Number.isInteger(data) || data < 0 || data > RETENTION_BATCH_LIMIT) {
      throw new Error('OPERATION_FAULT_RETENTION_RPC_FAILED');
    }
    removed += data;
    if (data < RETENTION_BATCH_LIMIT) break;
  }
  return removed;
}

/**
 * 过期视频历史真实删除（不是隐藏）：删除数据库行并同步清理派生封面文件。
 * 保护规则由数据库函数维持——进行中、未知计费、数字人任务不会被删。
 */
export async function purgeExpiredVideoHistoryBatch() {
  const totals = { deletedRows: 0, deletedThumbnails: 0, batches: 0 };
  // Destructive task-history cleanup is independent of the existing retention worker.
  // Enabling requires an explicit operator decision; absent/invalid values stay off.
  if (process.env.VIDEO_HISTORY_HARD_PURGE_ENABLED !== '1') return totals;
  const db = getSupabaseAdminClient();
  for (let batch = 0; batch < 5; batch += 1) {
    const { data, error } = await db.rpc('purge_expired_video_history', { p_retention_days: 5, p_limit: 500 });
    if (error) {
      const code = String(error.code || '');
      if (code === 'PGRST202' || code === '42883') return totals;
      throw new Error('VIDEO_HISTORY_PURGE_RPC_FAILED');
    }
    const result = (data || {}) as { deletedCount?: number; deletedIds?: unknown; hasMore?: boolean };
    const ids = Array.isArray(result.deletedIds) ? result.deletedIds.filter((id): id is string => typeof id === 'string') : [];
    totals.deletedRows += Number(result.deletedCount || 0);
    totals.batches += 1;
    if (ids.length) {
      totals.deletedThumbnails += await removeVideoThumbnailCacheFiles(
        path.join(/* turbopackIgnore: true */ resolveAppRuntimeDir(), 'video-thumbnails'),
        ids,
      ).catch(() => 0);
    }
    if (!result.hasMore) break;
  }
  if (totals.deletedRows > 0) console.info('[VideoHistoryPurge] expired history deleted', totals);
  return totals;
}

async function archiveExpiredCovers() {
  const db = getSupabaseAdminClient();
  const now = new Date();
  const cutoff = coverHistoryCutoff(now.getTime());
  for (let batch = 0; batch < RETENTION_MAX_BATCHES_PER_TICK; batch += 1) {
    const rows = await db.from('cover_generation_history').select('asset_id').is('hidden_at', null)
      .lte('created_at', cutoff).order('created_at').order('asset_id').limit(RETENTION_BATCH_LIMIT);
    if (rows.error) throw rows.error;
    const ids = (rows.data || []).map((row: { asset_id: string }) => row.asset_id);
    if (!ids.length) return;
    const archived = await db.from('cover_generation_history').update({ hidden_at: now.toISOString() })
      .in('asset_id', ids).is('hidden_at', null).lte('created_at', cutoff);
    if (archived.error) throw archived.error;
    if (ids.length < RETENTION_BATCH_LIMIT) return;
  }
}

function loop() {
  return retentionGlobal.__userContentRetentionWorker ??= new DurableQueueLoop({
    name: 'user-content-retention',
    intervalMs: RETENTION_INTERVAL_MS,
    runOnce: async () => {
      // Source checks have independent failure semantics from content cleanup.
      await checkImageProviderSourcesBatch().catch(() => console.warn('[UserContentRetention] image source check deferred'));
      await purgeExpiredFormatterSaveReceiptsBatch().catch(() => console.warn('[FormatterSaveReceiptPurge] cleanup deferred'));
      await purgeExpiredOperationFaultEventsBatch().catch(() => console.warn('[OperationFaultRetention] cleanup deferred'));
      await archiveExpiredCovers().catch(() => console.warn('[CoverHistoryRetention] archive deferred'));
      await purgeExpiredUserContentBatch();
      await purgeExpiredVideoHistoryBatch().catch(() => console.warn('[VideoHistoryPurge] cleanup deferred'));
    },
    onError: () => console.warn('[UserContentRetention] cleanup deferred'),
  });
}

export function startUserContentRetentionWorker() { return loop().start(); }
export function stopUserContentRetentionWorker(timeout: number) { return loop().stop(timeout); }
export function userContentRetentionWorkerStatus() { return loop().snapshot(); }
