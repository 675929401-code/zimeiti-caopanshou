import { BUSINESS_DATA_STANDARD } from './business-data-standard';
type Row = Record<string, unknown>;
const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
const money = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const total = (rows: Row[], key: string) => rows.some(r => n(r[key]) === null) ? null : money(rows.reduce((s,r) => s + n(r[key])!,0));
const member = (r: Row) => ['student','user','member'].includes(String(r.role));
const live = (r: Row) => !['deleted','retired_fixture'].includes(String(r.status));
const safeName = (v: unknown) => typeof v==='string'&&v.trim()&&!/sk-[A-Za-z0-9_-]{16,}|Bearer\s|-----BEGIN|[a-f0-9]{24,40}\.[A-Za-z0-9_-]{12,}/i.test(v)?v.trim().slice(0,80):'姓名待核实';
// Only identifiers intended for reconciliation, never provider payloads or URLs.
function reference(value: unknown) {
 const id = typeof value==='string' ? value.trim() : '';
 return id && /^[a-zA-Z0-9_./:@+-]{1,150}$/.test(id) && !/(:\/\/|^(?:sk-|sk_|Bearer|eyJ)|@|-----)/i.test(id) ? id : null;
}
function serviceName(r: Row) {
 const type=String(r.recordType);
 return Object.hasOwn(BUSINESS_DATA_STANDARD.services,type)
   ? BUSINESS_DATA_STANDARD.services[type as keyof typeof BUSINESS_DATA_STANDARD.services] : '其他服务（类型待核实）';
}
export function buildManagementSummary(accounts: Row[], billing: Row[], orders: Row[], start: string, end: string, actorId: string) {
 const from = Date.parse(start+'T00:00:00+08:00'), to = Date.parse(end+'T23:59:59.999+08:00')+1;
 if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to||to-from>367*86400000)throw Error('MANAGEMENT_RANGE_INVALID');
 const within=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)>=from&&Date.parse(v)<to;
 for(const list of [accounts,billing,orders])if(list.some(r=>typeof r.id!=='string')||new Set(list.map(r=>r.id)).size!==list.length)throw Error('MANAGEMENT_SOURCE_INVALID');
 const real=accounts.filter(a=>a.accountKind==='normal'),byId=new Map(real.map(a=>[a.id,a]));
 const owned=(id:unknown,scope:string)=>{const a=byId.get(id);return !!a&&(scope==='members'?member(a):scope==='self'?a.id===actorId:a.role==='admin'&&a.id!==actorId);};
 const allPaid=orders.filter(o=>['paid','refunded'].includes(String(o.status)));
 if(allPaid.some(o=>n(o.amount)===null||n(o.amount)!<0))throw Error('MANAGEMENT_ORDER_INVALID');
 const validTime=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const unclassifiedOrders=allPaid.filter(o=>!byId.has(o.user_id)).length;
 const periodBilling=billing.filter(b=>within(b.createdAt));
 const unclassifiedBilling=periodBilling.filter(r=>!byId.has(r.userId)||typeof r.isAdmin!=='boolean').length;
 function billingScope(r: Row) {
  if(!byId.has(r.userId)||typeof r.isAdmin!=='boolean')return null;
  return !r.isAdmin?'members' as const:r.userId===actorId?'self' as const:'administrators' as const;
 }
 const billed=(r:Row,scope:string)=>billingScope(r)===scope;
 const details=periodBilling.map(r=>{
  const owner=byId.get(r.userId),cost=n(r.costPrice),sale=n(r.sellingPrice);
  return {id:reference(r.id),scope:billingScope(r),memberId:owner?String(r.userId):null,
   name:safeName(owner?.name),createdAt:String(r.createdAt),service:serviceName(r),
   taskId:reference(r.taskId),modelId:reference(r.modelId),exempt:r.billingExempt===true,
   credits:n(r.creditsCharged),cash:n(r.cashCharged),sale:sale!==null&&sale>=0?sale:null,
   cost:cost!==null&&cost>0?cost:null};
 }).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
 function metrics(scope:string){
  const people=real.filter(a=>owned(a.id,scope)),current=people.filter(live),b=periodBilling.filter(r=>billed(r,scope)),paid=allPaid.filter(o=>owned(o.user_id,scope)),recent=paid.filter(o=>within(o.paid_at));
  const unknownPaymentDates=paid.filter(o=>!validTime(o.paid_at)).length;
  const allRefunds=orders.filter(o=>owned(o.user_id,scope)&&o.status==='refunded');
  const unknownRefundDates=allRefunds.filter(o=>!validTime(o.refunded_at)).length;
  const refunds=allRefunds.filter(o=>within(o.refunded_at));
  const missingRefunds=refunds.filter(o=>n(o.provider_refund_amount)===null||n(o.provider_refund_amount)!<0).length;
  const refund=missingRefunds||unknownRefundDates?null:money(refunds.reduce((s,o)=>s+n(o.provider_refund_amount)!,0));
  const valid=b.filter(r=>n(r.costPrice)!>0),missingCosts=b.length-valid.length;
  const priceGaps=b.some(r=>n(r.sellingPrice)===null||n(r.sellingPrice)!<=0||r.billingExempt===true);
  const reviewReasons=[
    scope!=='members'?'内部调用只核成本':null,
    !b.length?'期间没有计费记录':null,
    missingCosts?'成本缺失':null,
    priceGaps?'售价或免计费记录待核':null,
    refunds.length||unknownRefundDates?'退款待分摊':null,
    unclassifiedBilling||unclassifiedOrders?'归属待核':null,
  ].filter((value):value is string=>value!==null);
  const sale=total(b,'sellingPrice'),cost=money(valid.reduce((s,r)=>s+n(r.costPrice)!,0));
  const unverifiedPayments=recent.filter(o=>o.settlementStatus!=='credited').length;
  return {accounts:current.length,active:current.filter(a=>a.isActive===true&&['active','trial'].includes(String(a.memberStatus))).length,credits:total(current,'credits'),cash:total(current,'cashBalance'),
   lifetimeRecharge:money(paid.reduce((s,o)=>s+n(o.amount)!,0)),periodRecharge:unknownPaymentDates?null:money(recent.reduce((s,o)=>s+n(o.amount)!,0)),paidOrders:recent.length,unverifiedPayments,unknownPaymentDates,
   refundedAmount:refund,refundedOrders:refunds.length,unknownRefunds:missingRefunds,unknownRefundDates,billingRows:b.length,recordedSales:sale,knownCost:cost,costMissingRows:missingCosts,
   reviewReasons,grossProfit:reviewReasons.length?null:money(b.reduce((sum,r)=>sum+(n(r.sellingPrice)!-n(r.costPrice)!),0)),creditsUsed:total(b,'creditsCharged'),cashUsed:total(b,'cashCharged')};
 }
 const scopes={members:metrics('members'),self:metrics('self'),administrators:metrics('administrators')};
 const people=real.map(a=>{const p=allPaid.filter(o=>o.user_id===a.id),recent=p.filter(o=>within(o.paid_at)),b=periodBilling.filter(r=>r.userId===a.id);return {id:String(a.id),name:safeName(a.name),kind:member(a)?'members':a.id===actorId?'self':'administrators',role:a.role==='admin'?(a.id===actorId?'本人管理员':'其他管理员'):'普通会员',status:live(a)?a.isActive===true?'正常':'已停用':'已删除',memberStatus:BUSINESS_DATA_STANDARD.memberStates[String(a.memberStatus) as keyof typeof BUSINESS_DATA_STANDARD.memberStates]??'会员状态待核实',createdAt:typeof a.createdAt==='string'?a.createdAt:null,
  credits:n(a.credits),cash:n(a.cashBalance),lifetimeRecharge:money(p.reduce((s,o)=>s+n(o.amount)!,0)),periodRecharge:p.some(o=>!validTime(o.paid_at))?null:money(recent.reduce((s,o)=>s+n(o.amount)!,0)),creditsUsed:total(b,'creditsCharged'),cashUsed:total(b,'cashCharged'),billingRows:b.length};});
 function serviceRows(scope:string){const serviceMap=new Map<string,{name:string;rows:number;people:Set<unknown>;sale:number;cost:number;missing:number}>();
 for(const r of periodBilling.filter(r=>billed(r,scope))){const key=serviceName(r),name=key,s=serviceMap.get(key)??{name,rows:0,people:new Set(),sale:0,cost:0,missing:0};s.rows++;s.people.add(r.userId);if(n(r.sellingPrice)!==null)s.sale+=n(r.sellingPrice)!;if(n(r.costPrice)!>0)s.cost+=n(r.costPrice)!;else s.missing++;serviceMap.set(key,s);}
 return [...serviceMap.values()].sort((a,b)=>b.rows-a.rows).map(s=>({name:s.name,rows:s.rows,people:s.people.size,sales:money(s.sale),knownCost:money(s.cost),missingCostRows:s.missing}));}
 const servicesByScope={members:serviceRows('members'),self:serviceRows('self'),administrators:serviceRows('administrators')},services=servicesByScope.members;
 return {schemaVersion:'business_management_summary.v1',range:{start,end,timezone:'Asia/Shanghai'},actorId,scopes,people,services,servicesByScope,details,
  orders:orders.filter(o=>within(o.paid_at)||within(o.refunded_at)||within(o.created_at)).map(o=>({id:String(o.id),orderNo:reference(o.trade_order_id),createdAt:validTime(o.created_at)?String(o.created_at):null,paidAt:validTime(o.paid_at)?String(o.paid_at):null,refundedAt:validTime(o.refunded_at)?String(o.refunded_at):null,refund:o.status==='refunded'&&n(o.provider_refund_amount)!>=0?n(o.provider_refund_amount):null,isRefunded:o.status==='refunded',date:validTime(o.paid_at)?String(o.paid_at):validTime(o.created_at)?String(o.created_at):null,memberId:String(o.user_id),name:safeName(byId.get(o.user_id)?.name),kind:!byId.has(o.user_id)?'身份待核实':byId.get(o.user_id)?.role==='admin'?'管理员':'普通会员',amount:n(o.amount),status:BUSINESS_DATA_STANDARD.orderStates[String(o.status) as keyof typeof BUSINESS_DATA_STANDARD.orderStates]??'状态待核实',settlement:o.status==='refunded'?'退款记录待核对':o.settlementStatus==='credited'?'本站已核验入账':['paid','refunded'].includes(String(o.status))?'入账与退款待核实':'尚未入账',type:o.type==='membership'?'会员套餐购买':o.type==='cash'?'余额充值':o.type==='credits'?'积分充值':'类型待核实'})).sort((a,b)=>(b.date??'').localeCompare(a.date??'')),
  quality:{accountRows:accounts.length,billingRows:billing.length,orderRows:orders.length,unclassifiedBilling,unclassifiedOrders,excludedAccounts:accounts.length-real.length,usageAttribution:'service_billing_only',industryAttribution:'not_ready',netProfit:'not_calculated'},
  explanation:['充值是预收或套餐支付，不能直接当作本次服务利润。','计费收入与成本取原记录，不按今天的模型价格重算历史。','内部使用单列成本。普通会员有完整计费、原始成本和明确归属且退款已分摊时，才展示记录毛利。净利润还需核对渠道结算和公司开支。','服务排行只统计已登记计费记录，不能冒充完整智能体使用量或行业热度。']};
}
export type ManagementSummary=ReturnType<typeof buildManagementSummary>;
