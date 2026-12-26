import assert from 'node:assert/strict';
import { suanlichengBalanceInsufficient as blocked } from '../src/lib/server/suanlicheng-balance';
import { classifyProviderFailure, confirmedFailureProviderCost } from '../src/commerce/server/provider-failure-classification';

const h3 = { api_endpoint: 'https://pro.nat6.net/v1', model_name: 'MiniMax-H3 2K' };
const seedance = { api_endpoint: 'https://pro.nat6.net', model_name: 'seedance2.5-720p-按秒' };
const original = globalThis.fetch;
async function run() {
  let calls = 0;
  let result = { object: 'h3_billing', currency: 'CNY', account_remaining_quota: 1, unlimited: true, remaining_quota: 0 };
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://pro.nat6.net/v1/h3/billing');
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'error');
    return Response.json(result);
  };
  try {
    assert.equal(await blocked({ ...h3, api_endpoint: 'https://pro.nat6.net.invalid' }, 'fixture', 2), false);
    assert.equal(await blocked({ ...h3, model_name: 'unknown' }, 'fixture', 2), false);
    assert.equal(await blocked(seedance, '', 2), false);
    assert.equal(calls, 0);
    assert.deepEqual(await Promise.all([blocked(seedance, 'fixture', 0.96), blocked(seedance, 'fixture', 1.2)]), [false, true]);
    assert.equal(calls, 1);
    assert.equal(await blocked(h3, 'fixture2', 1.9), true);
    result.account_remaining_quota = 1.9;
    assert.equal(await blocked(h3, 'fixture2', 1.9), false);
    result = { ...result, unlimited: false, remaining_quota: 0.5 };
    assert.equal(await blocked(seedance, 'fixture', 0.56), true);
    result.currency = 'USD';
    assert.equal(await blocked(seedance, 'fixture', 0.56), false);
    globalThis.fetch = async () => { throw Error('fixture: temporary connection interruption'); };
    assert.equal(await blocked(h3, 'fixture2', 1.9), false);
    const failure = classifyProviderFailure(new Error('UPSTREAM_BALANCE_EXHAUSTED'));
    assert.equal(failure.status, 'failed');
    assert.equal(confirmedFailureProviderCost(failure.error, 1.9), 0);
    console.log('PASS account and token limits, top-up recovery, single flight, wrong channel, zero provider cost');
  } finally { globalThis.fetch = original; }
}
void run();
