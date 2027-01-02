import {buildApiRootEndpoint, buildOpenAIEndpoint} from '@/lib/api-endpoints';
import type {ImageResolution} from '@/lib/image-model-capabilities';
import type {ImageProviderContract} from '@/lib/image-provider-contract';
import {buildSecureSkillImagePayload, validateSecureSkillGpt25SyncInput, GAORUI_MUSE_IMAGE_CONTRACT} from '@/lib/secure-skill-image-adapter';
import {buildSecureSkillAsyncImagePayload, buildToApisStandardImagePayload, TOAPIS_STANDARD_IMAGE_CONTRACT} from '@/lib/secure-skill-async-image-adapter';

type ImageGatewayConfig = Record<string, unknown>;

export function commerceImageGenerationRequest(input: {
  endpoint: string;
  modelName: string;
  provider: string;
  prompt: string;
  resolution: ImageResolution;
  aspectRatio: string;
  pixelSize: string;
  referenceImageUrls: string[];
  maxReferenceImages: number;
  config: ImageGatewayConfig;
  contract: ImageProviderContract;
}) {
  const {endpoint, config, contract} = input;
  const isAsync = contract.requestProtocol === 'images_generations_async';
  const toApis = config.adapter_contract === TOAPIS_STANDARD_IMAGE_CONTRACT;
  if (input.referenceImageUrls.length > 0 && contract.referenceTransport !== 'generations_url_array') {
    throw new Error('IMAGE_REFERENCE_TRANSPORT_INVALID');
  }
  const submitPath = typeof config.submit_path === 'string' ? config.submit_path : '/v1/images/generations';
  const editingMuse = config.provider_contract === GAORUI_MUSE_IMAGE_CONTRACT && input.referenceImageUrls.length > 0;
  const url = isAsync ? buildApiRootEndpoint(endpoint, submitPath) : buildOpenAIEndpoint(endpoint, editingMuse ? 'images/edits' : 'images/generations');
  if (toApis) return {url, body:buildToApisStandardImagePayload(input)};
  if (isAsync) return {url, body:buildSecureSkillAsyncImagePayload(input)};
  const syncInput = {...input, providerContract:String(config.provider_contract || ''),
    adapterContract:typeof config.adapter_contract === 'string' ? config.adapter_contract : undefined,
    quality:typeof config.quality === 'string' ? config.quality : undefined};
  const issue = validateSecureSkillGpt25SyncInput({...syncInput, ...contract, protocolConfig:config});
  if (issue) throw new Error(issue.code);
  return {url, body:buildSecureSkillImagePayload(syncInput)};
}

export function commerceImagePollUrl(endpoint:string, config:ImageGatewayConfig, receiptId:string) {
  const id = encodeURIComponent(receiptId);
  if (typeof config.poll_path !== 'string') return buildOpenAIEndpoint(endpoint, `images/generations/${id}`);
  return buildApiRootEndpoint(endpoint, config.poll_path.replaceAll('{id}', id));
}

/** Protocol contract for the independent commerce model capability only. */
export function commerceChatImageBody(model:string,prompt:string,references:string[],ratio:string,resolution:string){
 const dimensions:Record<string,[number,number]>={'1:1':[1,1],'9:16':[9,16],'16:9':[16,9],'3:4':[3,4],'4:3':[4,3],'4:5':[4,5],'5:4':[5,4],'2:3':[2,3],'3:2':[3,2]};
 const [w,h]=dimensions[ratio]||[1,1],base=resolution==='4K'?4096:resolution==='1K'?1024:2048;
 const side=(n:number)=>Math.round(n/8)*8;const size=`${side(base*Math.sqrt(w/h))}x${side(base*Math.sqrt(h/w))}`;
 return {model,messages:[{role:'user',content:references.length?[{type:'text',text:prompt},...references.map(url=>({type:'image_url',image_url:{url}}))]:prompt}],stream:false,image_size:resolution,aspect_ratio:ratio,size,image_config:{aspect_ratio:ratio,image_size:resolution},generation_config:{image_config:{aspect_ratio:ratio,image_size:resolution}}};
}
export function commerceChatImageResult(data:Record<string,unknown>):string{
 const choices=data.choices as {message?:{content?:unknown;images?:unknown[]}}[]|undefined;const message=choices?.[0]?.message;
 const read=(value:unknown):string=>{if(typeof value==='string')return /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(value)?value:'';if(value&&typeof value==='object'){const v=value as Record<string,unknown>;for(const key of ['image_url','url']){const r=read(v[key]);if(r)return r;}if(typeof v.data==='string'&&/^[A-Za-z0-9+/=\r\n]+$/.test(v.data))return 'data:image/png;base64,'+v.data;}return '';};
 for(const item of [...(message?.images||[]),...(Array.isArray(message?.content)?message.content:[])]){const url=read(item);if(url)return url;}
 if(typeof message?.content==='string'){const direct=read(message.content.trim());if(direct)return direct;return message.content.match(/!\[[^\]]*\]\((https:\/\/[^\s)]+|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)\)/i)?.[1]||message.content.match(/https:\/\/[^\s"'<>]+/i)?.[0]||'';}return '';
}
