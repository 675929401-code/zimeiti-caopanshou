import assert from 'node:assert/strict';
import {commerceModelPricing, commerceVideoSecondRates} from '../src/commerce/server/main-site-model-pricing';
import {billingQuantity, quotePrice, quoteCost} from '../src/commerce/server/billing';
import {resolveVideoCharge} from '../src/lib/video-model-capabilities';

const rates = {
  resolution_options: ['720p', '1080p'],
  default_resolution: '720p',
  resolution_prices: {'720p': 0.2, '1080p': 0.35},
  resolution_cost_prices: {'720p': 0.1, '1080p': 0.27},
};
const pool = (protocol: Record<string, unknown>) => ({
  api_protocol_config: protocol, price_per_use: 0.2, cost_price: 0.1,
});
const catalog = (billingUnit?: string) => ({publicPrice: 0.2, capabilities: {billingUnit}});
const input = {kind: 'video' as const, duration: 8, resolution: '1080p'};
const token = {billingUnit: 'token', publicPrice: null, costPrice: null};
let cases = 0;

for (const billing_unit of ['per_use','output_second','token'] as const) {
  for (const projected of ['per_use','output_second','token',undefined]) {
    const config = pool({billing_unit});
    const price = commerceModelPricing('video', config, catalog(projected));
    const main = resolveVideoCharge(config, input.resolution, input.duration);
    assert.equal(price.billingUnit, main.billingUnit);
    if (billing_unit === 'token') {
      assert.deepEqual(price, token);
      assert.throws(() => billingQuantity(input, price), /Token/);
    } else {
      const fixed = {...price,publicPrice:price.publicPrice!};
      assert.equal(billingQuantity(input, fixed), main.billingQuantity);
      assert.equal(quotePrice(input, fixed), main.publicPrice);
      assert.equal(quoteCost(input, fixed), main.costPrice);
    }
    cases++;
  }
}
for (const legacy of ['per_use','output_second',undefined]) {
  const config = pool({...rates,provider_billing_unit:'token',billing_unit:legacy});
  const price = commerceModelPricing('video',config,catalog('output_second'));
  assert.deepEqual(price,token);
  assert.equal(commerceVideoSecondRates(config),undefined);
  assert.throws(() => billingQuantity(input,price),/Token/);
  cases++;
}
for(const legacy of ['per_use','output_second','token',undefined]){
  assert.equal(commerceModelPricing('video',pool({}),catalog(legacy)).billingUnit,legacy ?? 'per_use');
  cases++;
}
for(const protocol_type of ['toapis_video','other_video']) {
  const config={...pool({...rates,billing_unit:'output_second'}),protocol_type};
  const picked=commerceModelPricing('video',config,catalog('per_use'));
  const fixed={...picked,publicPrice:picked.publicPrice!,secondRates:commerceVideoSecondRates(config)};
  assert.equal(quotePrice(input,fixed),2.8);
  assert.equal(quoteCost(input,fixed),2.16);
  const changed=pool({...rates,billing_unit:'per_use'});
  assert.equal(commerceVideoSecondRates(changed),undefined);
  assert.equal(commerceModelPricing('video',changed,catalog('output_second')).billingUnit,'per_use');
  // A later catalog change must not reprice the captured model snapshot.
  assert.equal(quotePrice(input,fixed),2.8);
  cases++;
}
for(const kind of ['agent','image'] as const){
  const config={...pool({provider_billing_unit:'token',billing_unit:'output_second'}),cost_per_use:1.2};
  assert.equal(commerceModelPricing(kind,config,catalog('output_second')).billingUnit,'per_use');
  cases++;
}
console.log(JSON.stringify({suite:'commerce-video-pricing-priority',cases,networkCalls:0,databaseWrites:0}));
