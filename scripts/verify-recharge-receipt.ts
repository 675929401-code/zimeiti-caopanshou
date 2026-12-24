import assert from "node:assert/strict";
import {matchesCheckout,receiptSettled,validReceiptAmount} from "../src/lib/payment-receipt";

const cash={tradeOrderId:'test-order',payAmount:10,payType:'cash'} as const;
const receipt={trade_order_id:cash.tradeOrderId,amount:10,type:'cash',settlement_status:'credited'};
assert.ok(matchesCheckout(receipt,cash));
assert.ok(receiptSettled(receipt));
for(const change of [{amount:11},{amount:0},{amount:-1},{amount:'10'},{amount:Infinity},{amount:null},{type:'credits'},{trade_order_id:'other'},{credits_amount:500}]){
  assert.equal(matchesCheckout({...receipt,...change},cash),false);
}
const points={...cash,payType:'credits',payAmount:100,creditsAmount:5000} as const;
const pointReceipt={...receipt,type:'credits',amount:100,credits_amount:5000};
assert.ok(matchesCheckout(pointReceipt,points));
for(const credits_amount of [6000,4999.9,0,null,undefined,'5000']){
  assert.equal(matchesCheckout({...pointReceipt,credits_amount},points),false);
}
for(const settlement_status of ['reconciliation_required','awaiting_payment',null,undefined]){
  assert.equal(receiptSettled({...receipt,settlement_status}),false);
}
assert.equal(receiptSettled({...receipt,type:'membership'}),false);
assert.equal(receiptSettled({...receipt,refund:{status:'unavailable'}}),false);
assert.equal(receiptSettled({...receipt,refund:{status:'none'}}),true);
assert.equal(receiptSettled({...receipt,type:'membership',membership:{activated:true}}),true);
assert.equal(validReceiptAmount({...receipt,type:'unexpected'}),false);
console.log('PASS: receipt amount, account, points, order, membership activation and settlement');
