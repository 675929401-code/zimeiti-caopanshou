import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import type {CanvasDocument} from '../src/commerce/shared/canvas-schema';
import type {DiscoveryCatalog,DiscoveryItem} from '../src/commerce/shared/discovery-catalog-types';
import {convertDiscoveryCanvas} from '../src/commerce/shared/discovery-canvas-import';

void (async()=>{
 const root=process.cwd(),out=path.resolve('.codex-evidence/commerce-materialized-canvas-'+Date.now());fs.mkdirSync(out,{recursive:true});
 process.env.COMMERCE_DATA_DIR=path.join(out,'isolated-runtime');process.env.COMMERCE_DISCOVERY_CATALOG||='F:\\总项目文件\\Skill存储系统\\运行数据\\自媒体操盘手\\local-data-20260902\\preview-runtime\\commerce-discovery\\catalog.json';process.env.SHARED_CONFIGURATION_ENABLED='1';
 const configurationCache=((globalThis as unknown as {commerceConfigurationCache?:{value?:unknown;checkedAt:number}}).commerceConfigurationCache??={checkedAt:0});configurationCache.value={paidJobsReady:false};configurationCache.checkedAt=Date.now();
 let fetches=0;globalThis.fetch=(async()=>{fetches++;throw Error('素材快照契约禁止外部网络、共享配置读取或供应商派发');}) as typeof fetch;
 const catalog=JSON.parse(fs.readFileSync(process.env.COMMERCE_DISCOVERY_CATALOG,'utf8').replace(/^\ufeff/,'')) as DiscoveryCatalog,readyIds=['e4c34e3a-4c29-49ae-860a-20545e4b5bd3','c6ee02ae-09b3-45d9-9dc3-268f89141ede','6ca453a1-57c1-4577-bdfc-7e07dce4adc6'];
 const owner=randomUUID(),checks:string[]=[],rows:unknown[]=[];const test=async(name:string,fn:()=>unknown|Promise<unknown>)=>{await fn();checks.push(name);console.log('PASS '+name);};
 const {copyDiscoveryItem,checkedDiscoveryMirror,discoveryMedia}=await import('../src/commerce/server/discovery'),{get,list}=await import('../src/commerce/server/store'),{readAsset,storeAsset}=await import('../src/commerce/server/assets'),workflowModule=await import('../src/commerce/server/workflows'),{readMaterializedCanvasCertification,certifyMaterializedCanvas,projectCanvasMaterials}=await import('../src/commerce/server/discovery-canvas-certification'),{readCanvasImportReview}=await import('../src/commerce/server/canvas-import-review');
 const maps=(item:DiscoveryItem):{ids:import('../src/commerce/shared/discovery-canvas-import-schema').DiscoveryCanvasIds;assetMap:import('../src/commerce/shared/discovery-canvas-import-schema').DiscoveryOwnedAssetMap}=>({ids:Object.fromEntries(['nodes','edges','groups'].map(key=>[key,Object.fromEntries((item.snapshot[key] as {local_id:string}[]).map(row=>[row.local_id,randomUUID()]))])) as {nodes:Record<string,string>;edges:Record<string,string>;groups:Record<string,string>},assetMap:Object.fromEntries(item.assets.map(asset=>[asset.assetRef,{id:randomUUID(),kind:checkedDiscoveryMirror(asset).mediaKind}]))});
 const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');

 await test('发现页媒体只读取目录登记且哈希一致的本地文件',async()=>{const asset=catalog.items.flatMap(item=>item.assets).sort((a,b)=>a.bytes-b.bytes)[0];assert(asset);const media=await discoveryMedia(path.posix.basename(asset.url));assert.equal(media.sha256,asset.sha256);assert.equal(media.bytesLength,asset.bytes);assert.equal(sha(media.bytes),asset.sha256);await assert.rejects(()=>discoveryMedia('0'.repeat(64)+'.png'),/案例媒体不存在/);});

 await test('原始导入严格校验，未绑定的指令不可直接执行',()=>{const canvases=catalog.items.filter(item=>item.kind==='canvas');assert.equal(canvases.length,18);for(const item of canvases){const map=maps(item),converted=convertDiscoveryCanvas(item.snapshot,map),sourceSha=sha(JSON.stringify(item));assert.equal(!!certifyMaterializedCanvas(item,sourceSha,converted,map.assetMap,1),readyIds.includes(item.id));}const changed=structuredClone(canvases.find(item=>item.id===readyIds[0])!);changed.title+=' 漂移';const map=maps(changed),converted=convertDiscoveryCanvas(changed.snapshot,map);assert.equal(certifyMaterializedCanvas(changed,sha(JSON.stringify(changed)),converted,map.assetMap,1),null);});

 const {outfitTemplateId,outfitSourceRef}=await import('../src/commerce/shared/discovery-template-slots');
 const {default:sharp}=await import('sharp');
 const example=await storeAsset(owner,await sharp({create:{width:256,height:256,channels:3,background:'#9eb5d0'}}).png().toBuffer(),'image/png','自选服装参考图.png');
 await test('服装案例只接受当前账号的真实图片',async()=>{
   await assert.rejects(()=>copyDiscoveryItem(owner,outfitTemplateId,randomUUID()),/服装参考图/);
   await assert.rejects(()=>copyDiscoveryItem('someone-else',outfitTemplateId,randomUUID(),example.id),/服装参考图/);
 });
 const allIds=catalog.items.filter(item=>item.kind==='canvas').map(item=>item.id);
 for(const itemId of allIds)await test('主站零付费报价、执行与持久恢复 '+itemId,async()=>{const item=catalog.items.find(row=>row.id===itemId)! as DiscoveryItem,operationId=randomUUID(),source=itemId===outfitTemplateId?example.id:undefined,[first,concurrent]=await Promise.all([copyDiscoveryItem(owner,itemId,operationId,source),copyDiscoveryItem(owner,itemId,operationId,source)]);assert.deepEqual(first,concurrent);assert.equal(first.kind,'canvas');if(first.kind!=='canvas')throw Error('expected canvas');assert.equal(first.executionReady,true);assert.equal(first.executionMode,'materialized-snapshot');const canvas=get<CanvasDocument>('canvases',first.canvasId,owner)!;assert(canvas);if(source)assert.ok(canvas.nodes.some(node=>node.data.assetIds?.includes(example.id)));assert.equal(canvas.importReview,undefined);assert.equal(readCanvasImportReview(owner,canvas.id),undefined);assert.equal(canvas.nodes.length,(item.snapshot.nodes as unknown[]).length);assert.equal(canvas.edges.length,(item.snapshot.edges as unknown[]).length);assert.equal(canvas.groups.length,(item.snapshot.groups as unknown[]).length);assert(canvas.nodes.every(node=>node.data.mode==='input'));for(const node of canvas.nodes){if(node.data.kind==='text')assert(node.data.prompt.trim());else assert(node.data.assetIds?.length);for(const id of [...(node.data.assetIds||[]),...(node.data.resultAssetIds||[]),...(node.data.thumbnailAssetId?[node.data.thumbnailAssetId]:[])]){const asset=readAsset(id,owner)!;assert(asset);assert.equal(sha(fs.readFileSync(path.join(process.env.COMMERCE_DATA_DIR!,'assets',id))),asset.sha256);}}const certification=readMaterializedCanvasCertification(owner,canvas.id)!;assert(certification);assert.equal(certification.regenerationReady,false);assert.equal(certification.billingMode,'zero-cost-owned-assets');const jobsBefore=list('jobs',owner).length,quote=await workflowModule.quoteCanvasWorkflow(owner,canvas.id);assert.equal(quote.executionMode,'materialized-snapshot');assert.equal(quote.payableTotal,0);assert.equal(quote.items.length,0);const clientRequestId=randomUUID(),workflow=await workflowModule.confirmCanvasWorkflow(owner,quote.id,clientRequestId,quote.graphFingerprint),replay=await workflowModule.confirmCanvasWorkflow(owner,quote.id,clientRequestId,quote.graphFingerprint);assert.equal(replay.id,workflow.id);assert.equal(get('aggregate-billing',quote.id,owner),undefined);await workflowModule.advanceWorkflow(workflow.id,owner);const persisted=get<any>('workflows',workflow.id,owner)!;assert.equal(persisted.status,'succeeded');assert(Object.values<any>(persisted.steps).every(step=>step.status==='succeeded'));assert.equal(list('jobs',owner).length,jobsBefore);assert.equal('materializedSnapshotExecution' in workflowModule.publicWorkflow(persisted),false);rows.push({itemId,title:item.title,canvasId:canvas.id,executionReady:true,executionMode:'materialized-snapshot',regenerationReady:false,nodes:canvas.nodes.length,edges:canvas.edges.length,groups:canvas.groups.length,assets:certification.assets,workflowId:workflow.id,workflowStatus:persisted.status,jobsCreated:0,payableTotal:quote.payableTotal,providerRequests:0});});

 await test('全新 Node 进程从 SQLite 恢复全部 18 份画布及完成态',()=>{const recoveryInput=(rows as any[]).map(row=>({canvasId:row.canvasId,workflowId:row.workflowId})),code=`const rows=JSON.parse(process.env.CANVAS_RECOVERY_INPUT);const {get}=require('./src/commerce/server/store.ts');const {readMaterializedCanvasCertification}=require('./src/commerce/server/discovery-canvas-certification.ts');for(const row of rows){if(!get('canvases',row.canvasId,process.env.CANVAS_RECOVERY_OWNER))throw Error('canvas missing');if(get('workflows',row.workflowId,process.env.CANVAS_RECOVERY_OWNER)?.status!=='succeeded')throw Error('workflow missing');if(!readMaterializedCanvasCertification(process.env.CANVAS_RECOVERY_OWNER,row.canvasId))throw Error('certification missing')}console.log(JSON.stringify({recovered:rows.length}))`,recovery=spawnSync(process.execPath,['--import','tsx','-e',code],{cwd:root,env:{...process.env,CANVAS_RECOVERY_INPUT:JSON.stringify(recoveryInput),CANVAS_RECOVERY_OWNER:owner},encoding:'utf8'});assert.equal(recovery.status,0,recovery.stderr);assert.match(recovery.stdout,/"recovered":18/);});

 await test('所有补充案例均拒绝来源漂移，不推断私有引用，不运行隐藏指令',()=>{
  for(const item of catalog.items.filter(row=>row.kind==='canvas'&&!readyIds.includes(row.id))){
   const map=maps(item),original=convertDiscoveryCanvas(item.snapshot,map);
   if(item.id===outfitTemplateId)map.assetMap[outfitSourceRef]={id:example.id,kind:'image'};
   const result=projectCanvasMaterials(item,sha(JSON.stringify(item)),original,map.ids,map.assetMap,1);
   assert.ok(result);
   assert.equal(result.certification.regenerationReady,false);
   assert.ok(result.graph.nodes.every(node=>node.data.mode==='input'&&!node.data.mention_document));
   const changed={...item,title:item.title+' 已变化'};
   assert.equal(projectCanvasMaterials(changed,sha(JSON.stringify(changed)),original,map.ids,map.assetMap,1),null);
   assert.equal(projectCanvasMaterials(changed,sha(JSON.stringify(item)),original,map.ids,map.assetMap,1),null);
  }
 });

 assert.equal(fetches,0);const report={schemaVersion:1,generatedAt:new Date().toISOString(),publicCanvasCases:18,executionReady:18,requiresSourceImage:1,blocked:0,executionScope:'materialized-snapshot',regenerationReady:0,providerRequests:fetches,jobsCreated:0,paidCalls:0,checks,rows};fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:checks.length,executionReady:18,requiresSourceImage:1,blocked:0,networkCalls:fetches,paidCalls:0,out}));
})().catch(error=>{console.error(error);process.exit(1);});
