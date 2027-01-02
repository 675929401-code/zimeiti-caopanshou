import { VIDEO_AUDIT_DATASET } from './business-video-audit';
/** Canonical, read-only business meaning shared by admin UI, exports and Feishu.
 * Stable keys remain machine identifiers. These labels never grant authority.
 */
export const BUSINESS_DATA_SCHEMA = 'business-data.v1' as const;
export const BUSINESS_DATA_STANDARD = {
  schemaVersion: BUSINESS_DATA_SCHEMA,
  timezone: 'Asia/Shanghai',
  datasets: ['accounts','account-summary','overview','members','wallet','billing','orders',VIDEO_AUDIT_DATASET],
  historyPricing: '消费保留原始价格快照、模型、用量和扣费；新价格只影响后续请求。缺失历史依据时待核实，不能按当前价格倒算。',
  flows: { recharge: '充值到账', consumption: '服务使用扣费', refund: '退款返还', benefit: '会员权益或赠送', adjustment: '管理员调整' },
  services: { text: '文案服务', chat: '智能对话', deep_thinking: '深度思考', extract: '内容提取', image: '图片生成', video: '视频生成', voice: '语音服务', audio: '语音服务' },
  orderTypes: { membership: '会员套餐', credits: '积分充值', cash: '现金充值' },
  orderStates: { pending: '待支付', paid: '已支付', refunded: '已退款', failed: '支付失败', expired: '订单已过期' },
  memberStates: { active: '会员已生效', inactive: '会员未生效', expired: '会员已到期' },
  accountStates: { active: '正常', inactive: '未激活', suspended: '已停用', frozen: '已冻结', deleted: '已删除' },
  settlementStates: { credited: '本站已核验到账', reconciliation_required: '本站入账待核对', unavailable: '入账核验暂不可用' },
  units: { credits: '积分', cash: '人民币元（平台现金）', cost: '人民币元' },
  boundaries: [
    '积分与人民币分别统计，不能相加；平台现金余额不等于银行余额。',
    '会员经营与管理员内部使用分别统计；充值到账不等于服务消费收入。',
    '余额为读取时快照；历史发生额按实际发生时间统计。',
    '成本为零或缺失时，完整成本与毛利待核实；毛利不等于公司净利润。',
    '本站支付反馈是核对依据之一，不代表已完成支付渠道或银行对账。',
    '数据不可用使用待核实，不能用零代替；计费次数不能代替产品活跃度。',
  ],
} as const;

