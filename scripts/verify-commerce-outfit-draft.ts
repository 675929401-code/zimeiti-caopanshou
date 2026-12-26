// node --conditions=react-server --import tsx scripts/verify-commerce-outfit-draft.ts
// No model requests. The only non-fixture inputs are the read-only public discovery mirrors.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import type {CanvasDocument,CanvasNode} from '../src/commerce/shared/canvas-schema';
import type {Model} from '../src/commerce/server/models';
import type {WorkflowOutput} from '../src/commerce/server/workflow-inputs';
import {outfitTemplateId} from '../src/commerce/shared/discovery-template-slots';

const model=(kind:Model['kind'],capabilities:Model['capabilities']):Model=>({
 id:'fixture-'+kind,kind,source:'main',displayName:kind,publicPrice:1,costPrice:0,
 billingUnit:kind==='video'?'output_second':'per_use',configHash:'fixture',capabilities,
});
const scriptModel=model('agent',{imageParsing:true});
const gridModel=model('image',{supportsImageInput:true,maxReferenceImages:9,aspectRatios:['16:9'],resolutionOptions:['2K']});
const videoModel=model('video',{supportsImageInput:true,maxReferenceImages:9,supportsGenerateAudioToggle:true,
 nativeDurations:[5,15],defaultDuration:5,aspectRatios:['9:16'],resolutionOptions:['720p']});
const videoChoice={...videoModel,memberBilling:{unit:'output_second'},generationReady:true};
const directory={models:[{...videoChoice,id:'single-image',capabilities:{...videoChoice.capabilities,maxReferenceImages:1}},videoChoice]};

