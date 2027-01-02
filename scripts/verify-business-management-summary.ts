import assert from 'node:assert/strict';
import {buildManagementSummary} from '../src/lib/business-management-summary';
const users=[{id:'u',name:'会员甲',role:'student',accountKind:'normal',status:'active',memberStatus:'active',isActive:true,credits:200,cashBalance:50},{id:'admin',name:'Ethan',role:'admin',accountKind:'normal',isActive:true,credits:100,cashBalance:5},{id:'fixture',name:'演示用户',role:'student',accountKind:'fixture',credits:9999,cashBalance:9999}];
const at='2026-12-31T00:00:00Z',bill={id:'b',userId:'u',isAdmin:false,createdAt:at,recordType:'image',sellingPrice:20,costPrice:8,creditsCharged:10,cashCharged:2};
const order={id:'o',user_id:'u',type:'cash',status:'paid',amount:100,paid_at:at,settlementStatus:'credited'};
const build=(billing=[bill],orders:Record<string,unknown>[]=[order],accounts:Record<string,unknown>[]=users)=>buildManagementSummary(accounts,billing,orders,'2026-12-01','2026-12-31','admin');
const r=build();assert.equal(r.scopes.members.accounts,1);assert.equal(r.scopes.members.cash,50);assert.equal(r.scopes.members.periodRecharge,100);assert.equal(r.scopes.members.recordedSales,20);assert.equal(r.scopes.members.knownCost,8);assert.equal(r.scopes.members.grossProfit,12);assert.notEqual(r.scopes.members.grossProfit,100-8);assert.equal(r.quality.excludedAccounts,1);assert.equal(r.people.find(x=>x.id==='admin')?.name,'Ethan');
assert.equal(build([{...bill,costPrice:0}]).scopes.members.grossProfit,null);assert.equal(build([{...bill,userId:'gone'}]).scopes.members.grossProfit,null);
const refund={id:'r',user_id:'u',status:'refunded',amount:30,paid_at:'2026-11-01T00:00:00Z',refunded_at:at,provider_refund_amount:30};const returned=build([bill],[order,refund]);assert.equal(returned.scopes.members.periodRecharge,100);assert.equal(returned.scopes.members.lifetimeRecharge,130);assert.equal(returned.scopes.members.refundedAmount,30);assert.equal(returned.scopes.members.grossProfit,null);
const internal=build([{...bill,userId:'admin',isAdmin:true}]);assert.equal(internal.scopes.members.recordedSales,0);assert.equal(internal.scopes.self.recordedSales,20);assert.equal(internal.services.length,0);assert.equal(internal.servicesByScope.self[0].rows,1);
assert.throws(()=>build([bill,bill]),/SOURCE_INVALID/);assert.throws(()=>build([bill],[{...order,amount:'invalid'}]),/ORDER_INVALID/);
const missing=build([bill],[{...order,settlementStatus:'reconciliation_required'}]);assert.equal(missing.scopes.members.unverifiedPayments,1);
const unknownBalance=build([bill],[order],[{...users[0],cashBalance:null}]);assert.equal(unknownBalance.scopes.members.cash,null);
const noPaymentDate=build([bill],[{...order,paid_at:null}]);assert.equal(noPaymentDate.scopes.members.periodRecharge,null);assert.equal(noPaymentDate.scopes.members.unknownPaymentDates,1);
const noRefundDate=build([bill],[{...refund,refunded_at:null}]);assert.equal(noRefundDate.scopes.members.refundedAmount,null);assert.equal(noRefundDate.scopes.members.grossProfit,null);
const unknownOrder=build([bill],[{...order,user_id:'deleted-user'}]);assert.equal(unknownOrder.quality.unclassifiedOrders,1);assert.equal(unknownOrder.scopes.members.grossProfit,null);assert.equal(unknownOrder.orders[0].kind,'身份待核实');
const first=build();bill.costPrice=7;assert.equal(first.scopes.members.knownCost,8);assert.equal(build().scopes.members.knownCost,7);console.log('通过：充值不冒充利润、内部与会员分列、成本与退款未知、完整身份、去重、余额未知、计费原值及三类服务范围。');

const control=build([{...bill,isAdmin:true,userId:'admin',costPrice:2,sellingPrice:10}]);
assert.equal(control.scopes.self.grossProfit,null);
assert.equal(control.scopes.members.grossProfit,null);
assert.equal(control.details[0].scope,'self');
assert.equal(control.details[0].cost,2);
assert.equal(control.details[0].sale,10);
assert.equal(control.scopes.self.knownCost,2);
assert.deepEqual(control.scopes.self.reviewReasons,['内部调用只核成本']);
const input={...bill,taskId:'task_order_12',modelId:'video-v1',modelKey:'not-for-display',userId:'u',isAdmin:false,costPrice:0.004,sellingPrice:0.006};
const proof=buildManagementSummary(users,[input],[{...order,trade_order_id:'pay-12',privateField:'not-for-display'}],'2026-12-01','2026-12-31','admin');
assert.equal(proof.details[0].taskId,input.taskId);
assert.equal(proof.details[0].modelId,input.modelId);
assert.equal(proof.details[0].scope,'members');
assert.equal(proof.details[0].cost,0.004);
assert.equal(proof.details[0].cash,2);
assert.equal(proof.details[0].credits,10);
assert.equal(proof.orders[0].orderNo,'pay-12');
assert.equal(proof.orders[0].paidAt,at);
assert.equal(proof.scopes.members.grossProfit,0);
assert(!JSON.stringify(proof).includes('not-for-display'));
assert.equal(returned.orders.find(o=>o.id==='r')?.refundedAt,at);
assert.equal(returned.orders.find(o=>o.id==='r')?.refund,30);
const mix=buildManagementSummary(users,[
 {...input,id:'x1',recordType:'voice',createdAt:'2026-12-01T00:00:00+08:00'},
 {...input,id:'x2',recordType:'audio',createdAt:'2026-12-31T23:59:59+08:00'},
 {...input,id:'x3',createdAt:'2027-01-01T00:00:00+08:00'},
 {...input,id:'x4',isAdmin:true},
 {...input,id:'x5',userId:'absent',taskId:'https://example.invalid/secret',modelId:'sk-aaaaaaaaaaaaaaaaaa'}
],[],'2026-12-01','2026-12-31','admin');
assert.equal(mix.details.length,4);
assert.equal(mix.details[0].id,'x2');
assert.equal(mix.services.length,1);
assert.equal(mix.services[0].rows,2);
assert.equal(mix.details.find(x=>x.id==='x4')?.scope,'administrators');
assert.equal(mix.details.find(x=>x.id==='x5')?.scope,null);
assert.equal(mix.details.find(x=>x.id==='x5')?.taskId,null);
assert.equal(mix.details.find(x=>x.id==='x5')?.modelId,null);
assert.equal(mix.scopes.members.grossProfit,null);
assert.equal(build([{...bill,sellingPrice:0}]).scopes.members.grossProfit,null);
assert.equal(build([{...bill,costPrice:0}]).details[0].cost,null);
console.log('通过：内部使用排除、原始精度、个人计费凭据、跨月退款、身份范围、日期边界、服务合并与明细字段白名单。');
