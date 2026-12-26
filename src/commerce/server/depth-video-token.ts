import { createVideoTokenQuote, type VideoTokenQuoteSnapshot } from '@/lib/video-token-billing';
import type { Model } from './models';
import type { DepthQuote } from './depth-video-clone-claim';
import type { Job } from './jobs';
import { DEPTH_PURPOSE } from './depth-video-clone-schema';

export function depthTokenCheckout(model: Model, resolution: string, raw: unknown) {
  if (model.billingUnit !== 'token') {
    if (raw !== undefined) throw Error('模型计费方式已变化，请重新报价');
    return undefined;
  }
  if (model.source !== 'main' || model.kind !== 'video' || !model.tokenRates ||
      !model.capabilities.supportsSourceVideoInput) throw Error('当前复刻模型不能按用量结算');
  const consent = raw as {modelId?:unknown;maxChargeYuan?:unknown;priceVersion?:unknown} | null;
  if (consent?.modelId !== model.id || typeof consent.maxChargeYuan !== 'number' || typeof consent.priceVersion !== 'string')
    throw Error('请先为当前复刻模型确认最高扣款金额');
  try {
    const snapshot = createVideoTokenQuote({api_protocol_config:model.tokenRates},{
      resolution,hasReferenceVideo:true,maxChargeYuan:consent.maxChargeYuan,priceVersion:consent.priceVersion
    });
    if (snapshot.saleYuanPerMillionTokens < snapshot.costYuanPerMillionTokens) throw Error('price');
    return snapshot;
  } catch {
    throw Error('复刻费率、分辨率或扣款上限无效，请刷新模型后重新报价');
  }
}

// This path is only for a claimed, immutable depth quote owned by this job.
export function matchesDepthWalletQuote(owner:string, job:Job, quote:DepthQuote | undefined, checkout:VideoTokenQuoteSnapshot){
  const frozen=quote?.tokenCheckout;
  return !!quote && !!frozen && quote.owner===owner && job.owner===owner && quote.jobId===job.id &&
    quote.id===job.input.depthQuoteId && quote.id===job.input.requestId &&
    job.input.purpose===DEPTH_PURPOSE && job.route?.id===DEPTH_PURPOSE && !!job.input.depthSnapshot &&
    job.configurationSnapshot?.quoteId===quote.id && job.configurationSnapshot.inputFingerprint===quote.inputFingerprint &&
    quote.modelId===job.model.id && quote.modelConfigHash===job.model.configHash &&
    checkout.pricingClass==='reference_video' && frozen.pricingClass===checkout.pricingClass &&
    checkout.schema===frozen.schema && checkout.resolution===frozen.resolution &&
    checkout.maxChargeYuan===frozen.maxChargeYuan && checkout.maxChargeYuan===quote.payableTotal &&
    checkout.priceVersion===frozen.priceVersion && checkout.costYuanPerMillionTokens===frozen.costYuanPerMillionTokens &&
    checkout.saleYuanPerMillionTokens===frozen.saleYuanPerMillionTokens;
}