export type BusinessDataset = 'members' | 'wallet' | 'billing' | 'orders';
export type BusinessMeaning = {
  schemaVersion: typeof BUSINESS_DATA_SCHEMA;
  summary: string;
  person: string;
  audience: 'member' | 'internal' | 'unknown';
  audienceLabel: string;
  occurredAt: string | null;
  occurredAtLabel: string;
  statusLabel: string;
  reason: string;
  changes: { credits: number | null; cash: number | null };
  evidence: { recordId: string; userId: string | null };
  needsReview: string[];
};
type Row = Record<string, unknown>;
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const numeric = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const amount = (v: number | null) => v == null ? '待核实' : v.toFixed(2);
const personText = (v: unknown) => { const name = text(v); return name && !/sk-[A-Za-z0-9_-]{16,}|Bearer\s|-----BEGIN|[a-f0-9]{24,40}\.[A-Za-z0-9_-]{12,}/i.test(name) ? name.slice(0, 80) : '姓名待核实'; };
const label = (dict: Record<string, string>, v: unknown, fallback: string) => dict[text(v)] ?? fallback;
// Reconciliation identifiers only. Never include provider credentials or raw model configuration.
function publicModelId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-z0-9._:/-]{1,128}$/i.test(value)) return null;
  return /:\/\/|^(?:sk[-_]|Bearer|eyJ)|-----|[a-f0-9]{24,40}\.[a-z0-9_-]{12,}/i.test(value) ? null : value;
}
function orderType(value: unknown): keyof typeof BUSINESS_DATA_STANDARD.orderTypes | null {
  return typeof value === 'string' && Object.hasOwn(BUSINESS_DATA_STANDARD.orderTypes, value)
    ? value as keyof typeof BUSINESS_DATA_STANDARD.orderTypes : null;
}
export function businessTime(value: unknown) {
  const raw = text(value), time = Date.parse(raw);
  return Number.isFinite(time) ? { raw, label: new Date(time + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ') + '（北京时间）' } : { raw: null, label: '时间待核实' };
}
export function businessDescription(value: unknown, fallback: string) {
  const v = text(value).replace(/[\x00-\x1f]/g, ' ');
  return /[\u4e00-\u9fff]/.test(v) && !/sk-[A-Za-z0-9_-]{16,}|Bearer\s|-----BEGIN|[a-f0-9]{24,40}\.[A-Za-z0-9_-]{12,}/i.test(v) ? v.slice(0, 180) : fallback;
}

export function describeBusinessRow(dataset: BusinessDataset, row: Row, context: { userId?: string; userName?: string; administrator?: boolean } = {}): BusinessMeaning {
  const person = personText(row.name ?? row.userName ?? row.memberName ?? context.userName);
  const internal = typeof row.isAdmin === 'boolean' ? row.isAdmin : row.role === 'admin' || context.administrator === true;
  const knownAudience = internal || ['user','student','member'].includes(String(row.role)) || context.administrator === false || row.isAdmin === false;
  const audience = internal ? 'internal' : knownAudience ? 'member' : 'unknown';
  const time = businessTime(row.createdAt ?? row.created_at);
  const result: BusinessMeaning = {
    schemaVersion: BUSINESS_DATA_SCHEMA, summary: '', person, audience,
    audienceLabel: internal ? '管理员内部使用' : audience === 'member' ? '普通会员使用' : '使用者身份待核实',
    occurredAt: time.raw, occurredAtLabel: time.label, statusLabel: '', reason: '',
    changes: { credits: null, cash: null },
    evidence: { recordId: text(row.id), userId: text(row.userId ?? row.user_id ?? context.userId) || (dataset === 'members' ? text(row.id) : null) },
    needsReview: [],
  };
  if (dataset === 'members') {
    result.statusLabel = label(BUSINESS_DATA_STANDARD.memberStates, row.memberStatus, '会员状态待核实');
    const account = label(BUSINESS_DATA_STANDARD.accountStates, row.status, '账号状态待核实');
    result.reason = '读取时的账号与余额快照，不是历史周末余额';
    result.summary = `${person}｜${result.statusLabel}｜账号${account}｜${amount(numeric(row.credits))}积分，平台现金${amount(numeric(row.cashBalance))}元`;
    return result;
  }
  if (dataset === 'wallet') {
    const change = numeric(row.signedAmount), wallet = text(row.category);
    const flow = label(BUSINESS_DATA_STANDARD.flows, row.flow, '变动用途待核实');
    result.reason = businessDescription(row.description, flow);
    result.statusLabel = '已记录的钱包变动';
    if (wallet === 'credits') result.changes.credits = change;
    else if (wallet === 'cash') result.changes.cash = change;
    else result.needsReview.push('钱包类型尚未核实');
    if (change == null) result.needsReview.push('变动金额尚未核实');
    result.summary = `${person}${change == null ? '变动' : change < 0 ? '扣除' : change > 0 ? '增加' : '变动'}${amount(change == null ? null : Math.abs(change))}${wallet === 'credits' ? '积分' : wallet === 'cash' ? '元平台现金' : '（单位待核实）'}｜${result.reason}`;
    return result;
  }
  if (dataset === 'billing') {
    result.reason = label(BUSINESS_DATA_STANDARD.services, row.recordType, '内容生成服务（类型待核实）');
    const cost = numeric(row.costPrice), selling = numeric(row.sellingPrice);
    if (cost == null || cost <= 0) result.needsReview.push('成本为零或缺失，完整成本与毛利待核实');
    if (selling == null) result.needsReview.push('计费金额待核实');
    result.statusLabel = internal ? '内部登记计费，不计入对外营业收入' : audience === 'member' ? '会员登记计费' : '计费归属待核实';
    result.summary = `${person}｜${result.reason}｜${result.statusLabel}${amount(selling)}元`;
    // Billing figures are not a second wallet movement; do not populate changes.
    return result;
  }
  const paidTime = businessTime(row.paid_at);
  result.occurredAt = paidTime.raw; result.occurredAtLabel = paidTime.raw ? paidTime.label : '未支付或支付时间待核实';
  result.statusLabel = label(BUSINESS_DATA_STANDARD.orderStates, row.status, '订单状态待核实');
  result.reason = label(BUSINESS_DATA_STANDARD.settlementStates, row.settlementStatus, '尚未取得入账核验结果');
  if (row.status === 'paid' && row.settlementStatus !== 'credited') result.needsReview.push('支付状态不代表钱包已完成入账，需要核对原单');
  const kind = orderType(row.type);
  result.summary = `${person}｜${kind ? BUSINESS_DATA_STANDARD.orderTypes[kind] : '订单类型待核实'}｜${result.statusLabel}${amount(numeric(typeof row.amount === 'string' && row.amount.trim() ? Number(row.amount) : row.amount))}元｜${result.reason}`;
  return result;
}

const allowed: Record<BusinessDataset, readonly string[]> = {
  members: ['id','name','role','accountKind','status','memberStatus','isActive','credits','cashBalance','createdAt','lastActive'],
  wallet: ['id','category','signedAmount','flow','description','balanceAfter','createdAt'],
  billing: ['id','userId','userName','isAdmin','recordType','createdAt','taskId','costPrice','sellingPrice','creditsCharged','cashCharged','billingExempt'],
  orders: ['id','user_id','memberName','trade_order_id','status','amount','payment_provider','paid_at','refunded_at','provider_refund_amount','provider_transaction_id','provider_paid_amount','provider_confirmed_at','settlementStatus'],
};
export function projectBusinessRow(dataset: BusinessDataset, raw: Row, context: Parameters<typeof describeBusinessRow>[2] = {}): Row & { business: BusinessMeaning } {
  const row: Row = Object.fromEntries(allowed[dataset].filter(k => Object.hasOwn(raw, k)).map(k => [k, raw[k]]));
  for (const key of ['name','userName','memberName']) if (Object.hasOwn(row,key)) row[key] = personText(row[key]);
  if (dataset === 'billing') row.modelId = publicModelId(raw.modelId);
  if (dataset === 'orders') row.type = orderType(raw.type);
  if (dataset === 'members') { const flag = (raw.accountFlags as { isFixture?: unknown } | undefined)?.isFixture; row.accountFlags = typeof flag === 'boolean' ? { isFixture: flag } : {}; }
  if (dataset === 'wallet') row.description = businessDescription(row.description, label(BUSINESS_DATA_STANDARD.flows, row.flow, '变动用途待核实'));
  return { ...row, business: describeBusinessRow(dataset, row, context) };
}
