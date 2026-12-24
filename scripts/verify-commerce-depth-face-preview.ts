import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {act,createElement as h,Fragment} from 'react';
import {validateImageInput} from '../src/commerce/image-input-contract';
import {frameInput} from '../src/commerce/frame-extraction-types';
import {orderedModelCandidateIds} from '../src/commerce/server/prequote-model-selection';
import type {UIJob} from '../src/commerce/components/commerce-agent/runtime-ui';

// Exercise the real editor, quote confirmation, request lock and receipt handling.
// Only the HTTP boundary is simulated. No provider, wallet, or database is used.
async function test(){
  const load=createRequire(import.meta.url);
  const pnpm=path.resolve('node_modules/.pnpm'),folder=readdirSync(pnpm).find(name=>name.startsWith('jsdom@'));
  const {JSDOM}=load(folder?path.join(pnpm,folder,'node_modules/jsdom'):'jsdom');
  const dom=new JSDOM('<div id="fixture"></div>',{url:'http://localhost/'});
  const browser=dom.window as Window&typeof globalThis;
  const previous=new Map<string,PropertyDescriptor|undefined>();
  const sessionId=crypto.randomUUID(),sourceId=crypto.randomUUID(),faceId=crypto.randomUUID();
  const frameId=crypto.randomUUID(),resultId=crypto.randomUUID();
  const face={id:faceId,type:'image/png',slot:'person',url:'/api/commerce/assets/'+faceId,name:'目标人脸'};
  const session={id:sessionId,revision:3,config:{elementMode:true},assets:[face],sourceAsset:{id:sourceId,url:'/api/commerce/assets/'+sourceId},
    sourceSnapshot:{durationSeconds:12,width:720,height:1280}};
  let frames=0,quotes=0,orders=0,withdrawals=0,uploads=0,applied=0;
  let frame:any=null,quote:any,jobs:UIJob[]=[],loseReceipt=false;
  const unexpected:string[]=[];
  const response=(value:unknown)=>Response.json(value);
  const fakeFetch=async(url:string,options:RequestInit={})=>{
    const target=new URL(url,browser.location.href);
    const body=typeof options.body==='string'?JSON.parse(options.body):undefined;
    const headers=new Headers(options.headers);
    if(url==='/api/commerce/session')return response({user:{id:'owner'}});
    if(url==='/api/commerce/assets'&&options.method==='POST'){
      uploads++;return response({asset:{id:'long-frame',type:'image/png',name:'原帧'}});
    }
    if(url==='/api/commerce/assets')return response({assets:[]});
    if(url==='/api/commerce/conversations')return response({conversations:[],projects:[]});
    if(url==='/api/commerce/jobs?view=workspace')return response({jobs});
    if(url==='/api/commerce/wallet')return response({userId:'owner',cashCents:100,heldCents:0,availableCents:100});
    if(target.pathname==='/api/commerce/frame-extraction'){
      if(body){
        frames++;
        assert.equal(body.ownerId,'owner');
        const input=frameInput(body);
        assert.equal(input.assetId,sourceId);
        assert.equal(input.mode,'timestamp');assert.equal(input.requestedMs,0);assert.equal(input.remainingSlots,1);
        frame={id:crypto.randomUUID(),input,sourceAssetId:sourceId,status:'succeeded',frames:[{assetId:frameId,sourceAssetId:sourceId}]};
        throw Error('Lost frame response');
      }
      return response({ownerId:'owner',job:frame});
    }
    if(target.searchParams.get('action')==='withdraw'){withdrawals++;return response({state:'closed'});}
    if(url==='/api/commerce/quotes'){
      quotes++;
      assert.equal(headers.get('x-commerce-owner-key'),'owner');
      const checkout=JSON.parse(headers.get('x-commerce-checkout')!);
      assert.equal(checkout.taskId,session.id);assert.equal(checkout.revision,String(session.revision));
      assert.equal(body.modelId,undefined);
      validateImageInput(body,[{id:frameId,type:'image/png'},face]);
      assert.equal(body.skillId,'change-face');assert.equal(body.resolution,'1K');assert.equal(body.aspectRatio,'9:16');
      assert.match(body.prompt,/保留原发型/);
      assert.deepEqual(body.references,[{id:frameId,slot:'model'},{id:faceId,slot:'face'}]);
      quote={id:crypto.randomUUID(),checkout,inputFingerprint:'fingerprint',currency:'CNY',payableTotal:.30,
        model:{displayName:'换脸默认模型'},expiresAt:Date.now()+60000};
      return response({quote});
    }
    if(url==='/api/commerce/jobs'&&body){
      orders++;
      assert.equal(body.quoteId,quote.id);assert.equal(body.clientRequestId,quote.checkout.requestId);
      assert.equal(body.inputFingerprint,quote.inputFingerprint);
      const job:UIJob={id:crypto.randomUUID(),status:'running',assetIds:[],createdAt:orders,updatedAt:orders,
        configuration:{quoteId:quote.id},input:{...facePreviewInput(frameId,faceId,720,1280),requestId:quote.id},model:quote.model};
      jobs=[job];
      if(loseReceipt)throw Error('Lost paid response');
      return response({job});
    }
    unexpected.push(url);throw Error('Unexpected request');
  };
  const globals={window:browser,document:browser.document,location:browser.location,localStorage:browser.localStorage,
    Event:browser.Event,CustomEvent:browser.CustomEvent,fetch:fakeFetch,IS_REACT_ACT_ENVIRONMENT:true};
  for(const [name,value] of Object.entries(globals)){
    previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
  }
  browser.localStorage.setItem('auth_user',JSON.stringify({id:'owner'}));
  browser.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  browser.HTMLDialogElement.prototype.close=function(value=''){this.open=false;this.returnValue=value;this.dispatchEvent(new browser.Event('close'));};
  const oldCss=load.extensions['.css'];
  load.extensions['.css']=mod=>{mod.exports={};};
  const {DepthFacePreview,facePreviewInput,faceFrameMs,facePreviewJob}=load('../src/commerce/components/commerce-agent/depth-face-preview.tsx') as typeof import('../src/commerce/components/commerce-agent/depth-face-preview');
  const {useRuntime}=load('../src/commerce/components/commerce-agent/runtime-ui.tsx') as typeof import('../src/commerce/components/commerce-agent/runtime-ui');
  const {createRoot}=load('react-dom/client') as typeof import('react-dom/client');
  const area=browser.document.getElementById('fixture')!,root=createRoot(area);
  const video=browser.document.createElement('video');
  Object.defineProperties(video,{readyState:{value:3},videoWidth:{value:720},videoHeight:{value:1280},
    currentSrc:{value:new URL(session.sourceAsset.url,browser.location.href).href},pause:{value:()=>{}}});
  video.currentTime=62;
  Object.assign(browser.HTMLCanvasElement.prototype,{getContext:()=>({drawImage:()=>{}}),toBlob:(done:(b:Blob)=>void)=>done(new Blob(['test']))});
  function Harness(){
    const runtime=useRuntime(()=>{},'owner');
    const props={session:session as unknown as Parameters<typeof DepthFacePreview>[0]['session'],runtime,disabled:false,videoRef:{current:video},
      onApply:async(a:string,b:string)=>{assert.equal(a,faceId);assert.equal(b,resultId);applied++;}};
    return h(Fragment,null,h(DepthFacePreview,props),runtime.confirmation);
  }
  const render=()=>act(async()=>root.render(h(Harness)));
  const click=(label:string,twice=false)=>act(async()=>{
    const button=Array.from(area.querySelectorAll('button')).find(b=>b.textContent===label);
    assert.ok(button&&!button.disabled,'Missing '+label+' in '+area.textContent);
    button.click();if(twice)button.click();
  });
  const open=()=>act(async()=>{
    const details=area.querySelector('details')!;details.open=true;details.dispatchEvent(new browser.Event('toggle'));
  });
  try{
    assert.equal(faceFrameMs('1.005',12),1005);assert.throws(()=>faceFrameMs('12',12));assert.throws(()=>faceFrameMs('60',80));
    assert.throws(()=>faceFrameMs('-0.1',12));assert.throws(()=>faceFrameMs('0.0001',12));
    assert.throws(()=>facePreviewInput(faceId,faceId,720,1280));
    assert.equal(facePreviewInput(frameId,faceId,1920,1080).aspectRatio,'16:9');
    assert.equal(orderedModelCandidateIds({primaryModelId:'published-face',kindDefaultModelId:'other'}).selection,'operation-default');
    await render();await open();await click('按时间截帧',true);
    assert.equal(frames,1);assert.equal(quotes,0);assert.equal(orders,0);
    await click('按时间截帧');assert.equal(frames,1);
    await click('查看定妆图报价',true);assert.equal(quotes,1);assert.equal(orders,0);
    assert.match(area.textContent!,/换脸默认模型/);assert.match(area.textContent!,/0\.3000/);
    assert.match(area.textContent!,/元素替换会保留原范围/);
    await click('取消');assert.equal(orders,0);assert.equal(withdrawals,1);
    await click('查看定妆图报价');
    session.revision++;await render();await click('开始生成');
    assert.equal(orders,0);assert.equal(withdrawals,2);
    await click('查看定妆图报价');await click('开始生成');
    assert.equal(orders,1);assert.equal(applied,0);assert.equal(facePreviewJob(jobs,frameId,'another'),undefined);
    assert.match(area.textContent!,/刷新原任务/);
    jobs=[{...jobs[0],status:'succeeded',updatedAt:10,assetIds:[resultId]}];
    await click('刷新原任务');
    await click('采纳为人物参考',true);assert.equal(applied,1);
    await act(async()=>root.render(null));await render();await open();
    assert.match(area.textContent!,/采纳为人物参考/);assert.equal(orders,1);assert.equal(frames,1);
    loseReceipt=true;await click('重新报价出图');await click('开始生成');
    assert.equal(orders,2);assert.match(area.textContent!,/待核对/);
    await click('重新报价出图');assert.equal(orders,2);assert.equal(quotes,4);
    assert.match(area.textContent!,/先查原任务/);
    await act(async()=>root.render(null));session.sourceSnapshot.durationSeconds=75;
    await render();await open();await click('截取当前画面',true);
    assert.equal(uploads,1);assert.equal(frames,1);assert.equal(orders,2);
    await act(async()=>root.render(null));await render();await open();
    assert.match(area.textContent!,/原片 62 秒/);assert.deepEqual(unexpected,[]);
    console.log('PASS depth face preview: timestamp, frame recovery, long clip, quote, cancellation, revision, charge lock, adoption, remount, lost receipt');
  }finally{
    await act(async()=>root.unmount());dom.window.close();
    if(oldCss)load.extensions['.css']=oldCss;else delete load.extensions['.css'];
    for(const [name,value] of previous)if(value)Object.defineProperty(globalThis,name,value);else Reflect.deleteProperty(globalThis,name);
  }
}
void test().catch(e=>{console.error(e);process.exitCode=1;});
