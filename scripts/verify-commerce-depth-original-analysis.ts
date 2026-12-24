import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {runInNewContext} from 'node:vm';
import {act,createElement,type ComponentType} from 'react';
import ts from 'typescript';
import {buildShotTiming} from '../src/commerce/shared/depth-shot-timing';

async function test(){
 const catalog=JSON.parse(readFileSync('src/features/commerce-studio/member-skill-catalog.json','utf8')) as {id:string;route:string;detail:string}[];
 const entry=catalog.find(s=>s.id==='replicate-video')!;
 assert.equal(entry.route,'/toolbox/depth-video-clone?choose=1');
 assert.equal(catalog.find(s=>s.id==='reverse-video')?.route,'/toolbox/hot-video-remix?mode=shots');
 assert.match(entry.detail,/一条参考音/);assert.match(entry.detail,/分别报价/);
 const actions=readFileSync('src/commerce/components/commerce-agent/creative-skill.tsx','utf8');
 for(const mode of ['shots','original','depth','elements'])assert.ok(actions.includes("start('"+mode+"')"));
 assert.match(actions,/四种方式都可带入一条原片和一条参考音/);
 const load=createRequire(import.meta.url);
 const pnpm=path.resolve('node_modules/.pnpm'),folder=readdirSync(pnpm).find(x=>x.startsWith('jsdom@'));
 const {JSDOM}=load(folder?path.join(pnpm,folder,'node_modules/jsdom'):'jsdom');
 const dom=new JSDOM('<div id="fixture"></div>',{url:'http://localhost/'});
 const browser=dom.window as Window&typeof globalThis;
 const prior=new Map<string,PropertyDescriptor|undefined>();
 for(const [name,value] of Object.entries({window:browser,document:browser.document,IS_REACT_ACT_ENVIRONMENT:true})){
  prior.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
  Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
 }
 const {createRoot}=load('react-dom/client') as typeof import('react-dom/client');
 const area=browser.document.getElementById('fixture')!;
 const root=createRoot(area);
 const timers=new Map<number,()=>void>(),workspaceInputs=new Map<string,string>();
 let sequence=0,now=Date.now(),submit=0,quoted=0,opens=0,prepares=0,applied=0,busy=false,received:any;
 const generic={revision:1,referenceFirst:true,originalApproach:true,history:[],references:[],createdAt:now};
 const depth=(source:string)=>({id:'depth',sourceAssetId:source,sourceAsset:{id:source},sourceSha256:'hash-'+source,config:{duration:10},references:[{id:'img',slot:'product'}]});
 const projects=new Map<string,any>();
 const makeProject=(id:string,assetId:string)=>({...generic,id,referenceVideo:{assetId,sha256:'hash-'+assetId}});
 const complete=(p:any)=>{
  p.breakdownJobId='job-'+p.id;p.breakdown={sourceDurationSeconds:10,script:'仅作对照的原句',shots:[{start:0,end:10,action:'向前走',camera:'特写'}],uncertainties:[]};
  p.activeJobId=undefined;p.activeStage=undefined;p.activeJob=undefined;p.revision++;
 };
 let lowCash=false,planRequests=0;
 const timings:unknown[]=[];
 let project:any,planState:any={state:'none'},planSubmits=0,planQuotes=0;
 const fakeApi=async(url:string,body?:any)=>{
  if(url==='/api/commerce/depth-video-clones/rewrite'){
   planRequests++;assert.equal(body.purpose,'original-plan');assert.equal(body.sessionId,'depth');
   assert.ok(body.jobId==='job-'+body.projectId);assert.ok(!('source' in body)&&!('prompt' in body));
   if(body.projectId!=='p'){assert.equal(body.action,'read');return {result:{state:'none'}};}
   if(body.action==='quote'){
    assert.equal(body.useImages,true);
    planQuotes++;planState={imageCount:1,imageRoles:['商品'],state:'quoted',quoteId:'q2',fingerprint:'f2',matches:true,model:'文字脚本模型',amount:.08,expiresAt:Date.now()+45000};
   }else if(body.action==='withdraw'){
    assert.equal(body.quoteId,'q2');planState={state:'none'};
   }else if(body.action==='confirm'){
    assert.equal(body.quoteId,'q2');assert.equal(body.fingerprint,'f2');planSubmits++;
    planState={state:'running',jobId:'script-1',blocked:true};
    throw Error('lost plan submission reply');
   }else assert.equal(body.action,'read');
   return {result:structuredClone(planState)};
  }
  if(url.endsWith('?view=projects'))return {projects:[...projects.values()].map(p=>({id:p.id,sourceAssetId:p.referenceVideo.assetId,
    activeStage:p.activeStage,breakdownJobId:p.breakdownJobId,originalApproach:p.originalApproach,preparationStatus:p.preparation?.status,createdAt:p.createdAt}))};
  if(url.includes('prompt-assist?id='))return {session:structuredClone(projects.get(url.split('=')[1]))};
  if(url.includes('/quotes?id='))return {quote:{id:'q',operationId:'prompt-assist.breakdown',jobId:'job-p',expiresAt:now+90000}};
  if(url==='/api/commerce/jobs'){
   ++submit;assert.equal(body.quoteId,'q');assert.equal(body.inputFingerprint,'f');assert.ok(body.clientRequestId);
   project.activeStage='breakdown';project.activeJobId='job-p';project.activeJob={id:'job-p',status:'running'};project.history=['job-p'];project.revision++;
   throw Error('lost POST acknowledgement');
  }
  assert.equal(url,'/api/commerce/prompt-assist');
  switch(body?.action){
   case 'open-reference':
    opens++;assert.equal(body.approach,'original');assert.deepEqual(Object.keys(body.initialMedia),['videoAssetId']);
    assert.match(body.newRequestId,/^[a-f0-9-]{36}$/);
    project=makeProject('p',body.initialMedia.videoAssetId);projects.set('p',project);break;
   case 'prepare-reference':
    prepares++;assert.equal(body.id,project.id);project.preparation={status:'queued'};project.revision++;break;
   case 'quote':
    quoted++;assert.equal(body.stage,'breakdown');assert.equal(body.id,project.id);
    return {quote:{id:'q',inputFingerprint:'f',operationId:'prompt-assist.breakdown',stage:'breakdown',currency:'CNY',
      model:{displayName:'原片分析模型'},payableTotal:.05,expiresAt:now+90000}};
   default:throw Error('Unexpected action');
  }
  return {session:structuredClone(project)};
 };
 const moduleExports:Record<string,unknown>={};
 const source=readFileSync('src/commerce/components/commerce-agent/depth-original-analysis.tsx','utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const deps:Record<string,unknown>={
  './commerce-wallet':{useCommerceQuoteCash:(id?:string,amount?:number)=>({
    cash:null,insufficient:!!id&&lowCash,checking:false,notice:id?'余额提示 '+amount:'',refresh:()=>{lowCash=false;},
  })},
  '../../shared/depth-shot-timing':{buildShotTiming},
  './depth-breakdown-view':{DepthBreakdownView:({breakdown}:any)=>createElement('p',{},breakdown.script)},
  react:load('react'),'react/jsx-runtime':load('react/jsx-runtime'),'./runtime-ui':{api:fakeApi},
  '../../shared/transient-workspace':{workspaceInputs},'./depth-original-analysis.module.css':{default:{}},
  './use-job-wallet-refresh':{useJobWalletRefresh:()=>{}},'@/lib/payment-wallet-client':{invalidatePaymentWallet:()=>{}},
 };
 runInNewContext(compiled,{exports:moduleExports,require:(k:string)=>{assert.ok(deps[k],k);return deps[k];},
  setTimeout:(fn:()=>void,ms:number)=>{const key=++sequence;if(ms===2500)timers.set(key,fn);return key;},
  clearTimeout:(key:number)=>timers.delete(key),localStorage:browser.localStorage,sessionStorage:browser.sessionStorage,Error,TextEncoder,crypto});
 const Component=moduleExports.DepthOriginalAnalysis as ComponentType<Record<string,unknown>>;
 const render=async(session:any,draftDuration?:number|null)=>act(async()=>root.render(createElement(Component,{
  session,draftDuration,disabled:false,runtime:{refresh:async()=>{}},save:async()=>session,onBusy:(b:boolean)=>{busy=b;},
  onTiming:async(t:unknown)=>{timings.push(t);},onApply:async(a:unknown)=>{received=a;applied++;},onNotice:()=>{},
 })));
 const btn=(name:string)=>{const el=[...area.querySelectorAll('button')].find(b=>b.textContent===name);assert.ok(el,name+' missing: '+area.textContent);return el;};
 const click=async(label:string,twice=false)=>act(async()=>{
  const b=btn(label);assert.ok(!b.disabled);b.click();if(twice)b.click();
  await new Promise(r=>setTimeout(r,15));
 });
 const tick=async()=>act(async()=>{const fn=[...timers.values()][0];assert.ok(fn,'missing read-only status check');fn();});
 const input=async(text:string)=>act(async()=>{
  const field=area.querySelector('textarea')!;
  Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype,'value')!.set!.call(field,text);
  field.dispatchEvent(new browser.Event('input',{bubbles:true}));
 });
 try{
  const s=depth('video');
  await render(s);assert.equal(opens,0);assert.equal(submit,0);
  await click('分析原视频脚本',true);
  assert.equal(opens,1);assert.equal(prepares,1);assert.equal(quoted,0);
  project.preparation.status='succeeded';await tick();
  assert.equal(quoted,1);assert.equal(submit,0);assert.match(area.textContent!,/0.0500/);
  await click('取消');assert.equal(submit,0);
  lowCash=true;await click('获取分析报价');assert.ok(btn('确认费用并分析').disabled);await click('重新核对余额');await render(s);project.revision++;
  await click('确认费用并分析');assert.equal(submit,0,'stale quote cannot submit');
  await click('获取分析报价');await click('确认费用并分析',true);
  assert.equal(submit,1);assert.equal(busy,false);assert.equal(browser.sessionStorage.length,0);
  await render(depth('other'));assert.doesNotMatch(area.textContent!,/原任务回执|仅作对照/);
  await render(s);assert.equal(submit,1);assert.equal(opens,1);
  complete(project);await tick();
  assert.match(area.textContent!,/仅作对照的原句/);
  const field=area.querySelector('textarea')!;
  assert.equal(field.value,'','do not prefill a template as if generated');
  assert.ok(btn('确认使用重构方案').disabled);
  lowCash=true;await click('生成超越脚本',true);
  assert.ok(btn('确认费用并生成超越脚本').disabled);assert.match(area.textContent!,/余额提示 0.08/);assert.match(area.textContent!,/发送 1 张参考图（商品）/);
  await click('重新核对余额');await render(s);assert.ok(!btn('确认费用并生成超越脚本').disabled);
  assert.equal(planQuotes,1);assert.equal(planSubmits,0);assert.match(area.textContent!,/0.0800/);
  await click('取消脚本报价');assert.equal(planSubmits,0);
  await click('生成超越脚本');await click('确认费用并生成超越脚本',true);
  assert.equal(planSubmits,1);assert.equal(planQuotes,2);assert.equal(applied,0);
  assert.match(area.textContent!,/查询超越脚本原任务/);
  await click('查询超越脚本原任务');
  planState={state:'unknown',jobId:'script-1',blocked:true,message:'待核对'};
  await tick();assert.match(area.textContent!,/待核对/);assert.equal(timers.size,0);
  assert.ok(!area.querySelector('[data-depth-script-start]'));
  const generated='先让杯沿压住镜头，再让手向后移动，最后揭开背景。';
  planState={state:'ready',jobId:'script-1',matches:true,script:generated};
  await click('查询超越脚本原任务');
  assert.equal(field.value,'');assert.equal(applied,0);
  await click('填入下方方案');assert.equal(field.value,generated);
  assert.equal(planSubmits,1);assert.equal(applied,0);
  await render(depth('other'));assert.ok(!area.textContent!.includes(generated));
  await render(s);assert.equal(area.querySelector('textarea')!.value,generated);
  assert.equal(planSubmits,1);assert.equal(submit,1);
  assert.equal(applied,0);
  await input('   ');assert.ok(btn('确认使用重构方案').disabled);
  await input('文'.repeat(1201));assert.ok(btn('确认使用重构方案').disabled);
  await input('先给结局，再用侧面镜头揭示误会。');
  await click('确认使用重构方案',true);assert.equal(applied,1);
  assert.equal(received.plan,'先给结局，再用侧面镜头揭示误会。');
  assert.equal(received.projectId,'p');assert.equal(received.jobId,'job-p');
  await render(depth('other'));assert.equal(area.querySelector('textarea'),null);
  const existing={...makeProject('previous','video'),originalApproach:false,references:[{id:'product'}]};complete(existing);projects.set('previous',existing);
  await render(s);assert.equal(area.querySelector('textarea'),null,'choose explicitly between two projects');
  await act(async()=>{const select=area.querySelector('select')!;select.value='previous';select.dispatchEvent(new browser.Event('change',{bubbles:true}));});
  assert.ok(area.querySelector('textarea'));assert.equal(submit,1);
  await input('手写的结构，不需要先付费。');assert.equal(planSubmits,1);
  existing.referenceVideo.sha256='different';await click('确认使用重构方案');assert.equal(applied,1);assert.match(area.textContent!,/原片已变化/);
  await render(depth('other'));await render({...s,config:{...s.config,analysis:received}});
  assert.ok(btn('已确认重构方案').disabled);assert.equal(area.querySelector('textarea')!.value,received.plan);
  const committed={...s,config:{...s.config,analysis:received}};
  await render(committed,5);
  assert.ok(!btn('重新确认超越脚本').disabled);
  assert.match(area.textContent!,/5 秒 · @图片1 商品/);
  await render(committed,10);
  assert.ok(btn('已确认重构方案').disabled);
  const stale={...committed,references:[],config:{...committed.config,duration:5,analysis:{...received,reviewRequired:true}}};
  await render(stale,5);
  assert.ok(area.querySelector('[data-depth-plan-review]'));
  assert.match(area.textContent!,/重新确认不收脚本费/);
  assert.doesNotMatch(area.textContent!,/当前生成仍使用上次确认的方案/);
  assert.equal(area.querySelector('textarea')!.value,received.plan);
  await click('重新确认超越脚本',true);
  assert.equal(applied,2);assert.equal(received.reviewRequired,undefined);
  assert.equal(planSubmits,1);assert.equal(planQuotes,2);
  assert.equal(quoted,3);assert.equal(opens,1);assert.equal(submit,1);
  const requestsBefore=planRequests;
  const shotSource='shot-source',shotProject=makeProject('shots-project',shotSource) as any;
  complete(shotProject);
  shotProject.preparation={status:'succeeded',evidence:{durationSeconds:10,frames:[{id:'a',timeSeconds:2.5},{id:'b',timeSeconds:8.25}]}};
  Object.assign(shotProject.breakdown.shots[0],{frameIds:['a','b'],staging:{camera:'fixed',beats:[{frameId:'a',action:'grasp'},{frameId:'b',action:'lift'}]}});
  shotProject.originalApproach=false;
  projects.set(shotProject.id,shotProject);
  const shotSession={...depth(shotSource),config:{remixMethod:'shots',duration:10}};
  await render(shotSession);
  assert.match(area.textContent!,/仅作对照的原句/);
  assert.match(area.textContent!,/约2.5秒握住，约8.25秒举起/);
  assert.doesNotMatch(area.textContent!,/超越|改稿|重构执行方案/);
  assert.equal(area.querySelector('textarea'),null);
  await render(shotSession,null);
  assert.match(area.textContent!,/选择时长/);
  assert.equal(area.querySelector('[data-depth-timing-apply]'),null);
  await render(shotSession,5);assert.doesNotMatch(area.textContent!,/约8.25秒举起/);await click('应用动作时间表');
  assert.match(area.textContent!,/时长已变/);assert.equal(timings.length,0);
  await render(shotSession);
  shotProject.breakdownJobId='new-breakdown';
  await click('应用动作时间表');assert.equal(timings.length,0);assert.match(area.textContent!,/拆解已更新/);
  shotProject.preparation.evidence.frames[0].timeSeconds=3;
  await click('应用动作时间表');assert.equal(timings.length,0);
  await click('应用动作时间表',true);
  assert.equal(timings.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(timings[0])),{projectId:'shots-project',jobId:'new-breakdown',seconds:10,text:buildShotTiming(shotProject.breakdown,shotProject.preparation.evidence,10)});
  const boundShots={...shotSession,config:{...shotSession.config,shotTiming:timings[0]}};
  await render(boundShots);
  assert.ok(btn('已应用动作时间表').disabled);
  const duplicate=makeProject('another-analysis',shotSource);
  complete(duplicate);projects.set(duplicate.id,duplicate);
  await render(depth('other'));await render(boundShots);
  assert.equal(area.querySelector('select')!.value,'shots-project');
  await click('取消动作时间表',true);
  assert.equal(timings.length,2);assert.equal(timings[1],undefined);
  await render(depth('other'));projects.delete(shotProject.id);
  await render(boundShots);await click('取消动作时间表');
  assert.equal(timings.length,3);assert.equal(timings[2],undefined);
  await render({...boundShots,sourceAsset:null,sourceAssetId:null});
  await click('取消动作时间表');assert.equal(timings.length,4);assert.equal(timings[3],undefined);
  const unavailable={...depth('shot-source'),id:'no-evidence',config:{remixMethod:'shots',duration:10}};
  await render(unavailable);
  assert.match(area.textContent!,/无法提供/);assert.equal(area.querySelector('[data-depth-timing-apply]'),null);
  const longShot=makeProject('large-timing','long-clip') as any;
  complete(longShot);
  longShot.preparation={status:'succeeded',evidence:{durationSeconds:10,frames:Array.from({length:100},(_,i)=>({id:'frame-'+i,timeSeconds:i/10}))}};
  longShot.breakdown.shots=Array.from({length:100},(_,i)=>({start:i/10,end:(i+1)/10,frameIds:['frame-'+i],action:'手进入画面',camera:'固定机位近景'}));
  projects.set(longShot.id,longShot);
  await render({...depth('long-clip'),config:{remixMethod:'shots',duration:10}});
  assert.match(area.textContent!,/镜头100/);assert.match(area.textContent!,/缩短选段/);
  assert.ok(btn('应用动作时间表').disabled);
  assert.equal(planRequests,requestsBefore,'shots never reads or quotes an original script');
  assert.equal(submit,1);assert.equal(quoted,3);assert.equal(opens,1);
  const emptyShot={...depth('for-shots'),config:{remixMethod:'shots',duration:10}};
  await render(emptyShot);await click('分析原视频脚本',true);
  project.preparation.status='succeeded';await tick();
  assert.equal(quoted,4);assert.equal(opens,2);assert.equal(submit,1);
  await click('取消');assert.equal(submit,1);assert.equal(planRequests,requestsBefore);
  console.log('PASS isolated React: shots timing, stale binding removal, isolated script requests, prepare, quote/cancel, revision race, lost reply, original recovery, explicit history, paid plan, manual plan, source SHA, editable plan, apply and restore. No live APIs or orders.');
 }finally{
  await act(async()=>root.unmount());dom.window.close();
  for(const [key,descriptor] of prior)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
 }
}
void test().catch(e=>{console.error(e);process.exitCode=1;});
