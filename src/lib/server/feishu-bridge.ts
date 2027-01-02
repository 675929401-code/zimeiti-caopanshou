import 'server-only';
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { authorizeToken, getTokenFromHeaders } from '@/lib/auth';
import { isUserAuthSessionActive } from '@/lib/auth-session-store';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { readAdminAccessSnapshot, getAdminStepUpToken, hashAdminStepUpToken } from './admin-governance-authority';
import { operatingRoster } from './operating-roster';
import { getServerSecret } from '@/lib/server-secrets';
import bridgeConfiguration from '@/config/feishu-bridge.json';
import { verifyBridgeEnvelope, bridgePermissions, bridgeRange, bridgeCsv, type BridgeDataset, type BridgeEnvelope } from '@/lib/feishu-bridge-protocol';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const bridgeReply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
export function bridgeError(error: unknown) {
    const code = error instanceof Error && /^BRIDGE_[A-Z_]+$/.test(error.message) ? error.message : 'BRIDGE_UNAVAILABLE';
    const status = code.includes('UNAVAILABLE') || code.includes('NOT_CONFIGURED') ? 503 : code.includes('REQUIRED') ? 428 : 403;
    return bridgeReply({ error: code === 'BRIDGE_BINDING_REQUIRED' ? '请先绑定本人网站账户。' : code === 'BRIDGE_STEP_UP_REQUIRED' ? '请在网站重新验证敏感权限，再刷新绑定授权。' : '本次未取得可用的授权结果，请从本人工作台核对。', code }, status);
}
export function envelope(token: unknown, kind: 'bind' | 'command') {
    const value = verifyBridgeEnvelope(token, getServerSecret('FEISHU_BRIDGE_PUBLIC_KEY') ?? bridgeConfiguration.publicKey, getServerSecret('FEISHU_BRIDGE_TENANT') ?? bridgeConfiguration.tenantKey);
    if (value.kind !== kind)
        throw Error('BRIDGE_KIND_INVALID');
    return value;
}
async function consume(e: BridgeEnvelope) {
    const { error } = await getSupabaseAdminClient().from('feishu_bridge_nonces').insert({ nonce: e.nonce, actor_hash: hash(e.actor), expires_at: new Date(e.expiresAt).toISOString() });
    if (error)
        throw Error(error.code === '23505' ? 'BRIDGE_REPLAY_REFUSED' : 'BRIDGE_UNAVAILABLE');
}
export async function websiteActor(request: NextRequest) {
    const auth = await authorizeToken(getTokenFromHeaders(request.headers) ?? '');
    if (!auth.ok || !auth.actor.sessionId)
        throw Error('BRIDGE_LOGIN_REQUIRED');
    return auth.actor;
}
export async function previewBinding(request: NextRequest, token: string) {
    const e = envelope(token, 'bind'), actor = await websiteActor(request);
    return { ok: true, actorSuffix: e.actor.slice(-6), expiresAt: e.expiresAt, websiteName: actor.displayName };
}
export async function bridgeRequestBody(request: NextRequest, limit: number) {
    if (Number(request.headers.get('content-length')) > limit) throw Error('BRIDGE_REQUEST_INVALID');
    const reader = request.body?.getReader();
    if (!reader) throw Error('BRIDGE_REQUEST_INVALID');
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        size += value.length;
        if (size > limit) { await reader.cancel(); throw Error('BRIDGE_REQUEST_INVALID'); }
        chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function bindAccount(request: NextRequest, token: string) {
    const e = envelope(token, 'bind'), actor = await websiteActor(request), db = getSupabaseAdminClient();
    const { data: old, error: readError } = await db.from('feishu_account_bindings').select('user_id').eq('tenant_key', e.tenant).eq('union_id', e.actor).maybeSingle();
    if (readError)
        throw Error('BRIDGE_UNAVAILABLE');
    if (old && old.user_id !== actor.userId)
        throw Error('BRIDGE_ALREADY_BOUND');
    await consume(e);
    const step = getAdminStepUpToken(request);
    const value={ tenant_key: e.tenant, union_id: e.actor, user_id: actor.userId,
        auth_session_id: actor.sessionId, step_up_hash: step ? hashAdminStepUpToken(step) : null,
        expires_at: new Date(Date.now() + 86400000).toISOString(), revoked_at: null, updated_at: new Date().toISOString() };
    // Concurrent links must never replace another website user's binding.
    const {error:insertError}=await db.from('feishu_account_bindings').upsert(value,{onConflict:'tenant_key,union_id',ignoreDuplicates:true});
    if(insertError)throw Error('BRIDGE_UNAVAILABLE');
    const {data:bound,error}=await db.from('feishu_account_bindings').update(value).eq('tenant_key',e.tenant).eq('union_id',e.actor).eq('user_id',actor.userId).select('id').maybeSingle();
    if(error)throw Error('BRIDGE_UNAVAILABLE');
    if(!bound)throw Error('BRIDGE_ALREADY_BOUND');
    return { ok: true, expiresAt: new Date(Date.now() + 86400000).toISOString(), note: '本人身份绑定成功。每次办理仍重验原网站权限；资金和核心资料沿用网站的短时解锁。' };
}
export async function bindingFor(e: BridgeEnvelope) {
    const db = getSupabaseAdminClient();
    const { data: b, error } = await db.from('feishu_account_bindings').select('*').eq('tenant_key', e.tenant).eq('union_id', e.actor)
        .is('revoked_at', null).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error)
        throw Error('BRIDGE_UNAVAILABLE');
    if (!b)
        throw Error('BRIDGE_BINDING_REQUIRED');
    await validateBinding(b);
    return b;
}
async function validateBinding(b: Record<string, any>) {
    const db = getSupabaseAdminClient();
    if (b.revoked_at || Date.parse(b.expires_at) <= Date.now())
        throw Error('BRIDGE_BINDING_REQUIRED');
    const { data: user, error } = await db.from('users').select('id,role,is_active,status').eq('id', b.user_id).maybeSingle();
    if (error)
        throw Error('BRIDGE_UNAVAILABLE');
    if (!user || user.is_active !== true || (user.status != null && user.status !== 'active'))
        throw Error('BRIDGE_ACCOUNT_DISABLED');
    const session = await isUserAuthSessionActive(db, b.user_id, b.auth_session_id);
    if (!session.ok)
        throw Error(session.unavailable ? 'BRIDGE_UNAVAILABLE' : 'BRIDGE_LOGIN_REQUIRED');
    return user;
}
export async function checkBridgePermissions(b: Record<string, any>, dataset: BridgeDataset, exporting = false) {
    const user = await validateBinding(b);
    if (user.role !== 'admin')
        throw Error('BRIDGE_ADMIN_REQUIRED');
    const access = await readAdminAccessSnapshot(b.user_id);
    if (access.authorityStatus !== 'ready' || !access.integrityValid || !access.profileActive)
        throw Error('BRIDGE_AUTHORITY_UNAVAILABLE');
    if (['models', 'prompts'].includes(dataset) && (access.adminLevel !== 'super_admin' || !bridgeConfiguration.superAdminUnionIds.includes(b.union_id)))
        throw Error('BRIDGE_SUPER_ADMIN_REQUIRED');
    for (const permission of bridgePermissions(dataset, exporting)) {
        if (!access.permissionKeys.includes(permission))
            throw Error('BRIDGE_PERMISSION_DENIED');
        if (['billing.view', 'billing.export', 'models.manage', 'prompts.view', 'internal_tools.manage'].includes(permission)) {
            if (!b.step_up_hash)
                throw Error('BRIDGE_STEP_UP_REQUIRED');
            const { data, error } = await getSupabaseAdminClient().rpc('read_admin_step_up_session', { p_actor_id: b.user_id, p_token_hash: b.step_up_hash, p_permission_key: permission });
            if (error)
                throw Error('BRIDGE_UNAVAILABLE');
            if (data?.status !== 'ready')
                throw Error('BRIDGE_STEP_UP_REQUIRED');
        }
    }
    return access;
}
const columns: Record<BridgeDataset, readonly string[]> = {
    members: ['id', 'display_name', 'member_status', 'is_active', 'created_at', 'credits', 'cash_balance'],
    transactions: ['id', 'user_id', 'wallet', 'type', 'amount', 'created_at'],
    revenue: ['id', 'user_id', 'model_id', 'record_type', 'task_id', 'created_at', 'cost_price', 'selling_price', 'profit', 'credits_charged', 'cash_charged'],
    summary: ['dataset', 'start', 'end', 'timezone', 'generatedAt', 'source', 'snapshot'],
    company_cash: ['id', 'date', 'title', 'inflowFen', 'outflowFen', 'netFen', 'nature', 'purpose', 'project', 'recordUrl'],
    voucher_index: ['id', 'date', 'title', 'recordUrl', 'voucherCount', 'voucherNames'],
    models: ['kind', 'id', 'name', 'model_name', 'provider', 'is_active', 'cost_price', 'selling_price'],
    prompts: ['id', 'name', 'category', 'config_revision', 'system_prompt'],
};
async function coreSnapshot(dataset: 'models' | 'prompts', start: string, end: string) {
    const db = getSupabaseAdminClient();
    const specs = dataset === 'prompts' ? [{ kind: 'agent', table: 'agents', fields: 'id,name,category,config_revision,system_prompt' }] : [
        { kind: 'text', table: 'llm_models', fields: 'id,name,model_name,is_active' },
        { kind: 'chat', table: 'chat_models', fields: 'id,display_name,model_name,is_active' },
        { kind: 'image', table: 'cover_models', fields: 'id,name,model_name,provider,is_active,cost_price,selling_price' },
        { kind: 'video', table: 'video_models', fields: 'id,name,model_name,provider,is_active,cost_price,price_per_use' },
    ];
    const read = async () => {
        const rows: Record<string, unknown>[] = [];
        for (const spec of specs) {
            let cursor = '';
            for (;;) {
                let q = db.from(spec.table).select(spec.fields).order('id').limit(200);
                if (cursor)
                    q = q.gt('id', cursor);
                if (dataset === 'prompts')
                    q = q.is('deleted_at', null);
                const { data, error } = await q;
                if (error || !data)
                    throw Error('BRIDGE_SOURCE_UNAVAILABLE');
                if (!data.length)
                    break;
                for (const row of data)
                    rows.push({ ...row, kind: spec.kind, name: row.name ?? row.display_name, selling_price: row.selling_price ?? row.price_per_use });
                cursor = String(data[data.length - 1].id);
                if (rows.length > 20000)
                    throw Error('BRIDGE_EXPORT_TOO_LARGE');
            }
        }
        return rows;
    };
    const rows = await read(), again = await read();
    if (hash(JSON.stringify(rows)) !== hash(JSON.stringify(again)))
        throw Error('BRIDGE_SOURCE_CHANGED');
    if (/\bsk-[A-Za-z0-9_-]{16,}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._-]{16,}|\b[a-f0-9]{32}\.[A-Za-z0-9_-]{16,}\b/i.test(JSON.stringify(rows)))
        throw Error('BRIDGE_SECRET_CONTENT_BLOCKED');
    return { dataset, start, end, timezone: 'Asia/Shanghai', generatedAt: new Date().toISOString(), source: '自媒体操盘手原配置源；当前配置快照，不按账期筛选', snapshot: rows };
}
async function snapshot(dataset: BridgeDataset, start: string, end: string, args: Record<string, unknown> = {}) {
    if (dataset === 'models' || dataset === 'prompts')
        return coreSnapshot(dataset, start, end);
    if (dataset === 'company_cash' || dataset === 'voucher_index') {
        const p = args.companyPayload as {
            source?: string;
            rows?: Record<string, unknown>[];
        };
        if (!p || p.source !== 'Og97bVKOVafYNxsBP4UcRlMAn3e/tblxtuM7W4LnxS1z' || !Array.isArray(p.rows) || p.rows.length > 20000)
            throw Error('BRIDGE_COMPANY_SOURCE_INVALID');
        const seen = new Set();
        const rows = p.rows.map(r => { if (!/^rec[A-Za-z0-9]+$/.test(String(r.id)) || seen.has(r.id) || typeof r.date !== 'string' || r.date < start || r.date > end)
            throw Error('BRIDGE_COMPANY_SOURCE_INVALID'); seen.add(r.id); if (dataset === 'company_cash' && (!Number.isSafeInteger(r.inflowFen) || !Number.isSafeInteger(r.outflowFen) || !Number.isSafeInteger(r.netFen) || Number(r.inflowFen) < 0 || Number(r.outflowFen) < 0 || Number(r.inflowFen) - Number(r.outflowFen) !== r.netFen))
            throw Error('BRIDGE_COMPANY_SOURCE_INVALID'); return Object.fromEntries(columns[dataset].map(c => [c, r[c] ?? null])); });
        return { dataset, start, end, timezone: 'Asia/Shanghai', generatedAt: new Date().toISOString(), source: '飞书公司现金主账，金额字段以整数分表示；凭证入口沿用原单权限', snapshot: rows };
    }
    const roster = await operatingRoster('all');
    const { data, error } = await getSupabaseAdminClient().rpc('feishu_business_snapshot', { p_dataset: dataset, p_start: start, p_end: end, p_roster: roster });
    if (error || !data || !Object.hasOwn(data, 'snapshot'))
        throw Error('BRIDGE_SOURCE_UNAVAILABLE');
    return data;
}
export async function dispatchBridge(token: string) {
    const e = envelope(token, 'command');
    await consume(e);
    const db = getSupabaseAdminClient();
    if (e.operation === 'maintenance') {
        if (!bridgeConfiguration.superAdminUnionIds.includes(e.actor))
            throw Error('BRIDGE_OPERATION_REFUSED');
        const { data, error } = await db.rpc('maintain_feishu_bridge');
        if (error)
            throw Error('BRIDGE_UNAVAILABLE');
        return { ok: true, maintenance: data };
    }
    const b = await bindingFor(e);
    let args = e.args ?? {};
    if (e.operation === 'status')
        return { ok: true, bound: true, expiresAt: b.expires_at };
    if (e.operation === 'self') {
        const { data, error } = await db.from('users').select('credits,cash_balance').eq('id', b.user_id).single();
        if (error)
            throw Error('BRIDGE_SOURCE_UNAVAILABLE');
        return { ok: true, credits: data.credits, cash: data.cash_balance };
    }
    if (!['query', 'export', 'export_status', 'retry_export'].includes(e.operation ?? ''))
        throw Error('BRIDGE_OPERATION_REFUSED');
    if (e.operation === 'retry_export') {
        if (typeof args.jobId !== 'string' || !/^[-a-f0-9]{36}$/.test(args.jobId))
            throw Error('BRIDGE_JOB_INVALID');
        const { data: old, error } = await db.from('feishu_export_jobs').select('dataset,criteria,request_key').eq('id', args.jobId).eq('binding_id', b.id).maybeSingle();
        if (error)
            throw Error('BRIDGE_UNAVAILABLE');
        if (!old)
            throw Error('BRIDGE_JOB_FORBIDDEN');
        args = { ...old.criteria, dataset: old.dataset, requestKey: old.request_key, ...(args.companyPayload ? { companyPayload: args.companyPayload } : {}) };
        e.operation = 'export';
    }
    if (e.operation === 'export_status') {
        if (typeof args.jobId !== 'string' || !/^[-a-f0-9]{36}$/.test(args.jobId))
            throw Error('BRIDGE_JOB_INVALID');
        const { data: job, error } = await db.from('feishu_export_jobs').select('id,dataset,state,row_count,expires_at,created_at,error_code,criteria,request_key').eq('id', args.jobId).eq('binding_id', b.id).maybeSingle();
        if (error)
            throw Error('BRIDGE_UNAVAILABLE');
        if (!job)
            throw Error('BRIDGE_JOB_FORBIDDEN');
        await checkBridgePermissions(b, job.dataset, true);
        return { ok: true, job };
    }
    const dataset = args.dataset as BridgeDataset, exporting = e.operation === 'export';
    const { start, end } = bridgeRange(args.start, args.end);
    await checkBridgePermissions(b, dataset, exporting);
    if (!exporting) {
        if (['models', 'prompts', 'company_cash', 'voucher_index'].includes(dataset))
            throw Error('BRIDGE_EXPORT_REQUIRED');
        const data = await snapshot(dataset, start, end);
        if (dataset === 'members')
            data.snapshot = data.snapshot.map((r: Record<string, unknown>) => ({ id: r.id, display_name: r.display_name, member_status: r.member_status, is_active: r.is_active, created_at: r.created_at }));
        if (Array.isArray(data.snapshot)) {
            data.totalCount = data.snapshot.length;
            data.snapshot = data.snapshot.slice(0, 20);
        }
        return { ok: true, data };
    }
    if (typeof args.requestKey !== 'string' || !/^[-a-zA-Z0-9_:]{1,100}$/.test(args.requestKey))
        throw Error('BRIDGE_REQUEST_KEY_INVALID');
    const { data: job, error: claimError } = await db.rpc('claim_feishu_export', { p_binding: b.id, p_user: b.user_id, p_key: args.requestKey, p_dataset: dataset, p_criteria: { start, end } });
    if (claimError || !job)
        throw Error('BRIDGE_REQUEST_CONFLICT');
    if (!job.claimed) {
        if (job.state === 'completed')
            return { ok: true, job: { id: job.id, state: job.state, rowCount: job.row_count, expiresAt: job.expires_at } };
        throw Error('BRIDGE_JOB_IN_PROGRESS');
    }
    try {
        const data = await snapshot(dataset, start, end, args);
        await checkBridgePermissions(b, dataset, true);
        const n = Array.isArray(data.snapshot) ? data.snapshot.length : 1;
        const { data: finished, error: finishError } = await db.from('feishu_export_jobs').update({ state: 'completed', payload: data, row_count: n, completed_at: new Date().toISOString() }).eq('id', job.id).eq('binding_id', b.id).eq('lease_id', job.lease_id).select('id').maybeSingle();
        if (finishError || !finished)
            throw Error('BRIDGE_UNAVAILABLE');
        const { error: auditError } = await db.from('feishu_bridge_audit').insert({ actor_hash: hash(e.actor), user_id: b.user_id, operation: 'export:' + dataset, resource_id: job.id, outcome: 'completed' });
        if (auditError)
            throw Error('BRIDGE_UNAVAILABLE');
        return { ok: true, job: { id: job.id, state: 'completed', rowCount: n, expiresAt: new Date(Date.now() + 86400000).toISOString() } };
    }
    catch (error) {
        await db.from('feishu_export_jobs').update({ state: 'failed', error_code: 'SOURCE_OR_AUTHORITY_UNAVAILABLE', payload: null }).eq('id', job.id).eq('binding_id', b.id).eq('lease_id', job.lease_id);
        throw error;
    }
}
export async function downloadExport(request: NextRequest, id: string) {
    if (!/^[-a-f0-9]{36}$/.test(id))
        throw Error('BRIDGE_JOB_INVALID');
    const actor = await websiteActor(request), db = getSupabaseAdminClient();
    const { data: job, error } = await db.from('feishu_export_jobs').select('*').eq('id', id).eq('user_id', actor.userId).maybeSingle();
    if (error)
        throw Error('BRIDGE_UNAVAILABLE');
    if (!job)
        throw Error('BRIDGE_JOB_FORBIDDEN');
    const { data: b, error: be } = await db.from('feishu_account_bindings').select('*').eq('id', job.binding_id).eq('user_id', actor.userId).maybeSingle();
    if (be)
        throw Error('BRIDGE_UNAVAILABLE');
    if (!b)
        throw Error('BRIDGE_BINDING_REQUIRED');
    await checkBridgePermissions(b, job.dataset, true);
    if (Date.parse(job.expires_at) <= Date.now()) {
        await db.from('feishu_export_jobs').update({ state: 'expired', payload: null }).eq('id', id);
        throw Error('BRIDGE_DOWNLOAD_EXPIRED');
    }
    if (job.state !== 'completed' || !job.payload)
        throw Error('BRIDGE_JOB_INCOMPLETE');
    const data = job.payload, rows = Array.isArray(data.snapshot) ? data.snapshot : [data];
    const metadata = { source_dataset: data.dataset, filter_start: data.start, filter_end: data.end, source_timezone: data.timezone, source_generated_at: data.generatedAt, source: data.source };
    const output = rows.length ? rows.map((row: Record<string, unknown>) => ({ ...row, ...metadata, record_type_export: 'data' })) : [{ ...metadata, record_type_export: 'metadata_only' }];
    const csv = bridgeCsv(output, [...columns[job.dataset as BridgeDataset], ...Object.keys(metadata), 'record_type_export']);
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${job.dataset}-${job.criteria.start}-${job.criteria.end}.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
}
