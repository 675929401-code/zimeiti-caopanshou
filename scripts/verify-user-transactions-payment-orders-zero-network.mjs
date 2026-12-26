import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
assert.equal(nodeMajor, 24, 'NODE_MAJOR_VERSION_REQUIRED');
assert.ok(nodeMinor >= 19, 'NODE_MINIMUM_MINOR_VERSION_REQUIRED');
const require = createRequire(import.meta.url);
require('tsx/cjs');
const wallet = require('../src/lib/member-wallet-history.ts');
const publicBilling = require('../src/lib/public-billing-explanation.ts');
const beijingDate = require('../src/lib/server/beijing-date-boundary.ts');
const { NextRequest, NextResponse } = require('next/server');
const source = readFileSync(new URL('../src/app/api/user/transactions/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const at = day => `2026-10-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const owned = (id, fields, userId = OWNER) => ({ id, user_id: userId, ...fields });
const rows = {
  credit_transactions: [
    owned('credit-recharge', { type: 'topup', transaction_type: 'recharge', amount: 500, created_at: at(10) }),
    owned('credit-consume', { type: 'consume', transaction_type: 'consumption', amount: -7, created_at: at(9) }),
    owned('credit-refund', { type: 'refund', amount: 75, created_at: at(6) }),
    owned('other-credit', { type: 'recharge', amount: 9000, created_at: at(11) }, OTHER),
  ],
  cash_transactions: [
    owned('cash-topup', { type: 'topup', amount: 20, reference_id: 'payment:fixture', created_at: at(10) }),
    owned('cash-consume', { type: 'consume', amount: -2, reference_id: 'other:fixture', created_at: at(9) }),
    owned('cash-video', { type: 'consume', amount: -0.85, reference_id: 'video:video-completed', created_at: at(8) }),
    owned('other-cash', { type: 'topup', amount: 900, reference_id: 'payment:other', created_at: at(11) }, OTHER),
  ],
  video_tasks: [
    owned('video-completed', { model_id: 'pm_fixture', status: 'completed', price_charged: 0.85, created_at: at(8) }),
    owned('video-pending', { model_id: 'pm_fixture', status: 'processing', price_charged: 0.4, created_at: at(7) }),
    owned('other-video', { model_id: 'pm_fixture', status: 'completed', price_charged: 9, created_at: at(11) }, OTHER),
  ],
  wallet_operations: [], wallet_ledger_entries: [],
  payment_orders: [
    owned('payment-cash', { type: 'cash', amount: '20.50', credits_amount: null, status: 'paid', created_at: at(10), unexpected_field: 'fixture-unselected' }),
    owned('payment-credits', { type: 'credits', amount: '8.00', credits_amount: 800, status: 'paid', created_at: at(9) }),
    owned('payment-old', { type: 'cash', amount: '1.00', credits_amount: null, status: 'pending', created_at: at(1) }),
    owned('other-payment', { type: 'cash', amount: '900.00', credits_amount: null, status: 'paid', created_at: at(11) }, OTHER),
  ],
  video_models: [{ id: 'pm_fixture', name: 'Fixture video' }],
  users: [{ id: OWNER, credits: 350, cash_balance: 10.25 }, { id: OTHER, credits: 9000, cash_balance: 900 }],
};
const paymentColumns = new Set(['id', 'user_id', 'payment_provider', 'provider_trade_order_id', 'provider_transaction_id', 'provider_paid_amount', 'provider_confirmed_at', 'type', 'amount', 'status', 'payment_method', 'credits_amount', 'trade_order_id', 'paid_at', 'created_at', 'membership_name:membership_snapshot->>name', 'membership_review_code']);
let networkCalls = 0;

function fixture({ actorId = OWNER, evidenceFailure = false, paymentError = null, paymentThrows = false, token = 'fixture-valid' } = {}) {
  const queries = [], errors = [];
  let clientCalls = 0;
  class Query {
    constructor(table) { assert.ok(table in rows, `Unexpected table: ${table}`); this.table = table; this.filters = []; queries.push(this); }
    select(columns, options) { this.columns = columns.split(',').map(value => value.trim()); this.exactCount = options?.count === 'exact'; return this; }
    eq(column, value) { this.filters.push({ kind: 'eq', column, value }); return this; }
    in(column, value) { this.filters.push({ kind: 'in', column, value }); return this; }
    not(column, operator, value) { assert.equal(operator, 'like'); this.filters.push({ kind: 'not-like', column, value }); return this; }
    or(condition) {
      assert.equal(condition, 'metadata->>source.is.null,metadata->>source.not.in.(' + wallet.WALLET_GIFT_SOURCES.join(',') + ')');
      this.filters.push({ kind: 'cash-recharge-source' });
      return this;
    }
    gte(column, value) { this.filters.push({ kind: 'gte', column, value }); return this; }
    lt(column, value) { this.filters.push({ kind: 'lt', column, value }); return this; }
    lte(column, value) { this.filters.push({ kind: 'lte', column, value }); return this; }
    gt(column, value) { this.filters.push({ kind: 'gt', column, value }); return this; }
    limit(count) { this.maximum = count; return this; }
    order(column, {ascending = true} = {}) { (this.ordering ??= []).push({column,ascending}); return this; }
    range(from, to) { this.rangeBounds = [from, to]; return this.execute(); }
    single() { return this.execute(true); }
    then(resolve, reject) { return this.execute().then(resolve, reject); }
    async execute(single = false) {
      this.executed = true;
      if (this.table !== 'video_models') {
        const ownerColumn = this.table === 'users' ? 'id' : 'user_id';
        assert.ok(this.filters.some(filter => filter.kind === 'eq' && filter.column === ownerColumn && filter.value === actorId), `Missing authenticated owner constraint: ${this.table}`);
      }
      if (evidenceFailure && this.table === 'wallet_ledger_entries') return { data: null, error: { message: 'fixture' } };
      if (this.table === 'payment_orders') {
        assert.ok(this.columns.every(column => paymentColumns.has(column)), 'Unknown payment-order projection column');
        if (paymentThrows) throw new Error('PAYMENT_FIXTURE_QUERY_THROW');
        if (paymentError) return { data: null, error: paymentError, count: null };
      }
      let data = rows[this.table].filter(row => this.filters.every(({ kind, column, value }) => {
        if (kind === 'eq') return row[column] === value;
        if (kind === 'in') return value.includes(row[column]);
        if (kind === 'gt') return row[column] > value;
        if (kind === 'cash-recharge-source') return !wallet.WALLET_GIFT_SOURCES.includes(row.metadata?.source);
        if (kind === 'gte') return row[column] >= value;
        if (kind === 'lt') return row[column] < value;
        if (kind === 'lte') return row[column] <= value;
        assert.equal(kind, 'not-like'); assert.ok(value.endsWith('%'));
        return row[column] != null && !String(row[column]).startsWith(value.slice(0, -1));
      }));
      for (const {column,ascending} of [...this.ordering || []].reverse()) {
        data = [...data].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
      }
      if (this.maximum) data = data.slice(0,this.maximum);
      const count = this.exactCount ? data.length : null;
      if (this.rangeBounds) data = data.slice(this.rangeBounds[0], this.rangeBounds[1] + 1);
      const projected = data.map(row => Object.fromEntries(this.columns.map(column => [column, row[column]])));
      return { data: single ? projected[0] || null : projected, error: null, count };
    }
  }
  const dependencies = {
    'next/server': { NextResponse },
    '@/lib/member-wallet-history': wallet,
    '@/lib/public-billing-explanation': publicBilling,
    '@/lib/server/beijing-date-boundary': beijingDate,
    '@/lib/server/member-topup-status': require('../src/lib/server/member-topup-status.ts'),
    '@/lib/current-api-user': {
      authorizeCurrentApiUser: async request => request.headers.get('authorization') === 'Bearer fixture-valid'
        ? { ok: true, user: { userId: actorId } }
        : { ok: false, response: NextResponse.json({ error: '请先登录' }, { status: 401 }) },
    },
    '@/storage/database/supabase-client': { getSupabaseAdminClient: () => { clientCalls++; return { from: table => new Query(table) }; } },
  };
  const module = { exports: {} };
  runInNewContext(compiled, {
    module, exports: module.exports, URL,
    console: { error: (...values) => errors.push(values.map(String).join(' ')) },
    fetch: () => { networkCalls++; throw new Error('NETWORK_FORBIDDEN'); },
    require: name => { assert.ok(name in dependencies, `Unmocked route dependency: ${name}`); return dependencies[name]; },
  }, { filename: 'user-transactions-route.ram.cjs' });
  return {
    queries, errors,
    clientCalls: () => clientCalls,
    run: async query => {
      const headers = token ? { authorization: `Bearer ${token}` } : {};
      const response = await module.exports.GET(new NextRequest(`http://fixture.invalid/api/user/transactions?${query}`, { headers }));
      return { status: response.status, body: await response.json() };
    },
  };
}

const checks = [];
const expectedTotals = {
  'all/all': [3, 3, 2, 3], 'cash/all': [0, 3, 2, 2], 'credits/all': [3, 0, 0, 1],
  'all/recharge': [1, 1, 0, 3], 'cash/recharge': [0, 1, 0, 2], 'credits/recharge': [1, 0, 0, 1],
  'all/consume': [1, 2, 0, 0], 'cash/consume': [0, 2, 0, 0], 'credits/consume': [1, 0, 0, 0],
};
for (const [scenario, totals] of Object.entries(expectedTotals)) {
  const [type, transactionType] = scenario.split('/');
  const test = fixture();
  const { status, body } = await test.run(`type=${type}&transactionType=${transactionType}&user_id=${OTHER}`);
  assert.equal(status, 200); assert.equal(body.success, true);
  const { transactions, pagination, summary } = body.data;
  assert.deepEqual([pagination.creditTotal, pagination.cashTotal, pagination.videoTotal, pagination.paymentTotal], totals);
  assert.equal(pagination.total, totals.reduce((sum, count) => sum + count, 0));
  assert.equal(transactions.length, pagination.total);
  assert.equal(new Set(transactions.map(row => row.id)).size, transactions.length);
  assert.equal(transactions.some(row => row.id.startsWith('other-')), false);
  assert.equal(transactions.some(row => row.id === 'cash-video'), type !== 'credits' && transactionType !== 'recharge');
  const times = transactions.map(row => row.createdAt);
  assert.deepEqual(times, [...times].sort().reverse());
  assert.deepEqual(summary, { totalCreditsRecharged: 500, totalCreditsConsumed: 7, totalCreditsGifted: 0, creditBalance: 350, totalCashRecharged: 20, totalCashConsumed: 2.85, totalCashGifted: 0, cashBalance: 10.25 });
  const paymentQueries = test.queries.filter(query => query.table === 'payment_orders');
  assert.equal(paymentQueries.length, transactionType === 'consume' ? 0 : 1);
  if (transactionType !== 'consume') {
    const cash = transactions.find(row => row.id === 'payment-cash');
    const credits = transactions.find(row => row.id === 'payment-credits');
    if (type === "credits") assert.equal(cash, undefined); else { assert.equal(cash.amount, 20.5); assert.equal(cash.cashAmount, 20.5); assert.equal(cash.creditsAmount, null); }
    if (type === "cash") assert.equal(credits, undefined); else { assert.equal(credits.amount, 8); assert.equal(credits.creditsAmount, 800); assert.equal(credits.cashAmount, null); }
    for (const row of transactions.filter(row => row.category === 'payment' && row.status === 'paid' && row.type !== 'membership')) {
      assert.equal(row.settlementStatus, 'reconciliation_required');
      assert.equal(row.needsReview, true);
      assert.equal('provider_transaction_id' in row || 'user_id' in row, false);
    }
    assert.equal(paymentQueries[0].columns.includes('cash_amount'), false);
    assert.equal(JSON.stringify(transactions).includes('unexpected_field'), false);
    assert.equal(JSON.stringify(transactions).includes('fixture-unselected'), false);
  }
  checks.push(`actual-route-${scenario}-owner-sort-count-wallet-semantics`);
}

// A paid marker alone is insufficient. Verify the complete positive path,
// mismatches, duplicates and evidence storage outages through the real route.
{
  const saved = rows.payment_orders;
  const evidence = { payment_provider: "fixture-provider", provider_transaction_id: "private-receipt",
    provider_confirmed_at: at(10), status: "paid", created_at: at(10) };
  for (const type of ["cash", "credits"]) {
    const trade = "fixture-" + type;
    const amount = type === "credits" ? 800 : 20.5;
    const order = owned(trade, { ...evidence, type, trade_order_id: trade, provider_trade_order_id: trade,
      provider_paid_amount: 20.5, amount: 20.5, credits_amount: type === "credits" ? amount : null });
    const op = owned("op", { wallet: type, amount, delta: amount, balance_before: 1, balance_after: amount + 1,
      operation_kind: type === "credits" ? "credit_topup" : "cash_topup", idempotency_key: "payment:" + trade, status: "completed" });
    const entry = { ...op, operation_id: "op" };
    for (const scenario of ["confirmed", "duplicate", "amount", "other-owner", "provider", "unavailable"]) {
      rows.payment_orders = [scenario === "provider" ? {...order, provider_paid_amount: 0.01} : order];
      rows.wallet_operations = [op];
      rows.wallet_ledger_entries = scenario === "duplicate" ? [entry, entry] :
        [scenario === "amount" ? {...entry, delta: 1} : scenario === "other-owner" ? {...entry, user_id: OTHER} : entry];
      const test = fixture({evidenceFailure: scenario === "unavailable"});
      const { status, body } = await test.run("type=" + type + "&transactionType=recharge");
      assert.equal(status, 200);
      const payment = body.data.transactions.find(row => row.id === trade);
      assert.equal(payment.settlementStatus, scenario === "confirmed" ? "credited" :
        scenario === "unavailable" ? "unavailable" : "reconciliation_required", scenario);
      assert.doesNotMatch(JSON.stringify(body), /private-receipt|fixture-provider|provider_transaction_id|provider_confirmed_at/u);
      assert.equal(test.queries.filter(q => q.table === "wallet_operations" || q.table === "wallet_ledger_entries").length, 2);
      checks.push(type + "-settlement-" + scenario);
    }
  }
  rows.payment_orders = saved;
  rows.wallet_operations = []; rows.wallet_ledger_entries = [];
}

const page = fixture();
const paginated = await page.run('type=credits&transactionType=recharge&page=2&pageSize=1');
assert.equal(paginated.status, 200);
assert.deepEqual(paginated.body.data.pagination, { page: 2, pageSize: 1, creditTotal: 1, cashTotal: 0, videoTotal: 0, paymentTotal: 1, total: 2 });
assert.equal(paginated.body.data.transactions.length, 1);
assert.equal(paginated.body.data.transactions[0].id, 'payment-credits');
checks.push('exact-total-remains-full-filtered-count-after-pagination');

const dated = fixture();
const datedResult = await dated.run('type=cash&transactionType=recharge&dateFrom=2026-10-09&dateTo=2026-10-10');
assert.equal(datedResult.status, 200); assert.equal(datedResult.body.data.pagination.paymentTotal, 1);
assert.equal(datedResult.body.data.transactions.some(row => row.id === 'payment-old'), false);
const paymentDateFilters = dated.queries.find(query => query.table === 'payment_orders').filters;
assert.ok(paymentDateFilters.some(filter => filter.kind === 'gte' && filter.column === 'created_at' && filter.value === '2026-10-08T16:00:00.000Z'));
assert.ok(paymentDateFilters.some(filter => filter.kind === 'lt' && filter.column === 'created_at' && filter.value === '2026-10-10T16:00:00.000Z'));
checks.push('payment-order-date-window-kept');

const edgePayments = [
  owned('payment-last-ms', { type:'cash', amount:'1.00', status:'paid', created_at:'2026-10-10T15:59:59.999Z' }),
  owned('payment-next-day', { type:'cash', amount:'1.00', status:'paid', created_at:'2026-10-10T16:00:00.000Z' }),
  owned('payment-first-ms', { type:'cash', amount:'1.00', status:'paid', created_at:'2026-10-09T16:00:00.000Z' }),
  owned('payment-before-day', { type:'cash', amount:'1.00', status:'paid', created_at:'2026-10-09T15:59:59.999Z' }),
];
const baseFixtureCount = rows.payment_orders.length;
rows.payment_orders.push(...edgePayments);
try {
  const sameDay = await fixture().run('type=cash&transactionType=recharge&dateFrom=2026-10-10&dateTo=2026-10-10');
  assert.equal(sameDay.status, 200);
  assert.equal(sameDay.body.data.pagination.paymentTotal, 3);
  const ids = sameDay.body.data.transactions.filter(item => item.category === 'payment').map(item => item.id);
  assert.deepEqual(ids, ['payment-last-ms', 'payment-cash', 'payment-first-ms']);
} finally {
  rows.payment_orders.splice(baseFixtureCount);
}
for (const dates of ['dateFrom=2026-02-30','dateTo=unexpected','dateFrom=2026-10-11&dateTo=2026-10-10']) {
  const test = fixture();
  const result = await test.run(dates);
  assert.equal(result.status, 400);
  assert.equal(test.clientCalls(), 0);
}
checks.push('beijing-day-boundaries-include-final-millisecond-and-reject-invalid-ranges');

for (const options of [{ paymentError: { code: '42703', message: 'fixture-private-db-detail' } }, { paymentThrows: true }]) {
  const test = fixture(options), result = await test.run('type=all&transactionType=recharge');
  assert.equal(result.status, 500); assert.deepEqual(result.body, { error: '查询交易记录失败' });
  assert.equal('success' in result.body, false); assert.equal('data' in result.body, false);
  assert.equal(JSON.stringify(result.body).includes('fixture-private-db-detail'), false);
  assert.equal(test.errors.length, 1); assert.equal(test.errors.join().includes('fixture-private-db-detail'), false);
  checks.push(options.paymentThrows ? 'thrown-payment-read-fails-with-generic-500' : 'payment-error-fails-with-generic-500-and-safe-log');
}

const consume = fixture({ paymentError: { code: '42703' } });
assert.equal((await consume.run('type=cash&transactionType=consume')).status, 200);
assert.equal(consume.queries.some(query => query.table === 'payment_orders'), false);
checks.push('consume-does-not-touch-failing-payment-source');

const other = fixture({ actorId: OTHER }), otherResult = await other.run(`type=all&user_id=${OWNER}`);
assert.equal(otherResult.status, 200);
assert.deepEqual(otherResult.body.data.transactions.map(row => row.id).sort(), ['other-cash', 'other-credit', 'other-payment', 'other-video']);
assert.equal(otherResult.body.data.summary.creditBalance, 9000); assert.equal(otherResult.body.data.summary.cashBalance, 900);
checks.push('second-authenticated-owner-isolated-from-requested-user-id');

for (const token of [null, 'fixture-invalid']) {
  const test = fixture({ token }), result = await test.run('type=all');
  assert.equal(result.status, 401); assert.equal(test.clientCalls(), 0); assert.equal(test.queries.length, 0);
  checks.push(token ? 'invalid-token-no-database-access' : 'missing-token-no-database-access');
}
for (const pageSize of [1,2,4]) {
  const expected = (await fixture().run("type=all")).body.data.transactions.map(row => row.id);
  const pages = [];
  for(let page = 1; pages.length < expected.length; page++) {
    const result = await fixture().run(`type=all&page=${page}&pageSize=${pageSize}`);
    pages.push(...result.body.data.transactions.map(row => row.id));
  }
  assert.deepEqual(pages,expected);
}
const extra = Array.from({length:1005},(_,i) => owned("extra-"+String(i).padStart(5,"0"),{type:"consumption",amount:-1,created_at:at(5)}));
rows.credit_transactions.push(...extra);
const long = await fixture().run("type=credits&transactionType=consume&page=101&pageSize=10");
assert.equal(long.body.data.summary.totalCreditsConsumed,1012);
assert.equal(long.body.data.transactions.length,6);
checks.push("cross-source-pagination-and-beyond-default-db-limit");
assert.equal(networkCalls, 0);
console.log(JSON.stringify({ kind: 'actual-user-transactions-payment-orders-route-zero-network', status: 'PASS', checks: checks.length, scenarios: checks, networkCalls, dbConnections: 0, browserRuns: 0, paidPosts: 0 }));
