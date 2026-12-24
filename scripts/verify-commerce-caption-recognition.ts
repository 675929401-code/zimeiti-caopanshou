import assert from 'node:assert/strict';
import {constants,readFileSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as captions from '../src/commerce/shared/member-captions';

const {fitRecognizedCaptions,renderSrt,parseSubtitles}=captions;
const valid={start:0.08,end:1.12,text:'先看这里'};
const tail={start:7.21,end:10.21,text:'拿起来试试'};
const clipped={...tail,end:10};
assert.deepEqual(fitRecognizedCaptions([valid,tail],10),[valid,clipped]);
assert.equal(tail.end,10.21);
assert.deepEqual(fitRecognizedCaptions([valid],20),[valid]);
assert.deepEqual(fitRecognizedCaptions([{start:-1,end:0.5,text:'短片'}],0.0874),[{start:0,end:0.087,text:'短片'}]);
assert.deepEqual(fitRecognizedCaptions([null,{},[tail],{...tail,start:NaN},{...tail,end:Infinity},{...tail,start:10},
  {...tail,end:-1},{...tail,end:7.21},{...tail,start:9.9999},{...tail,text:'  '},{...tail,start:-2,end:-1}],10),[]);
for(const duration of [0,-1,NaN,Infinity])assert.deepEqual(fitRecognizedCaptions([valid],duration),[]);
assert.deepEqual(parseSubtitles(renderSrt(fitRecognizedCaptions([tail,valid],10))),[valid,clipped]);

// Run the actual route with fake authorization, files, child processes and assets.
// No interpreter, media tool, network, application database or wallet is touched.
const route=ts.transpileModule(readFileSync('src/app/api/commerce/studio/captions/route.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},
}).outputText;
type Reply={status:number;body:{recognitionReady?:boolean;error?:string;srt?:string;count?:number;sourceAssetId?:string;speech?:{rows:captions.Caption[]}}};
type Handler=(request:{json:()=>Promise<unknown>})=>Promise<Reply>;
const handlers={} as {GET:Handler;POST:Handler};
const checked=new Set<string>();
let auth='ok',missing='',empty='',denied='',stamp='10.00',stored=0,spawned=0,ffmpeg=0,failImport=false;
let output:unknown={language:'zh',rows:[valid,tail,{start:10,end:11,text:'片外'}]};
const env={COMMERCE_DOCUMENT_PYTHON:path.resolve('isolated','python.exe'),COMMERCE_WHISPER_MODEL:path.resolve('isolated','speech')};
const evidence={id:'a',assetId:'owned',sha256:'digest',hasAudioTrack:true,durationSeconds:10};
const mocks:Record<string,unknown>={
 'node:fs':{constants},'node:path':path,'node:crypto':crypto,'node:child_process':{execFile:()=>assert.fail('unexpected process')},
 'node:util':{promisify:()=>async(binary:string,args:string[])=>{
   spawned++;assert.equal(binary,env.COMMERCE_DOCUMENT_PYTHON);assert.equal(args[2],path.resolve('integrations/commerce-captions/recognize.py'));
   assert.equal(args[3],env.COMMERCE_WHISPER_MODEL);
   if(failImport)throw Object.assign(new Error('private'),{stderr:'ModuleNotFoundError: private'});
 }},
 'node:fs/promises':{
   stat:async(file:string)=>{checked.add(file);if(path.basename(file)===missing)throw Error('private '+file);
     return {isFile:()=>true,size:path.basename(file)===empty?0:123};},
   access:async(file:string)=>{if(path.basename(file)===denied)throw Error('private '+file);},
   mkdtemp:async()=>'fake',rm:async()=>{},writeFile:async()=>{},
   readFile:async(file:string)=>file.endsWith('segments.json')?JSON.stringify(output):Buffer.from('rendered'),
 },
 '@/commerce/server/auth':{requireIdentity:()=>{if(auth==='out')throw Error('unauthorized');return {id:'user'};},sameOrigin:()=>{}},
 '@/commerce/server/main-account-access':{authorizeCurrentCommerceIdentity:async()=>{if(auth==='blocked')throw Error('forbidden');}},
 '@/commerce/server/http':{json:(body:unknown,status=200)=>({body,status}),errorResponse:(e:Error)=>({body:{error:e.message},status:auth==='out'?401:auth==='blocked'?403:400})},
 '@/commerce/server/store':{runtimeDir:()=>'/mock'},'@/commerce/shared/member-captions':captions,
 '@/commerce/server/prompt-assist':{readAssist:()=>({preparation:{evidence}})},
 '@/commerce/server/assets':{
   readAsset:()=>({id:'owned',type:'video/mp4',name:'clip.mp4',sha256:'digest'}),
   assetBytes:async()=>Buffer.from('clip'),storeAsset:async()=>{stored++;return {id:'new'};},publicAsset:(value:unknown)=>value,
 },
 '@/commerce/server/media-tools':{runFFmpeg:async()=>{ffmpeg++;return 'Duration: 00:00:'+stamp+', start: 0';}},
};
runInNewContext(route,{Buffer,Error,process:{platform:'win32',env},exports:handlers,require:(id:string)=>{assert(id in mocks,id);return mocks[id];}});
const get=()=>handlers.GET({json:async()=>({})});
const post=(action:string,srt?:string)=>handlers.POST({json:async()=>({action,srt,assetId:'owned',highlight:'',projectId:'p'})});
async function main(){
  auth='out';assert.equal((await get()).status,401);
  auth='blocked';assert.equal((await get()).status,403);assert.equal(checked.size,0);
  auth='ok';assert.equal(JSON.stringify((await get()).body),'{"recognitionReady":true}');
  assert.deepEqual(checked,new Set([env.COMMERCE_DOCUMENT_PYTHON,path.resolve('integrations/commerce-captions/recognize.py'),
    path.join(env.COMMERCE_WHISPER_MODEL,'model.bin'),path.join(env.COMMERCE_WHISPER_MODEL,'tokenizer.json')]));
  for(const file of checked){missing=path.basename(file);assert.equal(JSON.stringify((await get()).body),'{"recognitionReady":false}');}
  const missingReply=await post('recognize');assert.equal(missingReply.status,503);assert.match(missingReply.body.error!,/识别程序或模型/);
  missing='';empty='model.bin';assert.equal((await get()).body.recognitionReady,false);
  empty='';denied='python.exe';assert.equal((await get()).body.recognitionReady,false);denied='';
  assert.equal(spawned,0);assert.equal(ffmpeg,0);
  const result=await post('recognize');assert.equal(result.status,200);assert.equal(result.body.count,2);
  assert.deepEqual(parseSubtitles(result.body.srt!),[valid,clipped]);
  assert.equal((await post('burn',renderSrt([tail]))).status,400);assert.equal(stored,0);
  assert.equal((await post('burn',result.body.srt)).status,200);assert.equal(stored,1);
  stamp='00.19';const short=await post('recognize');assert.deepEqual(parseSubtitles(short.body.srt!),[{...valid,end:0.19}]);
  stamp='00.07';assert.equal((await post('recognize')).status,422);
  stamp='10.00';failImport=true;const missingModule=await post('recognize');failImport=false;
  assert.equal(missingModule.status,503);assert(!JSON.stringify(missingModule).includes('private'));
  output={speech:{rows:[tail]},music:{status:'suggested',ranges:[]}};
  missing='model.bin';const reference=await post('recognize-reference');
  assert.equal(reference.status,200);assert.equal(reference.body.sourceAssetId,'owned');
  assert.equal(reference.body.speech!.rows[0].end,10.21);
  assert.equal(stored,1);
  console.log('PASS captions readiness, 10.21s overrun, short and invalid cues, manual burn rejection and reference evidence');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
