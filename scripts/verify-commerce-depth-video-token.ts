import assert from 'node:assert/strict';
import {getVideoTokenPublicPricing} from '../src/lib/video-token-billing';
import {depthInputFingerprint,type DepthQuote} from '../src/commerce/server/depth-video-clone-claim';
import {DEPTH_PURPOSE} from '../src/commerce/server/depth-video-clone-schema';
import {depthTokenCheckout,matchesDepthWalletQuote} from '../src/commerce/server/depth-video-token';
import type {Model} from '../src/commerce/server/models';
import type {Job,JobInput} from '../src/commerce/server/jobs';

const prices={'720p:reference_video':31,'720p:no_reference_video':51};
const tokenRates={token_sale_prices_per_million:prices,token_cost_prices_per_million:{...prices,'720p:reference_video':29}};
const model={source:'main',id:'model',kind:'video',billingUnit:'token',configHash:'cfg',tokenRates,capabilities:{supportsSourceVideoInput:true}} as unknown as Model;
const pricing=getVideoTokenPublicPricing({api_protocol_config:tokenRates})!;
const consent={modelId:model.id,priceVersion:pricing.priceVersion,maxChargeYuan:12};
const checkout=depthTokenCheckout(model,'720p',consent)!;
assert.equal(checkout.pricingClass,'reference_video');
assert.equal(checkout.saleYuanPerMillionTokens,31);
assert.equal(checkout.costYuanPerMillionTokens,29);
assert.equal(checkout.maxChargeYuan,12);
for(const raw of [null,undefined,{}, {...consent,modelId:'other'}, {...consent,priceVersion:'old'},...[0,-2,Infinity,NaN,0.009,'12'].map(maxChargeYuan=>({...consent,maxChargeYuan}))]) assert.throws(()=>depthTokenCheckout(model,'720p',raw));
assert.throws(()=>depthTokenCheckout(model,'1080p',consent));
for(const patch of [{source:'external'},{kind:'image'},{tokenRates:undefined},{capabilities:{supportsSourceVideoInput:false}},{tokenRates:{...tokenRates,token_cost_prices_per_million:{...prices,'720p:reference_video':50}}}]){
 assert.throws(()=>depthTokenCheckout({...model,...patch} as Model,'720p',consent));
}
const fixed={...model,billingUnit:'output_second'} as Model;
assert.equal(depthTokenCheckout(fixed,'720p',undefined),undefined);
assert.throws(()=>depthTokenCheckout(fixed,'720p',consent));
const input={depthQuoteId:'q',requestId:'q',purpose:DEPTH_PURPOSE,depthSnapshot:{},kind:'video'} as JobInput;
const digest=depthInputFingerprint(input,checkout);
assert.notEqual(digest,depthInputFingerprint(input));
assert.notEqual(digest,depthInputFingerprint(input,{...checkout,maxChargeYuan:13}));
const job={owner:'a',id:'j',model,route:{id:DEPTH_PURPOSE},input,configurationSnapshot:{quoteId:'q',inputFingerprint:digest}} as Job;
const q={id:'q',owner:'a',modelId:model.id,modelConfigHash:model.configHash,jobId:job.id,tokenCheckout:checkout,inputFingerprint:digest,payableTotal:12} as DepthQuote;
assert(matchesDepthWalletQuote('a',job,q,checkout));
assert(!matchesDepthWalletQuote('b',job,q,checkout));
assert(!matchesDepthWalletQuote('a',job,undefined,checkout));
for(const patch of [{owner:'b'},{id:'q2'},{jobId:undefined},{jobId:'j2'},{payableTotal:11},{modelConfigHash:'stale'},{modelId:'b'},{inputFingerprint:'stale'},{tokenCheckout:undefined}]){
 assert(!matchesDepthWalletQuote('a',job,{...q,...patch},checkout));
}
for(const patch of [{maxChargeYuan:30},{resolution:'1080p'},{priceVersion:'old'},{saleYuanPerMillionTokens:33},{costYuanPerMillionTokens:32},{pricingClass:'no_reference_video'}]){
 assert(!matchesDepthWalletQuote('a',job,q,{...checkout,...patch} as typeof checkout));
}
for(const patch of [{depthQuoteId:undefined},{purpose:'other'},{requestId:'q2'},{depthSnapshot:undefined}]) assert(!matchesDepthWalletQuote('a',{...job,input:{...input,...patch}},q,checkout));
console.log('Depth checkout and immutable dispatch contract passed');
