import 'server-only';
import { createHash } from 'node:crypto';
import { relayTier } from '../suanlicheng-jimeng';

// Coalesce only simultaneous balance lookups. Never cache a rejection after a top-up.
// The credential is resolved at submission, never while listing models or quoting.
const pending = new Map<string, Promise<number | null>>();
const numeric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

async function readAvailableYuan(apiKey: string): Promise<number | null> {
  try {
    const response = await fetch('https://pro.nat6.net/v1/h3/billing', {
      method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500),
      headers: { Authorization: 'Bearer ' + apiKey },
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.object !== 'h3_billing' || data.currency !== 'CNY' || !numeric(data.account_remaining_quota)) return null;
    return data.unlimited === false && numeric(data.remaining_quota)
      ? Math.min(data.account_remaining_quota, data.remaining_quota)
      : data.account_remaining_quota;
  } catch {
    // Missing evidence is not an exhausted account. Normal provider admission still applies.
    return null;
  }
}

export async function suanlichengBalanceInsufficient(
  model: { api_endpoint?: unknown; model_name?: unknown }, apiKey: string, costYuan: unknown,
): Promise<boolean> {
  if (!apiKey || !numeric(costYuan) || costYuan <= 0 || !relayTier(model.api_endpoint, model.model_name)) return false;
  const digest = createHash('sha256').update(apiKey).digest('hex');
  let check = pending.get(digest);
  if (!check) {
    check = readAvailableYuan(apiKey).finally(() => pending.delete(digest));
    pending.set(digest, check);
  }
  const available = await check;
  return available !== null && available + 1e-8 < costYuan;
}
