import assert from "node:assert/strict";
import { channelHint, describeOrderQuery, readOrderHint } from "../src/lib/payment-channel-inquiry";

const order = { payment_provider: "xunhupay" };
const data = { status: "OD", total_amount: "10.00", out_trade_order: "test-1", transaction_id: "private-number" };
const result = { errcode: 0, data };
const hint = (input: Record<string, unknown>, checked = true) =>
  channelHint({ order, channelChecked: checked, channel: describeOrderQuery(input, "test-1", 10) });
const change = (patch: object) => ({ ...result, data: { ...data, ...patch } });

assert.deepEqual(describeOrderQuery(result, "test-1", 10), { status: "OD", amountMatches: true, hasTransactionId: true });
assert.match(hint(result), /金额一致，已返回交易号/);
assert.match(hint(change({ transaction_id: "" })), /缺少交易号/);
assert.match(hint(change({ total_amount: 11 })), /金额与原订单不一致/);
assert.match(hint(change({ status: "WP" })), /待支付/);
assert.match(hint(change({ status: "CD" })), /已取消/);
assert.doesNotMatch(hint(change({ status: "CD" })), /已退款/);
assert.match(hint({ errcode: -1, errmsg: "订单不存在" }), /当前商户未查到/);
assert.match(hint({ errcode: -1, errmsg: "Order is not found" }), /当前商户未查到/);
assert.match(hint({ errcode: "-1", errmsg: " order not found. " }), /当前商户未查到/);
assert.match(hint({ errcode: -1, errmsg: "Refund order is not found" }), /无法核实/);
assert.match(hint({ errcode: 503, errmsg: "Order is not found" }), /无法核实/);
assert.match(hint({ errcode: -1, errmsg: "商户不存在" }), /无法核实/);
assert.match(hint({ errcode: -1, errmsg: "订单不存在", data }), /无法核实/);
assert.match(hint(result, false), /尚未查询/);
assert.match(channelHint({ order: {payment_provider: "epay"}, channel: null }), /易支付/);
for (const input of [change({ out_trade_order: "test-2" }), change({status: ["OD"]}), change({ status: "invalid" }),
  change({total_amount: "10.001"}), change({total_amount: "-1"}), change({total_amount: true}),
  { ...result, errcode: [0] }, { data: null }, {}]) {
  assert.equal(readOrderHint(input, "test-1"), null);
  assert.equal(describeOrderQuery(input, "test-1", 10), null);
}
console.log("PASS Xunhu payment inquiry is advisory, order-scoped, sanitized, and distinct from refund status");