async function main(){
 const state=globalThis as typeof globalThis & {commerceDatabase?:{close():void};commerceConfigurationCache?:{checkedAt:number;value:unknown}};
 assert(!state.commerceDatabase,'Run this fixture in a fresh process');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-outfit-draft-'));
 process.env.COMMERCE_DATA_DIR=temp;
 process.env.COMMERCE_DISCOVERY_CATALOG||='F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/preview-runtime/commerce-discovery/catalog.json';
 process.env.SHARED_CONFIGURATION_ENABLED='1';
 state.commerceConfigurationCache={value:{paidJobsReady:false},checkedAt:Date.now()};
 let requests=0;
 globalThis.fetch=async()=>{requests++;throw Error('Offline fixture forbids network requests');};
 try{
  const {get,list,runtimeDir,db}=await import('../src/commerce/server/store');
  assert.equal(runtimeDir(),path.resolve(temp));
  const {storeAsset,readAsset,assertAssetIntegrity}=await import('../src/commerce/server/assets');
  const {discoveryCatalog,copyDiscoveryItem}=await import('../src/commerce/server/discovery');
  const {readMaterializedCanvasCertification}=await import('../src/commerce/server/discovery-canvas-certification');
  const {canvasQuoteInput,verifyWorkflowRoles,workflowInput,canvasJobInput}=await import('../src/commerce/server/workflow-inputs');
  const {validateCanvasJob}=await import('../src/commerce/server/jobs');
  const {selectDependencies}=await import('../src/commerce/server/workflow-selection');
  const {outfitLinks,outfitVideoDefaults,editableShotScript,addPortrait,analyzeVideoBranch,outfitBranch}=await import('../src/commerce/shared/outfit-storyboard');
  const {canvasVideoTransfer,checkStudio,dropObsoleteResults}=await import('../src/commerce/shared/canvas-studio');
  const {default:sharp}=await import('sharp');
  const owner=randomUUID(),other=randomUUID();
  const item=(await discoveryCatalog()).items.find(i=>i.id===outfitTemplateId);
  assert(item);
  const mirror=(ref:string)=>item.assets.find(a=>a.assetRef===ref)!.sha256;
  const create=(images:unknown,op:string=randomUUID(),account:string=owner)=>copyDiscoveryItem(account,outfitTemplateId,op,undefined,images);
  const pic=async(n:number)=>storeAsset(owner,await sharp({create:{width:320,height:320,channels:3,background:{r:15*n,g:90,b:140}}}).png().toBuffer(),'image/png','fixture-'+n+'.png');
  const personal:string[]=[];
  for(let n=1;n<=6;n++)personal.push((await pic(n)).id);
  const resultImage=(await pic(7)).id;
  const invalid=(images:unknown,code='INVALID_OUTFIT')=>assert.rejects(()=>create(images),{code});
  await invalid(personal);
  await invalid([personal[0],personal[0]]);
  await invalid('not-an-array');
  await invalid(['invalid-id'],'INVALID_ID');
  await invalid([randomUUID()],'SOURCE_IMAGE_REQUIRED');
  await assert.rejects(()=>create([personal[0]],randomUUID(),other),{code:'SOURCE_IMAGE_REQUIRED'});
  await assert.rejects(()=>copyDiscoveryItem(owner,outfitTemplateId,randomUUID(),personal[0],[]),{code:'INVALID_OUTFIT'});
  const damaged=await pic(8);
  fs.writeFileSync(path.join(temp,'assets',damaged.id),Buffer.from('fixture-only'));
  await assert.rejects(()=>create([damaged.id]),/不一致/);
  assert.equal(list('canvases',owner).length,0);
  assert.equal(list('canvases',other).length,0);
  const ownerDoc=(id:string)=>{const doc=get<CanvasDocument>('canvases',id,owner);assert(doc);return doc;};
  const owned=(id:string)=>{const asset=readAsset(id,owner);assert(asset);assert.equal(asset.owner,owner);return asset;};
  const operation=randomUUID();
  const seen=new Set<string>();
  for(const count of [0,1,2,3,4,5]){
   const requested=personal.slice(0,count),op=count===0?operation:randomUUID();
   const before=fs.readdirSync(path.join(temp,'assets')).length;
   const [copy,concurrent]=await Promise.all([create(requested,op),create(requested,op)]);
   assert.deepEqual(concurrent,copy);
   assert.deepEqual(await create(requested,op),copy);
   assert(copy.kind==='canvas'&&copy.executionMode==='editable-storyboard'&&copy.executionReady);
   assert(!seen.has(copy.canvasId));seen.add(copy.canvasId);
   assert.equal(fs.readdirSync(path.join(temp,'assets')).length-before,count?2:7,'Do not materialize unused example output or clothing');
   assert(!get('canvases',copy.canvasId,other));
   assert(!readMaterializedCanvasCertification(owner,copy.canvasId));
   const doc=ownerDoc(copy.canvasId);
   assert(!doc.importReview);
   assert.equal(doc.nodes.length,7);
   assert.equal(doc.edges.length,9);
   const branches=outfitLinks(doc);assert.equal(branches.length,1);
   const [{grid,dress,script,film,shots,portrait}]=branches;
   assert(!portrait);
   const original=doc.nodes.find(n=>n.data.mode==='input'&&n.data.kind==='video')!;
   const breakdown=doc.nodes.find(n=>n.data.mode==='input'&&n.data.kind==='text')!;
   const source=original.data.assetIds![0],gridId=grid.data.assetIds![0],clothes=dress.data.assetIds!;
   const manual=editableShotScript(doc,script.id);
   assert.equal(outfitLinks(manual)[0].script.data.mode,'input');
   assert.equal(outfitLinks(manual)[0].script.data.prompt,'');
   assert(!selectDependencies(manual.nodes,manual.edges,[film.id]).nodes.some(n=>n.id===breakdown.id));
   assert.throws(()=>addPortrait(doc,dress.id,clothes[0],randomUUID),/人物图/);
   const faceId=randomUUID(),withFace=addPortrait(doc,dress.id,faceId,randomUUID);
   const face=outfitLinks(withFace)[0].portrait!;
   assert.deepEqual(face.data.assetIds,[faceId]);
   assert.deepEqual(withFace.edges.filter(e=>e.source===face.id).map(e=>e.target),[shots.id,film.id]);
   const custom=analyzeVideoBranch(doc,original,randomUUID);
   const copyText=custom.graph.nodes.find(n=>n.id===custom.id)!;
   const branch=outfitBranch({makeId:randomUUID,grid,script:copyText,clothes,origin:grid.position});
   assert.deepEqual(branch.edges.filter(e=>e.source===copyText.id).map(e=>e.target),[branch.text.id]);
   assert.equal(owned(source).sha256,mirror('asset_0'));
   assert.equal(owned(gridId).sha256,mirror('asset_1'));
   if(count)assert.deepEqual(clothes,requested);
   else assert.deepEqual(clothes.map(id=>owned(id).sha256),[2,3,4,5,6].map(n=>mirror('asset_'+n)));
   for(const id of [source,gridId,...clothes])await assertAssetIntegrity(owned(id));
   assert(breakdown.data.prompt.includes('视频总览')&&!/<br\b/i.test(breakdown.data.prompt));
   for(const node of [shots,script,film]){
    assert.equal(node.data.mode,'generate');assert(node.data.prompt.trim());
    assert(!node.data.assetIds?.length&&!node.data.resultText&&!node.data.resultAssetIds?.length&&!node.data.resultJobId&&!node.data.thumbnailAssetId);
    assert.notEqual(node.data.status,'succeeded');
   }
   assert.equal(selectDependencies(doc.nodes,doc.edges,[film.id]).nodes.some(n=>n.id===original.id),false);
   await assert.rejects(()=>create([source]),{code:'SOURCE_IMAGE_REQUIRED'});
   await assert.rejects(()=>create(count?[...requested].reverse().concat(count===1?[personal[1]]:[]):[personal[0]],op),{code:'COPY_ID_CONFLICT'});
   verifyWorkflowRoles(doc.nodes,doc.edges);
   Object.assign(film.data,outfitVideoDefaults(doc,film,directory));
   assert.equal(film.data.modelId,videoModel.id);
   assert.deepEqual(checkStudio(doc,[film.id],directory).issues,[]);
   assert.throws(()=>canvasVideoTransfer(doc,film.id,directory),/先完成/);
   const steps:Record<string,{status:string;output:WorkflowOutput}>={};
   for(const n of doc.nodes.filter(n=>n.data.mode==='input')){
    steps[n.id]={status:'succeeded',output:{text:n.data.prompt,assets:(n.data.assetIds||[]).map(id=>({id,slot:'reference'}))}};
   }
   const verified=new Set<string>();
   const routes={agent:'agent.chat',image:'image.storyboard-replace',video:'video.generate'};
   for(const [node,route] of [[script,scriptModel],[shots,gridModel],[film,videoModel]] as const){
    const quote=await canvasQuoteInput(owner,node,doc.nodes,doc.edges,steps,verified);
    assert.equal(quote.pendingReferenceCount,node===film?1:0);
    assert.equal(quote.referenceCount,clothes.length+Number(node!==script));
    validateCanvasJob({...quote.draft,modelId:route.id,requestId:randomUUID()},route,quote.assets,routes[route.kind]);
   }
   const assemble=(node:CanvasNode,route:Model)=>{
    const input=workflowInput(owner,node,doc.nodes,doc.edges,steps);
    const request=canvasJobInput(node,input);
    assert.equal(request.kind,route.kind);
    validateCanvasJob({...request,modelId:route.id,requestId:randomUUID()},route,request.references.map(r=>owned(r.id)),routes[route.kind]);
    return request;
   };
   const scriptDraft=assemble(script,scriptModel);
   assert(scriptDraft.prompt.startsWith(breakdown.data.prompt));
   assert.deepEqual(scriptDraft.references.map(r=>r.id),clothes);
   const imageDraft=assemble(shots,gridModel);
   assert.equal(imageDraft.skillId,'storyboard-replace');
   assert.deepEqual(imageDraft.references,[{id:gridId,slot:'grid'},...clothes.map(id=>({id,slot:'reference'}))]);
   const freshText='0–3 秒，拿起衣服展示领口，随后转向袖口。';
   steps[script.id]={status:'succeeded',output:{text:freshText,assets:[]}};
   Object.assign(script.data,{status:'succeeded',resultText:freshText});
   assert.throws(()=>canvasVideoTransfer(doc,film.id,directory),/先完成/);
   // Exercise persisted upstream image runs where the prompt was used as result text.
   steps[shots.id]={status:'succeeded',output:{text:shots.data.prompt,assets:[{id:resultImage,slot:'reference'}]}};
   Object.assign(shots.data,{status:'succeeded',resultAssetIds:[resultImage],resultText:shots.data.prompt});
   const filmDraft=assemble(film,videoModel);
   const transfer=canvasVideoTransfer(doc,film.id,directory);
   assert.deepEqual(filmDraft.references.map(r=>r.id),[resultImage,...clothes]);
   assert.deepEqual(transfer.ids,filmDraft.references.map(r=>r.id));
   assert.equal(filmDraft.prompt,freshText+'\n\n'+film.data.prompt);
   assert.equal(transfer.text,filmDraft.prompt);
   assert.deepEqual(transfer.settings,{modelId:videoModel.id,aspectRatio:'9:16',duration:15,resolution:'720p',generateAudio:true,audioReferenceIds:[]});
   const after=structuredClone(doc);
   after.nodes.find(n=>n.id===dress.id)!.data.assetIds=[personal[5]];
   const cleared=dropObsoleteResults(after,doc);
   assert(!cleared.nodes.find(n=>n.id===shots.id)?.data.resultAssetIds);
   assert(!cleared.nodes.find(n=>n.id===script.id)?.data.resultText);
   assert.throws(()=>canvasVideoTransfer(cleared,film.id,directory),/先完成/);
   assert(!ownerDoc(doc.id).nodes.some(n=>n.data.resultAssetIds?.length||n.data.resultText));
  }
  assert.equal(list('canvases',owner).length,6);
  const independent=await create([],operation,other);assert(independent.kind==='canvas');
  assert(!seen.has(independent.canvasId)&&!get('canvases',independent.canvasId,owner));
  assert.equal(list('canvases',other).length,1);
  for(const account of [owner,other])for(const bucket of ['jobs','workflows','workflow-quotes','aggregate-billing']){
   assert.equal(list(bucket,account).length,0,bucket);
  }
  assert.equal(requests,0);
  assert.equal(db().prepare('SELECT count(*) AS n FROM requests').get()?.n,0);
  console.log(JSON.stringify({passed:true,scenarios:6,isolatedAccounts:2,networkRequests:requests,jobs:0}));
 }finally{
  (state as {commerceDatabase?:{close():void}}).commerceDatabase?.close();
  if(path.dirname(temp)===path.resolve(os.tmpdir())&&path.basename(temp).startsWith('commerce-outfit-draft-'))fs.rmSync(temp,{recursive:true,force:true});
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
