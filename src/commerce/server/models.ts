import type {CommerceImageRates,CommerceVideoSecondRates} from "./main-site-model-pricing";
import type {getVideoTokenCheckoutRates} from "@/lib/video-token-billing";
import {consumeChatStream} from './chat-stream';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {runtimeDir,list,put,get} from './store';
import {PROTOCOLS} from './providers';
import {toPublicModelId,type PublicModelKind} from '../../lib/public-model-dto';
export type Kind='agent'|'image'|'video';
export type Model={commercePlacements?:Partial<Record<"generation"|"remix",number>>;id:string;displayName:string;kind:Kind;source:'main'|'custom';publicPrice:number;costPrice:number|null;billingUnit:'per_use'|'output_second'|'token';providerBillingUnit?:'per_use'|'per_request';secondRates?:CommerceVideoSecondRates;imageRates?:CommerceImageRates;tokenRates?:ReturnType<typeof getVideoTokenCheckoutRates>;directorPricing?:import('@/lib/llm-billing').SelectedModelBillingSnapshot;configHash:string;capabilities:Record<string,unknown>;protocol?:string;endpoint?:string;modelName?:string;internalModelId?:string;provider?:string;enabled?:boolean;secret?:string;verifiedAt?:number|string|null;};
const paths={image:'/api/cover-models?surface=commerce-agent',video:'/api/video/models?surface=commerce-production-library',agent:'/api/llm-models'};
export const mainOrigin=()=>process.env.MAIN_MODEL_ORIGIN||`http://127.0.0.1:${process.env.PORT||'5000'}`;
export async function assertMainGatewayReady(){let key:string;try{key=(await fs.readFile(path.join(runtimeDir(),'main-gateway.key'),'utf8')).trim();}catch{throw Error('主站模型桥接尚未绑定，请在后台查看连接状态。');}if(!key)throw Error('主站模型桥接密钥为空，请在后台重新绑定。');let origin:URL;try{origin=new URL(mainOrigin());}catch{throw Error('主站模型桥接地址无效');}if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.search||origin.hash)throw Error('主站模型桥接地址无效');return {key,origin:origin.origin};}
export async function gateway(input?:unknown,id?:string,kind?:Kind,onText?:(text:string)=>void,director=false){const {key,origin}=await assertMainGatewayReady();const query=id?`?id=${encodeURIComponent(id)}`:kind?`?kind=${kind}${director&&kind==='agent'?'&director=1':''}`:'';const response=await fetch(new URL('/api/commerce-model-gateway'+query,origin),{method:input?'POST':'GET',headers:{Authorization:`Bearer ${key}`,...(input?{'Content-Type':'application/json'}:{})},...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(input?285000:20000),cache:'no-store'});if(!response.ok){throw Error(`模型桥接返回 HTTP ${response.status}`);}if(response.headers.get('content-type')?.includes('text/event-stream')){const result=await consumeChatStream(response,'openai-chat',onText||(()=>{}));return {status:'success',result};}return response.json();}
export function mainModelsEnabled(){return process.env.SHARED_CONFIGURATION_ENABLED==='1'||get<{enabled:boolean}>('settings','main-model-source','system')?.enabled!==false;}
// Only simultaneous reads of the same site-wide directory share the lookup.
// Quotes, submissions and individual model checks always perform their own read.
const pendingDirectories = new Map<Kind, Promise<Model[]>>();
export function modelDirectory(kind: Kind): Promise<Model[]> {
  let lookup = pendingDirectories.get(kind);
  if (!lookup) {
    lookup = readModels(kind, true).finally(() => pendingDirectories.delete(kind));
    pendingDirectories.set(kind, lookup);
  }
  return lookup;
}

export function models(kind: Kind,director=false): Promise<Model[]> {
  return readModels(kind, false,director);
}

