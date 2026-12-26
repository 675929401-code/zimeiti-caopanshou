import type {Model} from './models';
import {videoInputBillingIssue} from './video-channel-policy';
import {assertVideoReferenceCapabilities,commerceProductInputIssue} from './video-reference-capabilities';

/** Check material compatibility and priceability before either a single
 * quote, a plan quote or final submission. This function never picks a model. */
export function assertVideoMaterialContract(
  model:Pick<Model,'capabilities'|'internalModelId'>,
  operationId:string,
  refs:{type:string}[],
  roles:readonly {slot?:string}[]=[],
){
  const caps=model.capabilities;
  if(refs.some(ref=>!/^(?:image|audio|video)\//.test(ref.type)))throw Error('视频参考只接受图片、音频或视频');
  if(operationId==='video.generate'){
    const issue=commerceProductInputIssue(caps,roles.some(r=>r.slot==='first-frame'),refs.length>0);
    if(issue)throw Error(issue);
  }
  assertVideoReferenceCapabilities(caps,refs,roles);
  const videos=refs.filter(asset=>asset.type.startsWith('video/')).length;
  const issue=videoInputBillingIssue(model,videos);
  if(issue)throw Error(issue);
}
