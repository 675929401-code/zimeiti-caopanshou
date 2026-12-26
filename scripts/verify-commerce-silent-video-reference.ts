import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import type {Asset} from '../src/commerce/server/assets';
import {isPublicVideoAssetUrl} from '../src/lib/video-public-url';

// Execute the real module with an in-memory order, asset, signing key and COS.
// No runtime data directory, SQLite handle, provider SDK or network is opened.
const compiled=ts.transpileModule(readFileSync('src/commerce/server/media-reference.ts','utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},
}).outputText;
const bytes=Buffer.from('saved-silent-asset'),upstream='https://vendor.invalid/original-with-audio.mp4';
const saved='https://our-storage.invalid/saved-without-audio.mp4';
const original:Asset={id:'asset-1',owner:'owner-a',jobId:'job-1',name:'saved.mp4',source:'generated',type:'video/mp4',
 size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),createdAt:1,providerReferenceUrl:upstream};
const order={id:original.jobId,owner:original.owner,input:{kind:'video',generateAudio:false}};
let current=original,source:unknown=order,uploads=0,lookups=0,statusChecks=0,ready=false,intent:unknown;
const media={} as typeof import('../src/commerce/server/media-reference');
const modules:Record<string,unknown>={
 'node:crypto':crypto,'node:path':path,'node:fs/promises':{readFile:async()=>Buffer.alloc(32,1)},
 '../../lib/video-public-url':{isPublicVideoAssetUrl},
 './store':{
  runtimeDir:()=>'/memory',transaction:(run:()=>void)=>run(),
  get:(bucket:string,id:string,owner:string)=>{
   if(bucket==='settings')return {origin:'https://our-site.invalid'};
   assert.equal(owner,original.owner);
   if(bucket==='jobs'){lookups++;assert.equal(id,original.jobId);return source;}
   assert.equal(bucket,'provider-reference-intents');return intent;
  },
  put:(bucket:string,id:string,owner:string,value:unknown)=>{assert.equal(bucket,'provider-reference-intents');intent=value;},
  remove:(bucket:string)=>{assert.equal(bucket,'provider-reference-intents');intent=undefined;},
 },
 './assets':{
  readAsset:(id:string,owner:string)=>id===current.id&&owner===current.owner?{...current}:undefined,
  assertAssetIntegrity:async(asset:Asset)=>assert.equal(asset.sha256,original.sha256),
  assetBytes:async()=>bytes,
  mutateAsset:async(owner:string,id:string,update:(value:Asset)=>Promise<Asset>)=>{
   assert.equal(owner,original.owner);assert.equal(id,original.id);
   current=await update({...current});return current;
  },
 },
 '../../storage/object':{storageManager:{
  getStatus:async()=>{statusChecks++;return {initializedProviders:ready?['tencent_cos']:[]};},
  upload:async(data:Buffer,name:string,type:string)=>{
   uploads++;assert.equal(data,bytes);assert.equal(name,original.sha256+'.mp4');assert.equal(type,'video/mp4');
   return {provider:'tencent_cos',url:saved,key:'bridge/'+name,isPublic:true,size:data.length};
  },
 }},
};
runInNewContext(compiled,{exports:media,Buffer,URL,require:(name:string)=>{
 if(!Object.hasOwn(modules,name))throw Error('Unexpected dependency '+name);
 return modules[name];
}});

async function main(){
 await assert.rejects(()=>media.preflightProviderReference(original),/存储服务尚未就绪/);
 ready=true;
 await media.preflightProviderReference(original);
 assert.equal(uploads,0);assert.equal(statusChecks,2);
 const signed=await media.referenceUrl(original);
 assert(signed.startsWith('https://our-site.invalid/api/commerce/media-reference/'));
 assert.equal((await media.verifyReference(signed.split('/').at(-1)!))?.id,original.id);
 assert.equal((await media.ensureProviderReference(original)).providerReferenceUrl,saved);
 assert.equal(uploads,1);assert.equal(intent,undefined);
 const prior=lookups;
 source=undefined;
 await media.preflightProviderReference(original);
 assert.equal(await media.referenceUrl(original),saved);
 assert.equal((await media.ensureProviderReference(original)).providerReferenceUrl,saved);
 assert.equal(uploads,1);assert.equal(lookups,prior);

 // A stale browser copy may still hold the old URL. Read the live asset and
 // check its own job and owner; a missing or mismatched order cannot authorize it.
 current=original;
 for(source of [undefined,{...order,owner:'another',input:{kind:'video',generateAudio:true}},
   {...order,id:'another',input:{kind:'video',generateAudio:true}},{...order,input:{kind:'image'}}]){
  assert.notEqual(await media.referenceUrl(original),upstream);
 }
 for(const generateAudio of [true,undefined]){
  source={...order,input:{kind:'video',generateAudio}};
  assert.equal(await media.referenceUrl(original),upstream);
  assert.equal((await media.ensureProviderReference(original)).providerReferenceUrl,upstream);
 }
 source=order;
 const start=lookups;
 for(current of [{...original,type:'image/png'},{...original,type:'audio/wav'},{...original,source:'upload' as const}]){
  assert.equal(await media.referenceUrl(current),upstream);
  assert.equal((await media.ensureProviderReference(current)).providerReferenceUrl,upstream);
 }
 assert.equal(lookups,start);assert.equal(uploads,1);
 current=original;
 await assert.rejects(()=>media.referenceUrl({...original,sha256:'stale'}),/身份已变化/);
 await assert.rejects(()=>media.ensureProviderReference({...original,owner:'another'}),/身份已变化/);
 console.log(JSON.stringify({pass:true,simulatedUploads:uploads,networkCalls:0,databaseWrites:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
