import 'server-only';
import { createHash } from 'node:crypto';
import { isToApisVideoEndpoint } from './toapis-video-contract';

type Channel = {
  protocol_type?: unknown;
  api_endpoint?: unknown;
  api_key?: unknown;
  api_protocol_config?: unknown;
};
const pending = new Map<string, Promise<[number | null,number | null]>>();

// An unlimited API key does not imply an unlimited user account.
// These two read-only endpoints both report remain_balance in USD.
async function readLimit(origin: string, key: string, path: 'user/balance' | 'balance'): Promise<number | null> {
  try {
    const response = await fetch(origin + '/v1/' + path, {
      method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500),
      headers: { Authorization: 'Bearer ' + key },
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (body?.success !== true) return null;
    if (body.unlimited_quota === true) return Infinity;
    if (body.unlimited_quota !== false) return null;
    const value = body.remain_balance;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  } catch {
    // A failed lookup is not evidence of insufficient funds.
    return null;
  }
}

export async function toApisVideoFundingStatus(config: Channel, costYuan: unknown): Promise<'sufficient'|'insufficient'|'unknown'> {
  if (config.protocol_type !== 'toapis_video' || !isToApisVideoEndpoint(config.api_endpoint)
      || typeof config.api_key !== 'string' || !config.api_key.trim()
      || typeof costYuan !== 'number' || !Number.isFinite(costYuan) || costYuan <= 0) return 'unknown';
  const rate = (config.api_protocol_config as { price_cny_per_usd?: unknown } | null)?.price_cny_per_usd;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return 'unknown';
  const key = config.api_key.trim();
  const origin = new URL(config.api_endpoint).origin;
  const digest = createHash('sha256').update(origin + '\0' + key).digest('hex');
  let check = pending.get(digest);
  if (!check) {
    check = Promise.all([readLimit(origin, key, 'user/balance'), readLimit(origin, key, 'balance')])
      .finally(() => pending.delete(digest));
    pending.set(digest, check);
  }
  const limits = await check;
  // A confirmed shortfall at either limit is conclusive. A failed lookup
  // cannot establish that BOTH limits can cover the order.
  if (limits.some(value => value !== null && value * rate + 1e-8 < costYuan)) return 'insufficient';
  return limits.includes(null) ? 'unknown' : 'sufficient';
}

export async function toApisVideoBalanceInsufficient(config: Channel, costYuan: unknown): Promise<boolean> {
  return await toApisVideoFundingStatus(config, costYuan) === 'insufficient';
}
