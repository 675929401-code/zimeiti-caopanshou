import assert from 'node:assert/strict';
import { BUSINESS_DATA_SCHEMA, describeBusinessRow, projectBusinessRow, businessTime } from '../src/lib/business-data-standard';
import { historicalBillingEvidence } from '../src/lib/business-billing-evidence';
import { accountStatement } from '../src/lib/business-account-statement';
let checks = 0;
const check = (name: string, run: () => void) => { run(); checks++; console.log('通过：' + name); };
check('会员现金和积分按真实有符号变动说明，保留原始证据编号', () => {
  const b = describeBusinessRow('wallet', { id: 'c1', category: 'credits', signedAmount: -49.99, flow: 'consumption', description: '图片生成费用', createdAt: '2026-12-31T18:00:00Z' }, { userId: 'u1', userName: '会员甲', administrator: false });
  assert.match(b.summary, /会员甲扣除49.99积分.*图片生成费用/); assert.equal(b.changes.cash, null); assert.equal(b.changes.credits, -49.99); assert.equal(b.audience, 'member'); assert.equal(b.evidence.recordId, 'c1'); assert.match(b.occurredAtLabel, /2027-01-01 02:00:00/);
});
check('内部使用不是会员经营收入；缺失成本不能确认毛利', () => {
  const b = describeBusinessRow('billing', { id: 'b1', userName: '管理员甲', isAdmin: true, recordType: 'video', sellingPrice: 10, costPrice: 0 });
  assert.match(b.summary, /内部登记计费.*不计入对外营业收入/); assert.equal(b.audience, 'internal'); assert.equal(b.needsReview.length, 1); assert.equal(b.changes.cash, null);
});
check('支付状态不冒充到账，未知金额不填零', () => {
  const b = describeBusinessRow('orders', { id: 'o1', status: 'paid', amount: null, settlementStatus: 'reconciliation_required' });
  assert.match(b.summary, /待核实/); assert.equal(b.needsReview.length, 1); assert.equal(b.audience, 'unknown');
});
check('对外白名单隔离秘密、联系方式、任意配置和原始元数据', () => {
  const row = projectBusinessRow('members', { id: 'm1', name: '会员甲', role: 'user', memberStatus: 'active', credits: 2, cashBalance: 3, phone: 'private', email: 'private', password_hash: 'private', apiKey: 'private', system_prompt: 'private', metadata: { token: 'private' } });
  assert.equal(row.business.schemaVersion, BUSINESS_DATA_SCHEMA); for (const key of ['phone','email','password_hash','apiKey','system_prompt','metadata']) assert.equal(key in row, false);
  const wallet = projectBusinessRow('wallet', { id: 'w1', category: 'cash', signedAmount: 2, flow: 'refund', description: '疑似密钥 sk-' + 'x'.repeat(25) }); assert.equal(wallet.description, '退款返还');
});
check('经营接口按原型号交付计费明细，只传可核对编号', () => {
  const source = { id: 'b2', recordType: 'video', modelId: 'vendor/video-v2.1:hd', taskId: 'task_12', costPrice: 1.25, sellingPrice: 2, isAdmin: false, modelKey: 'private', metadata: { raw: 'private' } };
  const row = projectBusinessRow('billing', source);
  assert.equal(row.modelId, source.modelId); assert.equal(row.taskId, source.taskId);
  assert.equal(row.costPrice, 1.25); assert.equal(row.sellingPrice, 2);
  assert.equal('modelKey' in row, false); assert.equal('metadata' in row, false);
  for (const modelId of [null, 3, '', 'x'.repeat(129), 'https://example.invalid/model', 'sk-' + 'x'.repeat(20), 'sk_private', 'Bearer-abc', 'eyJabc.def.ghi', 'a@b', 'x\n', 'x?key=bad']) {
    assert.equal(projectBusinessRow('billing', { ...source, modelId }).modelId, null);
  }
  assert.equal(projectBusinessRow('billing', { id: 'b3' }).modelId, null);
});
check('订单明细保留套餐、积分充值、现金充值的区别，未知类型不冒充充值', () => {
  for (const [type, label] of [['membership','会员套餐'],['credits','积分充值'],['cash','现金充值']]) {
    const row = projectBusinessRow('orders', { id: 'o2', type, status: 'paid', amount: 9, settlementStatus: 'credited', metadata: {} });
    assert.equal(row.type, type); assert.ok(row.business.summary.includes(label)); assert.equal('metadata' in row, false);
  }
  for (const type of [null, 'constructor', 'new-product', { value: 'cash' }]) {
    const row = projectBusinessRow('orders', { id: 'o3', type });
    assert.equal(row.type, null); assert.match(row.business.summary, /类型待核实/);
  }
});
check('无效时间、状态、单位和空金额均明确待核实', () => {
  const b = describeBusinessRow('wallet', { id: 'w2', category: 'unknown', signedAmount: null, flow: 'unknown' }); assert.match(b.summary, /待核实/); assert.equal(b.needsReview.length, 2); assert.equal(businessTime('').raw, null);
});
check('历史计价只用原笔快照，修改今天价格后昨天扣费依据与毛利不变', () => {
  const snapshot={schemaVersion:'llm_public_model_price.v1',modelName:'历史模型',inputCostPerMillion:2,outputCostPerMillion:8,cachedCostPerMillion:1,profitMargin:30,creditsPerYuan:100,tokenRoundingUnit:1000,tokenRoundingMin:0,tokenRoundingMax:2000,tokenRoundingEnabled:true,apiKey:'private'};
  const metadata={price_snapshot:structuredClone(snapshot),agent_name:'文案助理',actual_cost_rmb:2,sell_price_rmb:3,prompt_tokens:1234,wallet_operation_id:'123',secret:'private'};
  const before=historicalBillingEvidence(metadata,'2026-12-31T12:00:00Z');snapshot.profitMargin=80;snapshot.inputCostPerMillion=99;
  const after=historicalBillingEvidence(metadata,'2026-12-31T12:00:00Z');assert.deepEqual(after,before);assert.equal(after.pricing?.profitMargin,30);assert.equal(after.recordedGrossProfitRmb,1);assert.equal(after.agentName,'文案助理');assert.equal(JSON.stringify(after).includes('private'),false);
  assert.equal(historicalBillingEvidence({actual_cost_rmb:0,sell_price_rmb:2},'').recordedGrossProfitRmb,null);
  assert.equal(historicalBillingEvidence({price_snapshot:{schemaVersion:'unsupported',profitMargin:10}},'').status,'incomplete_snapshot');
});
check('个人累计与近期分开，积分和现金同一调用只计一次，退款不能被漏算后宣称毛利完整', () => {
  const evidence=historicalBillingEvidence({agent_name:'文案助理',wallet_operation_id:'77',actual_cost_rmb:1,sell_price_rmb:2},'2026-12-31T00:00:00Z');
  const rows=[{id:'a',category:'credits',signedAmount:-20,flow:'consumption',createdAt:'2026-12-31T00:00:00Z',billingEvidence:evidence},{id:'b',category:'cash',signedAmount:-1,flow:'consumption',createdAt:'2026-12-31T00:00:00Z',billingEvidence:evidence},{id:'old',category:'cash',signedAmount:100,flow:'recharge',createdAt:'2026-11-01T00:00:00Z'}];
  const statement=accountStatement(rows,[{id:'order1',user_id:'u',status:'paid',amount:100,paid_at:'2026-11-01',settlementStatus:'credited'}],'2026-12-01','2026-12-31','u');
  assert.equal(statement.lifetime.cashAdded,100);assert.equal(statement.period.cashAdded,0);assert.equal(statement.agents[0].settledCalls,1);assert.equal(statement.agents[0].recordedGrossProfitRmb,1);assert.equal(statement.period.payments.markedPaidRmb,0);
  const refund={id:'r',category:'cash',signedAmount:1,flow:'refund',createdAt:'2026-12-31T01:00:00Z'},returned=accountStatement([...rows,refund],[],'2026-12-01','2026-12-31','u');assert.equal(returned.agents[0].recordedGrossProfitRmb,null);assert.equal(returned.period.cashReturned,1);assert.equal(returned.period.netCashConsumed,0);
});
check('套餐购买与余额充值分列，退款按退款日期统计，重复原单拒绝计入',()=>{
  const membership={id:'m',user_id:'u',type:'membership',status:'paid',amount:99,paid_at:'2026-12-02',settlementStatus:'credited'},refunded={id:'r',user_id:'u',type:'cash',status:'refunded',amount:50,paid_at:'2026-11-01',refunded_at:'2026-12-03',provider_refund_amount:50};
  const statement=accountStatement([],[membership,refunded],'2026-12-01','2026-12-31','u');assert.equal(statement.lifetime.payments.markedPaidRmb,149);assert.equal(statement.period.payments.membershipPurchaseRmb,99);assert.equal(statement.period.payments.balanceRechargeOrderRmb,0);assert.equal(statement.period.payments.refundRmb,50);
  assert.throws(()=>accountStatement([],[membership,membership],'2026-12-01','2026-12-31','u'),/DUPLICATE/);
  assert.equal(describeBusinessRow('members',{id:'u',role:'student'}).audience,'member');
});
console.log(JSON.stringify({ checks, networkRequests: 0, businessWrites: 0 }));
