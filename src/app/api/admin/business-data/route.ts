import { NextRequest, NextResponse } from 'next/server';
import { authorizeAdminCapability } from '@/lib/server/admin-governance-authority';
import { beijingDateBoundary } from '@/lib/server/beijing-date-boundary';
import { BUSINESS_DATA_SCHEMA, BUSINESS_DATA_STANDARD, projectBusinessRow, type BusinessDataset } from '@/lib/business-data-standard';
import { GET as readMembers } from '../users/route';
import { GET as readWallet } from '../user-transactions/route';
import { GET as readBilling } from '../revenue/route';
import { GET as readOrders } from '../payment-orders/route';
import { GET as readOperatingDashboard } from '../operating-dashboard/route';
import { readBusinessAccounts, attachHistoricalBilling } from '@/lib/server/business-data-read';
import { VIDEO_AUDIT_DATASET, validAuditTask } from '@/lib/business-video-audit';
import { readBusinessVideoAudit } from '@/lib/server/business-video-audit-read';
import { accountStatement } from '@/lib/business-account-statement';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store' };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
const keys = new Set(['dataset','page','pageSize','userId','before','creditOffset','cashOffset','start','end']);
const integer = (v: string | null, fallback: number, max: number) => v == null ? fallback : /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) && Number(v) <= max ? Number(v) : NaN;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Only original read handlers are reused. No payment recovery, balance write,
// model secret, core prompt or arbitrary upstream URL is exposed here.
export async function GET(request: NextRequest): Promise<Response> {
  const query=request.nextUrl.searchParams,dataset=query.get('dataset');
  async function authorize() {
    const billing = await authorizeAdminCapability(request, 'billing.view', { requireStepUp: true, operation: 'business_data_read' });
    if (!billing.ok) return { response: billing.response };
    if (billing.access.adminLevel !== 'super_admin') return { response: reply({ error: '该经营数据入口仅限已授权最高管理员', code: 'BUSINESS_SUPER_ADMIN_REQUIRED' }, 403) };
    const members = await authorizeAdminCapability(request, 'members.view', { operation: 'business_data_read' });
    if (!members.ok) return { response: members.response };
    if (dataset === VIDEO_AUDIT_DATASET) {
      const logs = await authorizeAdminCapability(request, 'logs.view', { requireStepUp:true, operation:'business_video_audit_read' });
      if(!logs.ok)return {response:logs.response};
      if(logs.actor.userId!==billing.actor.userId||members.actor.userId!==billing.actor.userId)
        return {response:reply({code:'BUSINESS_AUTHORITY_CHANGED'},403)};
    }
    return { actor: billing.actor };
  }
  const access = await authorize(); if (access.response) { access.response.headers.set('Cache-Control', noStore['Cache-Control']); return access.response; }
  if ([...query.keys()].some(k => query.getAll(k).length!==1 || (dataset===VIDEO_AUDIT_DATASET?!['dataset','userId','taskId'].includes(k):!keys.has(k))) || !['standard',...BUSINESS_DATA_STANDARD.datasets].includes(dataset ?? '')) return reply({ error: '请选择有效的数据类型和查询条件', code: 'BUSINESS_QUERY_INVALID' }, 400);
  if (dataset === 'standard') return reply({ schemaVersion: BUSINESS_DATA_SCHEMA, standard: BUSINESS_DATA_STANDARD, writePerformed: false });
  const kind = dataset as BusinessDataset, page = integer(query.get('page'), 1, 1000), pageSize = integer(query.get('pageSize'), 100, kind === 'billing' ? 200 : 100);
  if (!Number.isFinite(page) || page < 1 || !Number.isFinite(pageSize) || pageSize < 1) return reply({ error: '页码或每页条数无效', code: 'BUSINESS_QUERY_INVALID' }, 400);
  const params: Record<string, string> = { page: String(page), pageSize: String(pageSize) };
  const original = (path: string, values: Record<string, string>) => {
    const url = new URL(path, request.url); for (const [k, v] of Object.entries(values)) url.searchParams.set(k, v);
    return new NextRequest(url, { headers: request.headers });
  };
  let context: { userId?: string; userName?: string; administrator?: boolean } = {}, response: Response;
  try {
    if (dataset === 'account-summary') {
      const userId=query.get('userId')??'',start=query.get('start')??'',end=query.get('end')??'';
      if(!uuid.test(userId)||!beijingDateBoundary(start)||!beijingDateBoundary(end,true)||start>end) return reply({error:'请选择有效账户与日期',code:'BUSINESS_QUERY_INVALID'},400);
      const snapshot=new Date().toISOString(),wallet:Record<string,unknown>[]=[],orders:Record<string,unknown>[]=[];
      let cursor={before:snapshot,creditOffset:0,cashOffset:0};
      for(let n=0;;n++){
        if(n>=100)throw Error('BUSINESS_RESULT_LIMIT');
        const r=await GET(original('/api/admin/business-data',{dataset:'wallet',userId,pageSize:'100',...Object.fromEntries(Object.entries(cursor).map(([k,v])=>[k,String(v)]))}));
        if(!r.ok)return r;
        const data=(await r.json()).data?.data;
        if(!Array.isArray(data?.transactions))throw Error('BUSINESS_SOURCE_INVALID');
        wallet.push(...data.transactions);
        if(!data.next)break;
        if(data.next.before!==snapshot||data.next.creditOffset+data.next.cashOffset<=cursor.creditOffset+cursor.cashOffset)throw Error('BUSINESS_CURSOR_INVALID');
        cursor=data.next;
      }
      let total:number|null=null;const orderIds=new Set<string>();
      for(let p=1;;p++){
        if(p>100)throw Error('BUSINESS_RESULT_LIMIT');
        const response=await readOrders(original('/api/admin/payment-orders',{page:String(p),pageSize:'100'}));
        if(!response.ok)return response;
        const data=await response.json();if(!Array.isArray(data.orders)||!Number.isSafeInteger(data.total)||data.total>10000||total!==null&&data.total!==total)throw Error('BUSINESS_SOURCE_INVALID');
        total=data.total;
        for(const order of data.orders){if(typeof order.id!=='string'||orderIds.has(order.id))throw Error('BUSINESS_SOURCE_INVALID');orderIds.add(order.id);orders.push(order);}
        if(orders.length===total)break;if(!data.orders.length||orders.length>total!)throw Error('BUSINESS_SOURCE_INVALID');
      }
      const finalAccess=await authorize();if(finalAccess.response||finalAccess.actor?.userId!==access.actor?.userId)return reply({error:'权限已经变更',code:'BUSINESS_AUTHORITY_CHANGED'},403);
      return reply({schemaVersion:BUSINESS_DATA_SCHEMA,dataset,generatedAt:snapshot,writePerformed:false,data:accountStatement(wallet,orders,start,end,userId)});
    }
    if (dataset === 'accounts' || dataset === 'overview') {
      let data: unknown;
      if (dataset === 'accounts') data = await readBusinessAccounts(page,pageSize);
      else {
        const start = query.get('start') ?? '', end = query.get('end') ?? '';
        const source = await readOperatingDashboard(original('/api/admin/operating-dashboard',{source:'all',start,end,finance:'1'}));
        if (!source.ok) return reply({error:'经营总览暂不可用，未以零代替',code:'BUSINESS_SOURCE_UNAVAILABLE'},source.status);
        data = await source.json();
      }
      const finalAccess = await authorize();
      if (finalAccess.response || finalAccess.actor?.userId !== access.actor?.userId) return reply({error:'权限已经变更',code:'BUSINESS_AUTHORITY_CHANGED'},403);
      return reply({schemaVersion:BUSINESS_DATA_SCHEMA,dataset,generatedAt:new Date().toISOString(),writePerformed:false,
        ...(dataset === 'accounts' ? {lifecycleComplete:true} : {}), data});
    }
    if (kind === 'wallet' || dataset === VIDEO_AUDIT_DATASET) {
      const userId = query.get('userId') ?? '', before = query.get('before') ?? new Date().toISOString();
      const creditOffset = integer(query.get('creditOffset'), 0, 10000), cashOffset = integer(query.get('cashOffset'), 0, 10000);
      if (!uuid.test(userId) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(before) || !Number.isFinite(Date.parse(before)) || !Number.isFinite(creditOffset) || !Number.isFinite(cashOffset)) return reply({ error: '请选择有效会员和分页位置', code: 'BUSINESS_QUERY_INVALID' }, 400);
      const targetResponse = await readMembers(original('/api/admin/users', { user_id: userId, page: '1', pageSize: '2' }));
      if (!targetResponse.ok) return reply({ error: '账号权限核对暂不可用', code: 'BUSINESS_SOURCE_UNAVAILABLE' }, 503);
      const target = (await targetResponse.json()).users;
      if (!Array.isArray(target) || target.length !== 1 || target[0].id !== userId || target[0].accountKind !== 'normal' || (target[0].role === 'admin' && userId !== access.actor?.userId)) return reply({ error: '当前授权范围不包含这个钱包', code: 'BUSINESS_WALLET_SCOPE_DENIED' }, 403);
      if(dataset===VIDEO_AUDIT_DATASET){
        const taskId=query.get('taskId')??'';
        if(!validAuditTask(taskId))return reply({code:'BUSINESS_QUERY_INVALID'},400);
        if(!['user','member','student','admin'].includes(target[0].role)||target[0].status==='deleted')
          return reply({code:'BUSINESS_VIDEO_SCOPE_DENIED'},403);
        const data=await readBusinessVideoAudit(userId,taskId);
        const after=await authorize();
        if(after.response||after.actor?.userId!==access.actor?.userId)return reply({code:'BUSINESS_AUTHORITY_CHANGED'},403);
        if(!data)return reply({code:'BUSINESS_VIDEO_NOT_IN_SCOPE',error:'未取得此账户下的原任务'},422);
        return reply({schemaVersion:BUSINESS_DATA_SCHEMA,dataset,generatedAt:new Date().toISOString(),writePerformed:false,data});
      }
      context = { userId, userName: target[0].name, administrator: target[0].role === 'admin' };
      response = await readWallet(original('/api/admin/user-transactions', { view: 'wallet', userId, type: 'all', pageSize: String(pageSize), before, creditOffset: String(creditOffset), cashOffset: String(cashOffset) }));
    } else if (kind === 'billing') {
      const start = query.get('start'), end = query.get('end'), startAt = beijingDateBoundary(start), endAt = beijingDateBoundary(end, true);
      if (!startAt || !endAt || startAt >= endAt || Date.parse(endAt) - Date.parse(startAt) > 367 * 86400000) return reply({ error: '请选择有效的起止日期，单次最多一年', code: 'BUSINESS_QUERY_INVALID' }, 400);
      response = await readBilling(original('/api/admin/revenue', { period: 'detail', start_date: start!, end_date: end!, page: String(page), page_size: String(pageSize) }));
    } else if (kind === 'members') response = await readMembers(original('/api/admin/users', params));
    else response = await readOrders(original('/api/admin/payment-orders', params));
    if (!response.ok) return reply({ error: '来源数据尚未取得完整结果，本次未按零处理', code: 'BUSINESS_SOURCE_UNAVAILABLE' }, response.status === 401 || response.status === 403 ? response.status : 503);
    const raw = await response.json(), list = kind === 'members' ? raw.users : kind === 'wallet' ? raw.data?.transactions : kind === 'billing' ? raw.records : raw.orders;
    if (!Array.isArray(list) || list.length > pageSize || list.some(r => !r || typeof r.id !== 'string')) return reply({ error: '来源记录不完整，暂不能交付', code: 'BUSINESS_SOURCE_INVALID' }, 503);
    const rows = list.map(row => projectBusinessRow(kind, row, context));
    if (kind === 'wallet') await attachHistoricalBilling(rows,context.userId!);
    const finalAccess = await authorize(); if (finalAccess.response || finalAccess.actor?.userId !== access.actor?.userId) return reply({ error: '权限已经变更，本次结果不再交付', code: 'BUSINESS_AUTHORITY_CHANGED' }, 403);
    const data = kind === 'members' ? { users: rows, totalCount: raw.totalCount }
      : kind === 'wallet' ? { success: true, data: { transactions: rows, next: raw.data.next ?? null } }
      : kind === 'billing' ? { records: rows, totalCount: raw.totalCount }
      : { orders: rows, total: raw.total };
    return reply({ schemaVersion: BUSINESS_DATA_SCHEMA, dataset: kind, generatedAt: new Date().toISOString(), timezone: 'Asia/Shanghai', writePerformed: false, scope: kind === 'wallet' ? '普通会员及当前授权网站管理员的钱包，不含其他管理员钱包' : '已授权最高管理员只读；会员与内部使用按记录身份区分', boundaries: BUSINESS_DATA_STANDARD.boundaries, data });
  } catch {
    return reply({ error: '经营数据暂时不可用，请从原记录续查', code: 'BUSINESS_SOURCE_UNAVAILABLE' }, 503);
  }
}