async function readModels(kind: Kind, directory: boolean,director=false): Promise<Model[]> {
  if (!mainModelsEnabled()) {
    return list<Model>('models','system').filter(m=>m.kind===kind&&m.enabled).map(({secret:_,...m})=>m);
  }
  try {
    const data = await gateway(undefined, undefined, kind, undefined,director);
    if (!Array.isArray(data?.models)) throw Error('MODEL_DIRECTORY_UNAVAILABLE');
    return data.models.map((m: Partial<Model>) => ({
      ...m, kind, source: 'main', publicPrice: Number(m.publicPrice),
      costPrice: m.costPrice == null ? null : Number(m.costPrice),
      billingUnit: m.billingUnit === 'token' ? 'token' : m.billingUnit === 'output_second' ? 'output_second' : 'per_use',
      configHash: String(m.configHash || ''), capabilities: m.capabilities || {},
    } as Model));
  } catch {
    try {
      const response = await fetch(new URL(paths[kind], mainOrigin()), {cache:'no-store',signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw Error('MODEL_DIRECTORY_UNAVAILABLE');
      const data = await response.json();
      if (!Array.isArray(data?.models) || !data.models.length) throw Error('MODEL_DIRECTORY_UNAVAILABLE');
      return data.models.map((m: Partial<Model>) => ({
        ...m, kind, source: 'main', publicPrice: Number(m.publicPrice), costPrice: null,
        billingUnit: 'per_use', configHash: '',
        capabilities: {...m.capabilities, available:false, executionSupported:false, availabilityMessage:'模型目录可读，执行桥接尚未连通'},
      } as Model));
    } catch {
      // A failed directory read is not an authoritative empty configuration.
      if (directory) throw Error('MODEL_DIRECTORY_UNAVAILABLE');
      return [];
    }
  }
}
const publicKind=(kind:Kind):PublicModelKind=>kind==='agent'?'llm':kind==='image'?'cover':'video';
export function modelMatchesIdentifier(model:Pick<Model,'id'|'kind'|'internalModelId'>,identifier:string){const id=String(identifier||'').trim();if(!id)return false;if(model.id===id||model.internalModelId===id)return true;try{return model.id===toPublicModelId(publicKind(model.kind),id);}catch{return false;}}
export async function selectedModel(kind:Kind,id:string,director=false){const model=(await models(kind,director)).find(m=>modelMatchesIdentifier(m,id));if(!model||model.capabilities.available===false)throw Error('当前模型不可用，请在后台检查连接或选择可用模型。');return model;}
async function vaultKey(){const file=path.join(runtimeDir(),'vault.key');try{return await fs.readFile(file);}catch{const key=randomBytes(32);await fs.writeFile(file,key,{mode:0o600,flag:'wx'});return key;}}
export async function encryptSecret(value:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',await vaultKey(),iv);const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [iv.toString('base64'),cipher.getAuthTag().toString('base64'),encrypted.toString('base64')].join('.');}
export async function modelSecret(id:string){const row=get<Model>('models',id,'system');if(!row?.secret)throw Error('模型密钥尚未配置');const [iv,tag,value]=row.secret.split('.');const cipher=createDecipheriv('aes-256-gcm',await vaultKey(),Buffer.from(iv,'base64'));cipher.setAuthTag(Buffer.from(tag,'base64'));return Buffer.concat([cipher.update(Buffer.from(value,'base64')),cipher.final()]).toString('utf8');}
export async function saveModel(input:Record<string,unknown>){if(process.env.SHARED_CONFIGURATION_ENABLED==='1')throw Error('带货模块不再保存独立模型，请在主站模型管理中配置');if(!['agent','image','video'].includes(String(input.kind)))throw Error('模型类型不支持');if(!PROTOCOLS.includes(String(input.protocol) as typeof PROTOCOLS[number]))throw Error('请选择已支持的调用协议');const protocols=input.kind==='agent'?['openai-chat','anthropic','coze-workflow']:input.kind==='image'?['openai-image','seedream-image','secure-image-native','secure-image-async','gemini-image','chat-image']:['volc-video','secure-video'];if(!protocols.includes(String(input.protocol)))throw Error('调用协议与模型类型不匹配');const endpoint=new URL(String(input.endpoint));if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Error('接口地址需为不含密钥参数的 HTTPS 地址');const name=String(input.displayName||'').trim(),modelName=String(input.modelName||'').trim();if(!name||!modelName)throw Error('显示名称和上游模型 ID 必填');const id=typeof input.id==='string'&&/^custom_[a-f0-9-]+$/.test(input.id)?input.id:`custom_${crypto.randomUUID()}`;const old=get<Model>('models',id,'system');const key=String(input.apiKey||'');if(!old?.secret&&!key)throw Error('请填写 API 密钥');const row:Model={id,displayName:name.slice(0,100),modelName:modelName.slice(0,160),kind:input.kind as Kind,source:'custom',protocol:String(input.protocol),endpoint:endpoint.href.replace(/\/$/,''),publicPrice:Math.max(0,Number(input.publicPrice)||0),costPrice:Number.isFinite(Number(input.costPrice))?Math.max(0,Number(input.costPrice)):null,billingUnit:input.billingUnit==='output_second'?'output_second':'per_use',configHash:'legacy-local',enabled:input.enabled===true,capabilities:typeof input.capabilities==='object'&&input.capabilities!==null?input.capabilities as Record<string,unknown>:{},secret:key?await encryptSecret(key):old?.secret};put('models',id,'system',row);return id;}
