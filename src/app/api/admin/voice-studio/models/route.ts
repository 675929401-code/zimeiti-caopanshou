import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { modelConfigurationId } from '@/lib/server/model-configuration-id';
import { getVoiceDb, getVoiceReadonlyDb } from '@/lib/voice-studio/db';
import { readVoicePriceHistory, recordVoicePriceChange, type VoicePriceSnapshot } from '@/lib/voice-studio/model-price-history';
import { withAdminAuth } from '@/lib/api-middleware';
import { normalizeVoiceModelInput, VoiceModelInputError, voicePricingSupport } from '@/lib/vs/model-config';

const columns = 'id, name, modelId, resourceId, totalPrice, totalChars, costPrice, unit, profitMargin, isActive, sort, createdAt, updatedAt';

type VoiceModelRecord = VoicePriceSnapshot & { id: string; sort: number; createdAt: number | string };

function priceSnapshot(row: VoiceModelRecord): VoicePriceSnapshot {
  const { name, modelId, resourceId, totalPrice, totalChars, costPrice, unit, profitMargin, isActive, updatedAt } = row;
  return { name, modelId, resourceId, totalPrice, totalChars, costPrice, unit, profitMargin, isActive, updatedAt };
}

async function readBody(request: Request) {
  const body: unknown = await request.json();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new VoiceModelInputError('请求格式无效');
  return body as Record<string, unknown>;
}

function rejectSecret(body: Record<string, unknown>) {
  return Object.hasOwn(body, 'apiKey') ? NextResponse.json({ success: false, code: 'VOICE_PROVIDER_SECRET_MANAGED_EXTERNALLY', message: '供应商密钥由主站统一配置中心管理，本接口不接收或回传密钥' }, { status: 400 }) : null;
}

function rowId(request: Request, bodyId?: unknown) {
  const url = new URL(request.url);
  const pathId = url.pathname.match(/^\/api\/admin\/voice-studio\/models\/([^/]+)\/?$/u)?.[1];
  if (bodyId !== undefined && (typeof bodyId !== 'string' || !bodyId.trim())) throw new VoiceModelInputError('缺少模型ID');
  const candidates = [pathId ? decodeURIComponent(pathId) : '', url.searchParams.get('id') || '', typeof bodyId === 'string' ? bodyId : ''].filter(Boolean);
  if (!candidates.length) throw new VoiceModelInputError('缺少模型ID');
  if (new Set(candidates).size !== 1) throw new VoiceModelInputError('请求路径与模型ID不一致');
  return candidates[0];
}

function failure(error: unknown, action: string) {
  if (error instanceof VoiceModelInputError || error instanceof SyntaxError) return NextResponse.json({ success: false, code: error instanceof VoiceModelInputError ? error.code : 'VOICE_MODEL_INPUT_INVALID', message: error instanceof VoiceModelInputError ? error.message : '请求格式无效' }, { status: 400 });
  if (error && typeof error === 'object' && 'code' in error && String(error.code).startsWith('SQLITE_CONSTRAINT_UNIQUE')) return duplicateModel();
  console.error('[voice-studio models]', action, error);
  return NextResponse.json({ success: false, message: action + '失败' }, { status: 500 });
}

const duplicateModel = () => NextResponse.json({ success: false, message: '模型ID已存在' }, { status: 409 });
const missingModel = () => NextResponse.json({ success: false, message: '模型不存在' }, { status: 404 });
const staleModel = () => NextResponse.json({
  success: false,
  code: 'VOICE_PRICING_STALE_REVISION',
  message: '计价配置已被其他窗口更新，请刷新后核对原值',
}, { status: 409 });

const matchesRevision = (previous: VoiceModelRecord, expected: unknown) =>
  expected === undefined || expected === null || String(previous.updatedAt) === String(expected);

function nextChangedAt(previous: VoiceModelRecord) {
  const before = typeof previous.updatedAt === 'number' ? previous.updatedAt : Date.parse(previous.updatedAt);
  return Number.isFinite(before) ? Math.max(Date.now(), before + 1) : Date.now();
}

export async function GET(request: Request) {
  return withAdminAuth(request, async () => {
    try {
      const db = getVoiceReadonlyDb();
      const query = new URL(request.url).searchParams;
      const headers = { 'Cache-Control': 'private, no-store' };
      if (query.get('view') === 'history') {
        const cursor = query.get('before');
        if (cursor !== null && (!/^[1-9][0-9]{0,15}$/u.test(cursor) || !Number.isSafeInteger(Number(cursor)))) {
          throw new VoiceModelInputError('计价历史页码无效');
        }
        return NextResponse.json({ success: true, data: readVoicePriceHistory(db, cursor === null ? null : Number(cursor)) }, { headers });
      }
      const rows = db.prepare(`SELECT ${columns} FROM ModelConfig ORDER BY sort ASC, createdAt ASC`).all() as VoiceModelRecord[];
      const data = rows.map(row => {
        const support = voicePricingSupport(row.modelId);
        return { ...row, configurationId: modelConfigurationId('voice-model-config:' + row.id), runtimeSupported: support.status === 'supported', supportStatus: support.status, serviceDescription: support.description };
      });
      return NextResponse.json({ success: true, data }, { headers });
    } catch (error) { return failure(error, '获取模型配置'); }
  });
}

