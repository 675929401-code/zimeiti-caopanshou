/**
 * Read a pinned local release or compare saved inventories. No destination API.
 * --local --expect-version 367 [--compare <logged.json>] [--out-dir <existing-log-dir>]
 * --offline <logged.json> [--compare <logged.json>]
 */
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {manifestHash,stableJson} from '../src/commerce/server/configuration-platform';
import {releaseRoleIndex} from '../src/commerce/server/commerce-roles';
import type {CommerceReleaseManifest} from '../src/commerce/shared/configuration-types';

type Row=Record<string,unknown>;
export type ReleaseRows={current:Row;cards:Row[];cardVersions:Row[];routes:Row[];prompts:Row[];knowledge:Row[]};
const schema='commerce-local-release/v1';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const key=/^[a-zA-Z0-9_][a-zA-Z0-9_.:@/-]{0,239}$/;
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const logs=path.resolve(root,'../运行日志');
const localConfig=path.resolve(root,'../../../运行数据/自媒体操盘手/local-data-20260902/config/runtime.json');
const sha=(v:unknown)=>createHash('sha256').update(stableJson(v)).digest('hex');
// Existing stripped inventories hash JSON in projection order, including nested property order.
const short=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,22);
const columns={
 cards:'id,stable_key',
 cardVersions:'id,card_id,executor_type,version,prompt_version_id,knowledge_document_ids,model_policy,material_slots,input_fields,quality_rules,output_contract,display,video_defaults,test_cases',
 routes:'id,operation_id,model_kind,primary_model_id,fallback_model_ids,user_selectable,capability_requirements,version,label',
 prompts:'id,prompt_key,version,name,content,source',
 knowledge:'id,knowledge_key,version,name,content,enabled,applicable_card_keys',
};
const tables={cards:'commerce_cards',cardVersions:'commerce_card_versions',routes:'commerce_operation_routes',prompts:'commerce_prompt_versions',knowledge:'commerce_knowledge_documents'};
function requireOk(ok:unknown,code:string):asserts ok{if(!ok)throw Error('SNAPSHOT_'+code);}
function row(v:unknown):Row{requireOk(v&&typeof v==='object'&&!Array.isArray(v),'INVALID_OBJECT');return v as Row;}
function array(v:unknown){requireOk(Array.isArray(v),'INVALID_LIST');return v as unknown[];}
function text(v:unknown){requireOk(typeof v==='string'&&v.trim(),'MISSING_TEXT');return v;}
function identifier(v:unknown){const s=text(v);requireOk(key.test(s)&&!['__proto__','constructor','prototype'].includes(s),'INVALID_KEY');return s;}
function uid(v:unknown){const s=text(v);requireOk(uuid.test(s),'INVALID_ID');return s;}
function version(v:unknown){requireOk(typeof v==='number'&&Number.isSafeInteger(v)&&v>0,'INVALID_VERSION');return v;}
function unique<T>(v:T[]){requireOk(new Set(v).size===v.length,'DUPLICATE');return v;}
const project=(v:Row,fields:string)=>Object.fromEntries(fields.split(',').map(k=>{requireOk(Object.hasOwn(v,k),'MISSING_COLUMN');return [k,v[k]];}));
function strict(v:unknown,fields:string){
 const obj=row(v),keys=fields.split(',');
 requireOk(Object.keys(obj).every(k=>keys.includes(k)),'UNEXPECTED_FIELD');
 return obj;
}
// Current configuration contracts allow scalar fields and named lists of text.
// Reject opaque nested objects, including credentials under otherwise harmless names.
function fields(v:unknown,allowed:string){
 const obj=strict(v,allowed);
 for(const [k,x] of Object.entries(obj)){
  if(x===null||typeof x!=='object')continue;
  if(k==='validation'){fields(x,'max,min,pattern,maxLength');continue;}
  requireOk(['openingSuggestions','mediaTypes','options','requiredSections','hardErrors'].includes(k)
   &&Array.isArray(x)&&x.every(s=>typeof s==='string'),'UNEXPECTED_NESTING');
 }
 return obj;
}
const kinds=['agent','image','video'];
function current(raw:Row){
 const input=strict(raw.manifest,'schema,cardVersionIds,promptVersionIds,knowledgeDocumentIds,operationRouteIds,defaultModels');
 const manifest=input as unknown as CommerceReleaseManifest;
 requireOk(manifest.schema==='commerce-config/v1','SCHEMA');
 for(const ids of [manifest.cardVersionIds,manifest.promptVersionIds,manifest.knowledgeDocumentIds,manifest.operationRouteIds])
  unique(array(ids).map(uid));
 requireOk(manifest.cardVersionIds.length&&manifest.promptVersionIds.length&&manifest.operationRouteIds.length,'EMPTY_RELEASE');
 strict(manifest.defaultModels,kinds.join(','));
 for(const kind of ['agent','image','video'] as const)identifier(manifest.defaultModels[kind]);
 const manifestSha256=manifestHash(manifest);
 requireOk(manifestSha256===raw.manifestSha256,'MANIFEST_HASH');
 return {releaseId:uid(raw.releaseId),releaseVersion:version(raw.releaseVersion),manifestSha256,manifest};
}
const unsafeText=/(?:https?:|file:|data:(?:image|video|audio|application)|(?:localhost|127\.0\.0\.1):|[a-z]:[\\/]|\/api\/|\/storage\/v1\/|(?:^|\s)\/\/(?:[a-z0-9-]+\.)|-----BEGIN [A-Z ]*PRIVATE KEY|(?:bearer|basic)\s+\S{6,}|\b(?:sk|rk|pk|ak)[-_][a-z0-9_-]{12,}|eyJ[\w-]{12,}\.[\w-]+\.|(?:api[ _-]?key|access[ _-]?key|service[ _-]?role|secret|password|authorization|token|cookie|signature|credential|asset[ _-]?id|user[ _-]?id|job[ _-]?id|订单号|密钥|密码)\s*["']?\s*[:=]\s*\S+|[\w.+-]+@[\w-]+\.[\w.-]+|(?:^|\D)1[3-9]\d{9}(?!\d))/i;
const unsafeField=/^(?:api_?key|(?:access|secret|private|service_?role)_?key|password|authorization|token|credential|secret|headers|cookie|owner|(?:actor|owner|asset|user|job|order)_?ids?|(?:validation_?result|canary_?passed|passed|status|checked_?at|assertions|sample|preview|billing|wallet|revenue|charge|balance))$/i;
function guardConfig(v:unknown):void{
 if(typeof v==='string'){
  if(uuid.test(v))return;
  requireOk(!unsafeText.test(v.normalize('NFKC')),'UNSAFE_TEXT');
  if(/^[\[{]/.test(v.trim())){let nested:unknown;try{nested=JSON.parse(v);}catch{return;}guardConfig(nested);}
 }else if(Array.isArray(v))v.forEach(guardConfig);
 else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){requireOk(!unsafeField.test(k)&&!unsafeText.test(k),'UNSAFE_FIELD');guardConfig(x);}
}
function ordered(rows:Row[],ids:string[],type:keyof typeof columns){
 const byId=new Map(rows.map(r=>[uid(r.id),r]));
 requireOk(rows.length===ids.length&&byId.size===ids.length,'INCOMPLETE_'+type);
 return ids.map(id=>{const r=byId.get(id);requireOk(r,'DEPENDENCY_'+type);return project(r,columns[type]);});
}
function compactIndex(m:CommerceReleaseManifest,releaseVersion:number,stable:Map<string,string>,cards:Row[],routes:Row[]){
 return {version:releaseVersion,
  cards:Object.fromEntries(cards.map(({id,card_id,version,test_cases,...c})=>[short(stable.get(String(card_id))),short(c)])),
  routes:Object.fromEntries(routes.map(({id,operation_id,version,label,...c})=>[short(operation_id),short(c)])),
  prompts:m.promptVersionIds.map(short),knowledge:m.knowledgeDocumentIds.map(short),defaults:short(m.defaultModels)};
}
function safeStatic(s:unknown){return typeof s==='string'&&/^\/commerce\/(?:reference\/|scene-previews\/directors\/)?[\w-][\w.-]*\.(?:png|webp|jpe?g|gif|svg)$/i.test(s);}
function cleanCard(r:Row,omissions:{cardVersionId:string;field:string}[]){
 const display={...fields(r.display,'icon,name,category,sortOrder,visibility,description,recommended,chatGuide,openingSuggestions')};
 text(display.name);
 function image(container:Row,field:string,location:string){
  const s=container[field];
  if(s==null||s===''||safeStatic(s))return;
  requireOk(typeof s==='string'&&/^\/api\/commerce\/shared-media\/[0-9a-f-]+(?:\?[^#]*)?$/i.test(s),'UNSAFE_MEDIA');
  delete container[field];omissions.push({cardVersionId:uid(r.id),field:location});
 }
 image(display,'icon','display.icon');
 const material_slots=array(r.material_slots).map((v,i)=>{
  const slot={...fields(v,'id,cover,label,maxCount,minCount,mediaTypes,responsibility,maxFileBytes,minDurationSeconds,maxDurationSeconds')};
  image(slot,'cover','material_slots.'+i+'.cover');return slot;
 });
 for(const v of array(r.input_fields)){
  fields(v,'id,type,title,options,description,required,defaultValue,validation');
 }
 fields(r.quality_rules,'hardErrors,minimumScore');
 fields(r.output_contract,'schema,requiredSections,applicationRequired,outputCount,assetRequired,versionedRedo');
 fields(r.video_defaults,'resolution,aspectRatio,generateAudio,durationSeconds');
 fields(r.model_policy,'operationId');
 requireOk(['director','image_skill','agent_plan','video_entry','fixed_pipeline'].includes(text(r.executor_type)),'EXECUTOR');
 const test_cases=array(r.test_cases).map(v=>{const t=row(v);return {id:identifier(t.id),kind:identifier(t.kind)};});
 return {...r,display,material_slots,test_cases} as Row;
}
function index(rows:Row[],getKey:(r:Row)=>string){
 const entries=rows.map(r=>({stableKey:getKey(r),id:uid(r.id),version:version(r.version),sha256:sha(r)}));
 unique(entries.map(e=>e.stableKey));return entries;
}

export function buildSnapshot(source:ReleaseRows){
 const active=current(source.current),m=active.manifest;
 const raw=ordered(source.cardVersions,m.cardVersionIds,'cardVersions');
 const cards=ordered(source.cards,unique(raw.map(r=>uid(r.card_id))),'cards');
 const stable=new Map(cards.map(c=>[uid(c.id),identifier(c.stable_key)]));
 const omissions:{cardVersionId:string;field:string}[]=[];
 const cardVersions=raw.map(r=>cleanCard(r,omissions));
 const prompts=ordered(source.prompts,m.promptVersionIds,'prompts');
 const knowledge=ordered(source.knowledge,m.knowledgeDocumentIds,'knowledge');
 const routes=ordered(source.routes,m.operationRouteIds,'routes');
 const data={current:active,cards,cardVersions,prompts,knowledge,routes};
 guardConfig(data);
 const keys=new Set(stable.values());
 for(const p of prompts){text(p.name);text(p.content);identifier(p.source);}
 for(const d of knowledge){
  text(d.name);text(d.content);requireOk(typeof d.enabled==='boolean','KNOWLEDGE_STATE');
  for(const id of array(d.applicable_card_keys))requireOk(keys.has(identifier(id)),'KNOWLEDGE_TARGET');
 }
 const inventory={
  cards:index(cardVersions,r=>stable.get(uid(r.card_id))!),
  prompts:index(prompts,r=>identifier(r.prompt_key)),
  knowledge:index(knowledge,r=>identifier(r.knowledge_key)),
  routes:index(routes,r=>identifier(r.operation_id)),
 };
 const models=new Set(Object.entries(m.defaultModels).map(([kind,id])=>kind+':'+identifier(id)));
 const routeByKey=new Map(routes.map(r=>[identifier(r.operation_id),r]));
 for(const r of routes){
  text(r.label);
  requireOk(kinds.includes(text(r.model_kind))&&typeof r.user_selectable==='boolean','ROUTE_TYPE');
  fields(r.capability_requirements,'maxReferenceImages,supportsReferenceInput,supportsAudioInput,supportsImageInput,supportsSourceVideoInput,supportsGenerateAudioToggle');
  for(const id of unique([r.primary_model_id,...array(r.fallback_model_ids)].map(identifier)))models.add(r.model_kind+':'+id);
 }
 const bindings=releaseRoleIndex(prompts,cardVersions,routes,stable);
 const dependencies=cardVersions.map(r=>{
  const stableKey=stable.get(uid(r.card_id))!,op=identifier(row(r.model_policy).operationId),route=routeByKey.get(op);
  requireOk(route,'MISSING_ROUTE');
  const promptVersionId=uid(r.prompt_version_id),knowledgeDocumentIds=unique(array(r.knowledge_document_ids).map(uid));
  requireOk(m.promptVersionIds.includes(promptVersionId),'MISSING_PROMPT');
  requireOk(knowledgeDocumentIds.every(id=>m.knowledgeDocumentIds.includes(id)),'MISSING_KNOWLEDGE');
  return {stableKey,cardVersionId:uid(r.id),routeId:uid(route.id),operationId:op,promptVersionId,knowledgeDocumentIds,roleVersionId:bindings.get(op)?.versionId??null};
 });
 const tally=(list:Row[],field:string)=>Object.fromEntries([...new Set(list.map(r=>text(r[field])))].sort().map(key=>[key,list.filter(r=>r[field]===key).length]));
 const counts={cards:cards.length,byExecutor:tally(cardVersions,'executor_type'),routes:routes.length,byModelKind:tally(routes,'model_kind'),prompts:prompts.length,knowledge:knowledge.length};
 const compact=compactIndex(m,active.releaseVersion,stable,raw,routes);
 const payload={schema,...data,inventory,counts,dependencies,requiredModelIds:[...models].sort(),omissions,compact};
 return {...payload,sha256:sha(payload)};
}
type Snapshot=ReturnType<typeof buildSnapshot>;
type Compact=Snapshot['compact'];
function readCompact(v:unknown):Compact{
 const data=strict(v,'version,cards,routes,prompts,knowledge,defaults');
 const checkHash=(x:unknown)=>{requireOk(typeof x==='string'&&/^[a-f0-9]{22}$/.test(x),'INVALID_COMPARISON');return x;};
 version(data.version);checkHash(data.defaults);
 for(const group of [data.cards,data.routes]){
  requireOk(Object.keys(row(group)).length,'EMPTY_COMPARISON');
  for(const [k,h] of Object.entries(row(group))){checkHash(k);checkHash(h);}
 }
 for(const values of [data.prompts,data.knowledge])unique(array(values).map(checkHash));
 return data as Compact;
}
export function readInventory(v:unknown){
 const obj=row(v);
 if(obj.schema!==schema)return {compact:readCompact(obj)};
 const {sha256,...body}=obj;
 requireOk(sha(body)===sha256,'SNAPSHOT_HASH');
 const snapshot=obj as Snapshot;
 const rebuilt=buildSnapshot(snapshot);
 const {sha256:unused,compact,omissions,...expected}=rebuilt;
 const {compact:original,omissions:removed,...actual}=body;
 requireOk(sha(expected)===sha(actual),'SNAPSHOT_STRUCTURE');
 const digest=readCompact(original);
 requireOk(digest.version===snapshot.current.releaseVersion,'SNAPSHOT_VERSION');
 const affected=new Set<string>();
 for(const item of array(removed)){
  const r=strict(item,'cardVersionId,field');
  const entry=snapshot.inventory.cards.find(c=>c.id===uid(r.cardVersionId));
  requireOk(entry&&/^(display\.icon|material_slots\.\d+\.cover)$/.test(text(r.field)),'BAD_OMISSION');
  affected.add(short(entry.stableKey));
 }
 for(const hash of affected){requireOk(Object.hasOwn(digest.cards,hash),'OMITTED_CARD');compact.cards[hash]=digest.cards[hash];}
 requireOk(sha(compact)===sha(digest),'COMPARISON_HASH');
 return {compact:digest,snapshot};
}
type Input=ReturnType<typeof readInventory>;
function setDelta(before:string[],after:string[]){
 return {added:after.filter(k=>!before.includes(k)).length,removed:before.filter(k=>!after.includes(k)).length,common:after.filter(k=>before.includes(k)).length};
}
function changes(before:Record<string,string>,after:Record<string,string>){
 return {...setDelta(Object.keys(before),Object.keys(after)),changed:Object.keys(after).filter(k=>Object.hasOwn(before,k)&&before[k]!==after[k]).length};
}
export function compareInventories(before:Input,after:Input){
 const a=before.compact,b=after.compact;
 const delta={from:a.version,to:b.version,cards:changes(a.cards,b.cards),routes:changes(a.routes,b.routes),promptIds:setDelta(a.prompts,b.prompts),knowledgeIds:setDelta(a.knowledge,b.knowledge),defaultModelsChanged:a.defaults!==b.defaults};
 const left=before.snapshot?.inventory,right=after.snapshot?.inventory;
 if(!left||!right)return {scope:'legacy-digests-only',...delta};
 const groups=['cards','routes','prompts','knowledge'] as const;
 const objects=Object.fromEntries(groups.map(k=>{
  const old=new Map(left[k].map(r=>[r.stableKey,r])),next=new Map(right[k].map(r=>[r.stableKey,r]));
  return [k,{added:[...next.keys()].filter(id=>!old.has(id)),removed:[...old.keys()].filter(id=>!next.has(id)),
   changed:[...next.keys()].filter(id=>old.has(id)&&next.get(id)?.sha256!==old.get(id)?.sha256)}];
 }));
 return {scope:'local-inventories',...delta,objects};
}

export function checkOrigin(origin:unknown){
 requireOk(origin==='http://127.0.0.1:54321'||origin==='http://127.0.0.1:54321/','LOCAL_ONLY');
}
// A dedicated, non-proxied GET. Never load dotenv, select an ambient backend or follow redirects.
function localReader(){
 requireOk(process.env.NODE_ENV!=='production','LOCAL_ONLY');
 const config=row(JSON.parse(fs.readFileSync(localConfig,'utf8')));
 checkOrigin(config.supabaseUrl);
 const apiKey=text(config.serviceRoleKey);
 return async(table:string,query:Record<string,string>)=>new Promise<Row[]>((resolve,reject)=>{
  const fail=()=>reject(Error('SNAPSHOT_LOCAL_READ_FAILED'));
  const req=http.get({hostname:'127.0.0.1',port:54321,agent:false,path:'/rest/v1/'+table+'?'+new URLSearchParams(query),
   headers:{apikey:apiKey,Authorization:'Bearer '+apiKey,Accept:'application/json'}},response=>{
   if(response.statusCode!==200){response.resume();fail();return;}
   const chunks:Buffer[]=[];let size=0;
   response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>16*1024*1024){req.destroy();fail();}else chunks.push(chunk);});
   response.on('error',fail);
   response.on('end',()=>{try{resolve(array(JSON.parse(Buffer.concat(chunks).toString('utf8'))).map(row));}catch{fail();}});
  });
  req.on('error',fail);req.setTimeout(10_000,()=>{req.destroy();fail();});
 });
}
export async function collectRelease(read:ReturnType<typeof localReader>,expected:number){
 const load=async()=>{
  const releases=await read('commerce_config_releases',{select:'id,release_version,manifest,manifest_sha256',is_current:'eq.true',status:'eq.published',limit:'2'});
  requireOk(releases.length===1,'CURRENT_NOT_UNIQUE');
  const r=releases[0],active=current({releaseId:r.id,releaseVersion:r.release_version,manifest:r.manifest,manifestSha256:r.manifest_sha256});
  requireOk(active.releaseVersion===expected,'VERSION_CHANGED');return active;
 };
 const first=await load(),m=first.manifest;
 const get=async(k:keyof typeof tables,ids:string[])=>ids.length?read(tables[k],{select:columns[k],id:'in.('+ids.map(uid).join(',')+')'}):[];
 const [cardVersions,prompts,knowledge,routes]=await Promise.all([
  get('cardVersions',m.cardVersionIds),get('prompts',m.promptVersionIds),get('knowledge',m.knowledgeDocumentIds),get('routes',m.operationRouteIds),
 ]);
 const cards=await get('cards',unique(cardVersions.map(r=>uid(r.card_id))));
 const snapshot=buildSnapshot({current:first,cardVersions,prompts,knowledge,routes,cards});
 requireOk(sha(first)===sha(await load()),'RELEASE_CHANGED');
 return snapshot;
}
export function logPath(value:string,dir=false){
 requireOk(path.isAbsolute(value)&&!/^[/\\]{2}/.test(value)&&!value.slice(2).includes(':'),'LOG_PATH');
 const base=fs.realpathSync.native(logs),target=path.resolve(value);
 function inside(candidate:string){
  const relative=path.relative(base,candidate);
  requireOk(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative),'LOG_PATH');
 }
 inside(target);
 let at=base;
 for(const name of path.relative(base,target).split(path.sep)){
  at=path.join(at,name);requireOk(!fs.lstatSync(at).isSymbolicLink(),'LOG_LINK');
 }
 const real=fs.realpathSync.native(target);inside(real);
 const info=fs.statSync(real);
 requireOk(dir?info.isDirectory():info.isFile()&&path.extname(real)==='.json'&&info.size<=50*1024*1024,'LOG_TARGET');
 return real;
}
export function parseArgs(args:string[]){
 const values=new Map<string,string>();
 for(let i=0;i<args.length;i++){
  const k=args[i];
  requireOk(['--local','--offline','--expect-version','--compare','--out-dir'].includes(k)&&!values.has(k),'ARGUMENTS');
  const value=k==='--local'?'yes':args[++i];
  requireOk(value&&!value.startsWith('--'),'ARGUMENTS');values.set(k,value);
 }
 const local=values.has('--local'),offline=values.get('--offline'),expected=values.get('--expect-version'),output=values.get('--out-dir');
 requireOk(local!==Boolean(offline)&&local===Boolean(expected)&&(local||!output),'ARGUMENTS');
 if(local)requireOk(/^[1-9]\d*$/.test(expected!)&&Number.isSafeInteger(Number(expected)),'ARGUMENTS');
 return {local,offline,expected:Number(expected),output,compare:values.get('--compare')};
}
export const freshJsonOptions={flag:'wx',mode:0o600,encoding:'utf8'} as const;
async function main(){
 const args=parseArgs(process.argv.slice(2));
 const open=(p:string)=>readInventory(JSON.parse(fs.readFileSync(logPath(p),'utf8')));
 const before=args.compare?open(args.compare):null;
 const dir=args.output?logPath(args.output,true):null;
 const active=args.local?readInventory(await collectRelease(localReader(),args.expected)):open(args.offline!);
 const x=active.snapshot;
 const delta=before?compareInventories(before,active):undefined;
 if(dir&&x){
  const name='commerce-release-v'+x.current.releaseVersion+'-'+x.sha256.slice(0,16)+'.json';
  fs.writeFileSync(path.join(logPath(dir,true),name),JSON.stringify(x,null,2)+'\n',freshJsonOptions);
 }
 console.log(JSON.stringify({version:active.compact.version,counts:x?.counts,sha256:x?.sha256,omittedMedia:x?.omissions.length,delta,written:Boolean(dir),targetModelsChecked:false},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(error=>{
  const code=error?.code==='EEXIST'?'SNAPSHOT_OUTPUT_EXISTS':String(error?.message);
  console.error(/^SNAPSHOT_[A-Za-z0-9_]+$/.test(code)?code:'SNAPSHOT_READ_OR_VALIDATION_FAILED');process.exitCode=1;
 });
}
