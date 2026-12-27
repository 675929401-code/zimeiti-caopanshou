import {DEPTH_PURPOSE,depthModelDurationOptions} from '../server/depth-video-clone-schema';
import {depthSourceSizeIssue,depthSettingsIssue} from './depth-model-choice';
import {depthDurationGuide} from './depth-duration-guide';
import {singleVideoInputIssue} from './card-video-capabilities';
import type {MemberVideoBilling} from './video-picker-catalog';

export type DepthCatalogInput={
  images:number;voice:boolean;aspectRatio:string;resolution:string;duration:number|null;
  source?:{width:number;height:number;durationSeconds:number};
};
export function depthMemberUrl({images,voice,aspectRatio,resolution,duration,source}:DepthCatalogInput){
 const query=new URLSearchParams({kind:'video',operationId:DEPTH_PURPOSE,surface:'remix',sourceVideos:'1',
   referenceImages:String(images),referenceAudios:String(Number(voice)),generateAudioToggle:'1',aspectRatio,resolution});
 if(duration!=null)query.set('duration',String(duration));
 if(source){
   query.set('sourceWidth',String(source.width));query.set('sourceHeight',String(source.height));
   query.set('sourceSeconds',String(source.durationSeconds));
 }
 return '/api/commerce/models?'+query.toString();
}

export type DepthMemberModel={
 id:string;displayName:string;capabilities:Record<string,unknown>;depthCloneProfileId?:string|null;
 memberBilling?:{unit?:string;inputVideoPriceFactor?:number;resolutionPrices?:Record<string,number>;tokenPricing?:MemberVideoBilling['tokenPricing'];tokenRate?:number};
 memberPrice?:string;generationReady?:boolean;acceptancePending?:boolean;fundingPending?:boolean;
 selectionCompatible?:boolean;modeCompatible?:boolean;
};
export function depthUsagePricing(model:DepthMemberModel,resolution:string){
 const billing=model.memberBilling;
 if(billing?.unit!=='token'||!billing.tokenPricing?.priceVersion)return;
 const rate=billing.tokenPricing.salePricesPerMillion[resolution.toLowerCase()+':reference_video'];
 if(!Number.isFinite(rate)||rate<=0||rate!==billing.tokenRate)return;
 return {rate,priceVersion:billing.tokenPricing.priceVersion};
}

export function depthMemberModels<T extends DepthMemberModel>(catalog:{models:T[];depthFundingPendingIds?:string[]}){
 const pending=new Set(catalog.depthFundingPendingIds);
 return catalog.models.filter(m=>(m.memberBilling?.unit==='output_second'||
   m.memberBilling?.unit==='token'&&m.memberBilling.tokenPricing?.priceVersion&&Number(m.memberBilling.tokenRate)>0)&&m.generationReady===true&&
   !m.acceptancePending&&!pending.has(m.id)&&!m.fundingPending&&m.selectionCompatible!==false&&
   m.modeCompatible!==false&&m.depthCloneProfileId&&m.memberPrice);
}

export function clipCapabilities(model?:DepthMemberModel){
 const caps=model?.capabilities;
 if(caps?.billsInputVideoSeconds!==true)return caps;
 return {...caps,durationMode:'discrete',nativeDurations:depthModelDurationOptions(caps,caps.happyWanReference===true?45:15)};
}

export function depthMemberIssues(model:DepthMemberModel,input:DepthCatalogInput,generateAudio:boolean){
 const {source,images,voice,duration}=input;
 const guide=depthDurationGuide(clipCapabilities(model),source?.durationSeconds,duration);
 const material=depthSourceSizeIssue(model.depthCloneProfileId,source)||(guide.tooShort?guide.reason:'')
   ||(model.memberBilling?.unit!=='output_second'&&!depthUsagePricing(model,input.resolution)?'当前复刻规格缺少参考视频费率':'')
   ||singleVideoInputIssue(model,{generateAudio},{images,videos:1,audios:Number(voice)});
 return {material,settings:depthSettingsIssue(model,input,source?guide.options:guide.all)};
}
