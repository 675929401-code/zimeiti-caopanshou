import type {DetailRow} from '../server/detail-set-schema';

type Row=Pick<DetailRow,'referenced_image_asset_ids'>;
export function detailReferencePricing(uploaded:number,pending:readonly Row[],analyzed:readonly Row[]){
  // The catalog filters on the largest single request. The quote bills each screen separately.
  const screens=pending.length?pending:analyzed;
  const counts=screens.map(row=>row.referenced_image_asset_ids.length);
  const mode=!counts.length?'estimate':counts.includes(0)?'incomplete':new Set(counts).size>1?'mixed':'uniform';
  return {references:Math.max(1,...(counts.length?counts:[uploaded])),mode} as const;
}
export type DetailReferencePricing=ReturnType<typeof detailReferencePricing>;

export function detailPriceLabel(pricing:DetailReferencePricing,memberPrice?:string){
  if(pricing.mode==='mixed')return '按屏报价';
  if(pricing.mode==='incomplete')return '请补齐每屏引用图';
  if(!memberPrice)return '模型';
  return pricing.mode==='estimate'?'参考价 '+memberPrice:memberPrice;
}
