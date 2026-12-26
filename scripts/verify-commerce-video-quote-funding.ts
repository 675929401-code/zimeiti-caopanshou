import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const subject={} as typeof import('../src/commerce/server/video-quote-funding');
const js=ts.transpileModule(readFileSync('src/commerce/server/video-quote-funding.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
let now=10_000,mode='low';
const timeouts:number[]=[],costs:string[]=[];
runInNewContext(js,{exports:subject,URL,Date:{now:()=>now},setTimeout,clearTimeout,AbortSignal:{timeout:(ms:number)=>{timeouts.push(ms);return AbortSignal.timeout(ms);}},require:(name:string)=>{
 if(name==='./models')return {assertMainGatewayReady:async()=>({key:'local',origin:'http://127.0.0.1:5000'})};
 assert.equal(name,'./video-source-billing');return {isWanInputMetered:(m:{wan:boolean})=>m.wan};
},fetch:async(url:URL,opts:RequestInit)=>{
 assert.equal(url.search,'?action=check-video-funding');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
 costs.push((opts.headers as Record<string,string>)['X-Commerce-Estimated-Cost']);
 if(mode==='network')throw Error('unavailable');
 return {ok:mode!=='http',json:async()=>({check:mode==='old'?'other':'video-funding',insufficient:mode==='low',
   status:mode==='enough'?'sufficient':mode==='low'?'insufficient':mode==='legacy'?undefined:'unknown'})};
}});
async function test(){
 const model={kind:'video',source:'main',wan:true,id:'fixture',configHash:'hash'};
 type Model=Parameters<typeof subject.checkVideoQuoteFunding>[0];
 const run=(patch:Record<string,unknown>={})=>subject.checkVideoQuoteFunding({...model,...patch} as unknown as Model,14.406);
 for(const other of [{source:'custom'},{kind:'image'},{wan:false}])await run(other);
 assert.equal(costs.length,0);
 await assert.rejects(run(),/渠道额度不足，尚未扣款/);
 for(mode of ['network','http','old','unknown','legacy']){
   await assert.rejects(run(),/渠道额度不足/);
   await run({configHash:'new-'+mode});
 }
 mode='enough';await run();
 assert.equal(costs.length,12);assert(costs.every(cost=>cost==='14.406'));
 const line={...model,protocol:'toapis_video',configHash:'hash-a',billingUnit:'output_second',secondRates:{cost:{'480p':0.25,'720p':0.5}}};
 const check=(patch:Record<string,unknown>={},seconds=4)=>subject.videoDirectoryFunding({...line,...patch} as unknown as Model,seconds);
 for(const patch of [{protocol:'secure_skill_video'},{wan:false},{billingUnit:'per_use'}])assert.equal(await check(patch),'not-applicable');
 for(const patch of [{secondRates:undefined},{secondRates:{cost:{low:0}}}])assert.equal(await check(patch),'unknown');
 assert.equal(costs.length,12);
 mode='low';
 assert.deepEqual(await Promise.all([check(),check()]),['insufficient','insufficient']);
 assert.equal(costs.length,13);assert.equal(costs.at(-1),'1');
 mode='enough';assert.equal(await check({configHash:'hash-b'}),'sufficient');
 mode='network';assert.equal(await check({configHash:'hash-c'}),'unknown');
 mode='enough';await run(line);assert.equal(await check(),'sufficient');assert.equal(costs.length,16);
 const catalog={protocol:undefined,provider:'toapis',modelName:'wan3.0-video-prime',internalModelId:'toapis-wan3-0-video-prime',
  capabilities:{billsInputVideoSeconds:true},configHash:'catalog',secondRates:{cost:{'480p':.3598,'720p':.7203,'1080p':1.4399}}};
 for(const mismatch of [{provider:'secure_skill_wan3_video'},{protocol:'secure_skill_wan3_video'},{capabilities:{}},
   {modelName:'other'},{kind:'image'},{source:'custom'},{billingUnit:'per_use'}])assert.equal(await check({...catalog,...mismatch}),'not-applicable');
 assert.equal(costs.length,16);
 for(mode of ['network','http','old','unknown','legacy']){
   assert.equal(await check(catalog),'unknown');now+=2100;
 }
 assert.equal(costs.length,21);assert.equal(costs.at(-1),'1.4392');
 mode='low';
 assert.deepEqual(await Promise.all([check(catalog,8),check(catalog,8)]),['insufficient','insufficient']);
 assert.equal(await check(catalog,8),'insufficient');assert.equal(costs.length,22);assert.equal(costs.at(-1),'2.8784');
 // A shorter, cheaper request can be funded independently. Its success does not release the higher tier.
 mode='enough';assert.equal(await check(catalog,2),'sufficient');assert.equal(costs.at(-1),'0.7196');
 assert.equal(await check(catalog,0),'unknown');assert.equal(await check(catalog,8),'insufficient');
 now+=30_001;mode='network';assert.equal(await check(catalog,8),'insufficient');
 assert.equal(costs.length,24);assert.equal(await check(catalog,8),'insufficient');assert.equal(costs.length,24);
 now+=2001;mode='enough';assert.equal(await check(catalog,8),'sufficient');
 now+=5001;mode='low';assert.equal(await check(catalog,2),'insufficient');
 mode='network';assert.equal(await check(catalog,8),'insufficient');
 now+=300_001;assert.equal(await check(catalog,8),'unknown');
 mode='enough';await run({...line,...catalog});assert.equal(costs.at(-1),'14.406');
 assert.equal(await check({...catalog,configHash:'standard',modelName:'wan3.0-video',internalModelId:'toapis-wan3-0-video',
   secondRates:{cost:{'480p':14.406/4}}}),'sufficient');
 assert(timeouts.every(ms=>ms>3500&&ms<=5500));
 console.log('PASS video funding preflight, unknown vs low, expiry, recovery, minimum tiers, concurrency, config change, independent checkout, zero orders');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
