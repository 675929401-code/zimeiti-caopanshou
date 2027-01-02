import { createPublicKey, verify, createHash } from 'node:crypto';
export type BridgeEnvelope = {
    v: 1;
    kind: 'bind' | 'command';
    tenant: string;
    actor: string;
    nonce: string;
    issuedAt: number;
    expiresAt: number;
    operation?: string;
    args?: Record<string, unknown>;
};
export function verifyBridgeEnvelope(token: unknown, publicKey: string, tenant: string, now = Date.now()): BridgeEnvelope {
    if (typeof token !== 'string' || token.length > 2000000 || !publicKey || !tenant)
        throw Error('BRIDGE_NOT_CONFIGURED');
    const parts = token.split('.');
    if (parts.length !== 2 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p)))
        throw Error('BRIDGE_SIGNATURE_INVALID');
    const bytes = Buffer.from(parts[0], 'base64url');
    const key = publicKey.includes('BEGIN') ? createPublicKey(publicKey.replaceAll('\\n', '\n')) : createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519' || !verify(null, bytes, key, Buffer.from(parts[1], 'base64url')))
        throw Error('BRIDGE_SIGNATURE_INVALID');
    const e = JSON.parse(bytes.toString('utf8')) as BridgeEnvelope;
    if (e.v !== 1 || !['bind', 'command'].includes(e.kind) || e.tenant !== tenant || !/^on_[A-Za-z0-9]{8,100}$/.test(e.actor)
        || !/^[a-f0-9-]{36}$/.test(e.nonce) || !Number.isSafeInteger(e.issuedAt) || !Number.isSafeInteger(e.expiresAt)
        || e.issuedAt > now + 30000 || e.expiresAt <= now || e.expiresAt <= e.issuedAt
        || e.expiresAt - e.issuedAt > (e.kind === 'bind' ? 600000 : 120000))
        throw Error('BRIDGE_ENVELOPE_INVALID');
    return e;
}
export const bridgeTokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
export const bridgeDatasets = ['summary', 'members', 'transactions', 'revenue', 'company_cash', 'voucher_index', 'models', 'prompts'] as const;
export type BridgeDataset = typeof bridgeDatasets[number];
export function bridgePermissions(dataset: BridgeDataset, exporting = false): string[] {
    if (!bridgeDatasets.includes(dataset))
        throw Error('BRIDGE_DATASET_INVALID');
    if (dataset === 'models')
        return ['models.view', 'models.manage', 'billing.export'];
    if (dataset === 'prompts')
        return ['agents.view', 'internal_tools.manage', 'prompts.view', 'billing.export'];
    return [...new Set(['members.view', ...(dataset === 'members' && !exporting ? [] : ['billing.view']), ...(exporting ? ['billing.export'] : [])])];
}
export function bridgeRange(start: unknown, end: unknown) {
    const valid = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
        && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
    if (!valid(start) || !valid(end) || start > end || (Date.parse(end) - Date.parse(start)) / 86400000 > 365)
        throw Error('BRIDGE_RANGE_INVALID');
    return { start, end };
}
export function bridgeCsv(rows: Record<string, unknown>[], columns: readonly string[]): string {
    const cell = (value: unknown) => {
        const raw = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
        const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(raw) && typeof value !== 'number' ? "'" + raw : raw;
        return '"' + safe.replaceAll('"', '""') + '"';
    };
    return '\uFEFF' + [columns.map(cell).join(','), ...rows.map(row => columns.map(c => cell(row[c])).join(','))].join('\r\n');
}
