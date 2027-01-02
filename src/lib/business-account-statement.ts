import { historicalBillingEvidence } from './business-billing-evidence';
type Row = Record<string, unknown>;
const money = (v: number) => Math.round(v * 100) / 100;
/** Input is the complete normalized wallet history, not a preview of the last 20 rows. */
export function accountStatement(rows: Row[], orders: Row[], start: string, end: string, userId: string) {
  const from=Date.parse(start+'T00:00:00+08:00'), to=Date.parse(end+'T23:59:59.999+08:00')+1;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from>=to) throw Error('BUSINESS_STATEMENT_RANGE_INVALID');
  const orderKeys=new Set<string>();for(const order of orders){if(typeof order.id!=='string'||orderKeys.has(order.id))throw Error('BUSINESS_STATEMENT_DUPLICATE');orderKeys.add(order.id);}
  const within=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)>=from&&Date.parse(v)<to;
  const lifetime={creditsConsumed:0,cashConsumed:0,creditsAdded:0,cashAdded:0,creditsReturned:0,cashReturned:0,creditsBenefits:0,cashBenefits:0,creditsAdjustments:0,cashAdjustments:0},period={...lifetime};
  const agents=new Map<string,{agentName:string;settledCalls:number;linkedCredits:number;linkedCash:number;recordedCostRmb:number;recordedSaleRmb:number;costMissingCalls:number}>();
  const operations=new Map<string,{name:string;credits:number;cash:number;evidence:ReturnType<typeof historicalBillingEvidence>}>();
  const sourceKeys=new Set<string>();
  let unlinkedConsumptionRows=0,undatedRows=0,refundRows=0;
  for(const row of rows){
    if(!['credits','cash'].includes(String(row.category))||typeof row.signedAmount!=='number'||!Number.isFinite(row.signedAmount))throw Error('BUSINESS_STATEMENT_INVALID');
    const sourceKey=row.category+':'+String(row.id);if(typeof row.id!=='string'||sourceKeys.has(sourceKey))throw Error('BUSINESS_STATEMENT_DUPLICATE');sourceKeys.add(sourceKey);
    const recent=within(row.createdAt),wallet=row.category==='credits'?'credits':'cash',value=row.signedAmount;
    const key=value<0&&row.flow==='consumption'?wallet+'Consumed':value>0&&row.flow==='recharge'?wallet+'Added':value>0&&row.flow==='refund'?wallet+'Returned':value>0&&row.flow==='benefit'?wallet+'Benefits':row.flow==='adjustment'?wallet+'Adjustments':null;
    const delta=row.flow==='adjustment'?value:Math.abs(value);
    if(key){lifetime[key as keyof typeof lifetime]+=delta;if(recent)period[key as keyof typeof period]+=delta;}
    if(!Number.isFinite(Date.parse(String(row.createdAt??''))))undatedRows++;
    if(recent&&row.flow==='refund')refundRows++;
    if(!recent||row.flow!=='consumption'||value>=0)continue;
    const e=row.billingEvidence as ReturnType<typeof historicalBillingEvidence>|undefined;
    if(!e?.walletOperation){unlinkedConsumptionRows++;continue;}
    const existing=operations.get(e.walletOperation),name=e.agentName??'智能体名称未记录';
    if(existing&&existing.name!==name)throw Error('BUSINESS_AGENT_ATTRIBUTION_CONFLICT');
    const o=existing??{name,credits:0,cash:0,evidence:e};o[wallet]+=Math.abs(value);operations.set(e.walletOperation,o);
  }
  for(const o of operations.values()){
    const a=agents.get(o.name)??{agentName:o.name,settledCalls:0,linkedCredits:0,linkedCash:0,recordedCostRmb:0,recordedSaleRmb:0,costMissingCalls:0};
    a.settledCalls++;a.linkedCredits+=o.credits;a.linkedCash+=o.cash;
    if(o.evidence.recordedCostRmb===null||o.evidence.recordedSaleRmb===null)a.costMissingCalls++;
    else{a.recordedCostRmb+=o.evidence.recordedCostRmb;a.recordedSaleRmb+=o.evidence.recordedSaleRmb;}
    agents.set(o.name,a);
  }
  const payment=(recent:boolean)=>{
    const owned=orders.filter(o=>o.user_id===userId);
    const relevant=owned.filter(o=>['paid','refunded'].includes(String(o.status))&&(!recent||within(o.paid_at)));
    if(relevant.some(o=>o.amount==null||o.amount===''||!Number.isFinite(Number(o.amount))||Number(o.amount)<0))throw Error('BUSINESS_STATEMENT_PAYMENT_INVALID');
    const credited=relevant.filter(o=>o.settlementStatus==='credited'),refunds=owned.filter(o=>o.status==='refunded'&&(!recent||within(o.refunded_at)));
    const amount=(items:Row[])=>money(items.reduce((s,o)=>s+Number(o.amount),0));
    const unknownRefunds=refunds.filter(o=>o.provider_refund_amount==null||o.provider_refund_amount===''||!Number.isFinite(Number(o.provider_refund_amount))||Number(o.provider_refund_amount)<0).length;
    return {paidOrders:relevant.length,markedPaidRmb:amount(relevant),creditedOrders:credited.length,websiteVerifiedCreditedRmb:amount(credited),settlementPendingOrders:relevant.length-credited.length,
      membershipPurchaseRmb:amount(relevant.filter(o=>o.type==='membership')),balanceRechargeOrderRmb:amount(relevant.filter(o=>o.type!=='membership')),
      refundedOrders:refunds.length,refundRmb:unknownRefunds?null:money(refunds.reduce((s,o)=>s+Number(o.provider_refund_amount),0)),unknownRefunds};
  };
  for(const totals of [lifetime,period])for(const key of Object.keys(totals) as (keyof typeof totals)[])totals[key]=money(totals[key]);
  const net=(totals:typeof lifetime)=>({netCreditsConsumed:money(totals.creditsConsumed-totals.creditsReturned),netCashConsumed:money(totals.cashConsumed-totals.cashReturned)});
  return {schemaVersion:'business_account_statement.v1',range:{start,end},userId,lifetime:{...lifetime,...net(lifetime),payments:payment(false)},period:{...period,...net(period),payments:payment(true)},
    agents:[...agents.values()].sort((a,b)=>b.settledCalls-a.settledCalls).map(a=>({...a,recordedGrossProfitRmb:a.costMissingCalls||refundRows||undatedRows?null:money(a.recordedSaleRmb-a.recordedCostRmb)})),
    unlinkedConsumptionRows,undatedRows,refundRows,
    explanation:`本期账本退款返还${period.creditsReturned.toFixed(2)}积分、${period.cashReturned.toFixed(2)}元平台现金；账本净消耗${net(period).netCreditsConsumed.toFixed(2)}积分、${net(period).netCashConsumed.toFixed(2)}元。充值订单、平台现金和积分分别统计；会员套餐购买与余额充值分别列明。权益赠送和管理员调整不当作外部充值实收。智能体排行统计可关联钱包操作的已扣费调用，不代表全部使用次数。退款未分摊时毛利待核实；记录毛利未扣公司运营支出及税费，不能视为净利润。`};
}
