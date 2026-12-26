import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const load=(name:string)=>readFileSync('src/commerce/components/commerce-agent/'+name+'.tsx','utf8');
const runtime=load('runtime-ui'),recovery=load('checkout-recovery');
function section(source:string,from:string,to:string){
 const start=source.indexOf(from),end=source.indexOf(to,start+1);
 assert(start>=0&&end>start,from);
 return source.slice(start,end);
}
// Execute the actual API reader, submit callback and scoped storage functions.
// No browser, server, payment or database access.
const source=[
 section(recovery,'type Kind=','const originalUrl='),
 section(runtime,'class VideoScriptRejected','export const statusLabel'),
 section(runtime,' const submit=useCallback(', '},[ready,refresh,ownerKey,approve])')+'});',
 'submit;',
].join('\n').replace(/^export /gm,'');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const message='当前视频模型最多接收 2000 字，保留分镜、素材和声音要求后仍有 2351 字。请缩短脚本后再生成，本次未创建付费任务。';
const origin='http://127.0.0.1:5000',ownerKey='fixture',quoteId=crypto.randomUUID();
const pointer=ownerKey+':checkout:v1:'+quoteId;
async function run(mode:string){
 const storage=new Map<string,string>(),requests:string[]=[];
 const localStorage={get length(){return storage.size;},key:(i:number)=>Array.from(storage.keys())[i],
   getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),
   removeItem:(key:string)=>{if(mode==='storage')throw Error('storage unavailable');storage.delete(key);}};
 const kind=mode==='image'?'image':'video';
 const submit=runInNewContext(compiled,{
  window:{location:{origin},dispatchEvent:()=>true},localStorage,URL,AbortSignal,Error,Event,crypto,
  useCallback:(callback:unknown)=>callback,ownerKey,ready:true,submitting:{current:false},requestKey:{current:null},
  setSending:()=>{},approve:async()=>true,setLocalJobId:()=>{},setJobs:()=>{},refresh:async()=>{},
  fetch:async(url:string,options:RequestInit)=>{
   requests.push(url);
   assert.equal(options.method,'POST');
   if(url==='/api/commerce/quotes'&&mode!=='quote'){
    const checkout=JSON.parse(new Headers(options.headers).get('x-commerce-checkout')!);
    return {ok:true,json:async()=>({quote:{id:quoteId,model:{displayName:'fixture'},checkout,inputFingerprint:'fixture',
      currency:'CNY',expiresAt:Date.now()+60000,payableTotal:1,billingUnit:'per_use'}})};
   }
   if(mode==='transport')throw Error(message);
   if(mode==='superseded')storage.set(pointer,JSON.stringify({...JSON.parse(storage.get(pointer)!),requestId:crypto.randomUUID()}));
   if(mode==='receipt'||mode==='success')return {ok:true,json:async()=>({job:{id:'job',input:{kind},
    configuration:{quoteId:mode==='success'?quoteId:'different'}}})};
   const error=mode==='unknown'?'提交失败':mode==='suffix'?message+'请稍后再试':mode==='number'?message.replace('2351','1800'):message;
   return {ok:false,status:mode==='server'?500:400,redirected:mode==='redirect',
    url:(mode==='external'?'https://another.invalid':origin)+url,headers:new Headers({'Content-Type':mode==='mime'?'text/plain':'application/json; charset=utf-8'}),
    json:async()=>mode==='conflict'?{error,job:{id:'another'}}:{error}};
  },
 }) as (input:{kind:string})=>Promise<unknown>;
 if(mode==='success')await submit({kind});
 else if(['known','quote','superseded','storage'].includes(mode))await assert.rejects(submit({kind}),{message});
 else await assert.rejects(submit({kind}),/提交结果待核对，请查原任务/);
 assert.equal(requests.filter(path=>path==='/api/commerce/jobs').length,mode==='quote'?0:1);
 assert.equal(requests.length,mode==='quote'?1:2);
 const keep=!['known','quote','success'].includes(mode);
 assert.equal(storage.has(pointer),keep,mode);
 if(keep){
  await assert.rejects(submit({kind}),/上次提交结果尚未核实/);
  assert.equal(requests.length,2);
 }
}
async function main(){
 for(const mode of ['known','quote','transport','server','unknown','suffix','number','image','redirect','external','mime','conflict',
   'receipt','superseded','storage','success'])await run(mode);
 console.log('PASS 16 checkout scenarios, 0 network calls, 0 wallet calls, no automatic re-submission');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