export async function POST(request: Request) {
  return withAdminAuth(request, async actor => {
    try {
      const body = await readBody(request);
      const rejected = rejectSecret(body);
      if (rejected) return rejected;
      const value = normalizeVoiceModelInput(body);
      const db = getVoiceDb();
      return db.transaction(() => {
        if (db.prepare('SELECT id FROM ModelConfig WHERE modelId = ?').get(value.modelId)) return duplicateModel();
        const id = randomUUID(), now = Date.now();
        db.prepare('INSERT INTO ModelConfig (id,name,modelId,resourceId,totalPrice,totalChars,costPrice,unit,profitMargin,isActive,sort,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id, value.name, value.modelId, value.resourceId, value.totalPrice, value.totalChars, value.costPrice, value.unit, value.profitMargin, value.isActive, value.sort, now, now);
        const current = db.prepare(`SELECT ${columns} FROM ModelConfig WHERE id = ?`).get(id) as VoiceModelRecord;
        recordVoicePriceChange(db, { modelId: current.modelId, action: 'create', actorId: actor.id, changedAt: now, before: null, after: priceSnapshot(current) });
        return NextResponse.json({ success: true, data: { id, name: value.name, modelId: value.modelId }, message: '计价服务添加成功；实际使用仍需供应商、音色和账户授权就绪' });
      }).immediate();
    } catch (error) { return failure(error, '添加模型'); }
  });
}

export async function PUT(request: Request) {
  return withAdminAuth(request, async actor => {
    try {
      const body = await readBody(request);
      const rejected = rejectSecret(body);
      if (rejected) return rejected;
      const id = rowId(request, body.id);
      const db = getVoiceDb();
      return db.transaction(() => {
        const readById = db.prepare(`SELECT ${columns} FROM ModelConfig WHERE id = ?`);
        const previous = readById.get(id) as VoiceModelRecord | undefined;
        if (!previous) return missingModel();
        if (!matchesRevision(previous, body.expectedUpdatedAt)) return staleModel();
        const now = nextChangedAt(previous);
        // An invalid legacy price must still be stoppable while preserving all its stored values.
        const deactivate = (body.isActive === false || body.isActive === 0)
          && Object.keys(body).every(key => ['id', 'isActive', 'expectedUpdatedAt'].includes(key));
        if (deactivate) {
          if (!previous.isActive) return NextResponse.json({ success: true, message: '计价服务已停用' });
          db.prepare('UPDATE ModelConfig SET isActive=0,updatedAt=? WHERE id=?').run(now, id);
        } else {
          const value = normalizeVoiceModelInput(body, previous);
          db.prepare('UPDATE ModelConfig SET name=?,modelId=?,resourceId=?,totalPrice=?,totalChars=?,costPrice=?,unit=?,profitMargin=?,isActive=?,sort=?,updatedAt=? WHERE id=?')
            .run(value.name, value.modelId, value.resourceId, value.totalPrice, value.totalChars, value.costPrice, value.unit, value.profitMargin, value.isActive, value.sort, now, id);
        }
        const current = readById.get(id) as VoiceModelRecord;
        recordVoicePriceChange(db, { modelId: previous.modelId, action: deactivate ? 'deactivate' : 'update', actorId: actor.id, changedAt: now, before: priceSnapshot(previous), after: priceSnapshot(current) });
        return NextResponse.json({ success: true, message: deactivate ? '计价服务已停用' : '模型更新成功' });
      }).immediate();
    } catch (error) { return failure(error, '更新模型'); }
  });
}

export async function DELETE(request: Request) {
  return withAdminAuth(request, async actor => {
    try {
      const id = rowId(request), db = getVoiceDb();
      const expected = new URL(request.url).searchParams.get('expectedUpdatedAt');
      return db.transaction(() => {
        const previous = db.prepare(`SELECT ${columns} FROM ModelConfig WHERE id = ?`).get(id) as VoiceModelRecord | undefined;
        if (!previous) return missingModel();
        if (!matchesRevision(previous, expected)) return staleModel();
        db.prepare('DELETE FROM ModelConfig WHERE id = ?').run(id);
        recordVoicePriceChange(db, { modelId: previous.modelId, action: 'delete', actorId: actor.id, changedAt: nextChangedAt(previous), before: priceSnapshot(previous), after: null });
        return NextResponse.json({ success: true, message: '模型删除成功' });
      }).immediate();
    } catch (error) { return failure(error, '删除模型'); }
  });
}
