import assert from "node:assert/strict";
import { readFileSync } from "node:fs";import vm from "node:vm";import ts from "typescript";
import {rememberStoryboardBoardBlob,readStoryboardBoardBlob,type StoryboardBoardBlob,saveStoryboardBoardOriginal,isOwnedStoryboardBoard,needsStoryboardBoardExport,rollbackStoryboardBoardBinding} from "../src/lib/storyboard-board-export";
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0,1,2,3]),record="a".repeat(64),url="blob:http://127.0.0.1:5000/original";
const owned={assetId:"owned-board",storageKey:"images/whole-board.png",url:"https://fixture.invalid/whole.png?signature=full",width:1920,height:1080};
const source=readFileSync("src/components/storyboard-workbench.tsx","utf8"),tree=ts.createSourceFile("main.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function actual(name:string,context:Record<string,unknown>){let code="";function walk(node:ts.Node){if(ts.isFunctionDeclaration(node)&&node.name?.text===name)code="("+node.getText(tree)+")";if(ts.isVariableDeclaration(node)&&node.name.getText(tree)===name&&node.initializer&&ts.isCallExpression(node.initializer))code=node.initializer.arguments[0].getText(tree);ts.forEachChild(node,walk);}walk(tree);assert.ok(code,name);return vm.runInNewContext(ts.transpileModule("("+code+")",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,{Date,Error,structuredClone,...context});}
let passed=0;
async function main(){
 let posts=0;const traces:string[]=[];const cache=new Map<string,{assetId:string;storageKey:string}>();const base={userId:"actor-A",runId:"project",cardId:"card",recordId:record,url,width:1920,height:1080,token:"fixture",cache,stillCurrent:()=>true,readOriginal:async()=>({bytes,mime:"image/png"}),readOwned:async()=>owned,request:async(_path:unknown,init:RequestInit = {})=>{
   posts++;
   const body = JSON.parse(String(init.body));
   assert.equal(new Headers(init.headers).get("x-workspace-surface"), "storyboard-workbench");
   assert.deepEqual(body.storyboardOriginal, { projectId: "project", cardId: "card", recordId: record });
   assert.equal(body.intent,"user_asset_export");assert.equal(body.index,0);assert.equal(body.transform,undefined);assert.equal(body.crop,undefined);
   assert.deepEqual(new Uint8Array(Buffer.from(body.url.split(",")[1],"base64")),bytes);
   traces.push(body.clientTraceId);
   return {ok:true,json:async()=>({assetId:owned.assetId,key:owned.storageKey})} as Response;
 }};
 await saveStoryboardBoardOriginal(base);await saveStoryboardBoardOriginal(base);assert.equal(posts,1);passed++;
 await saveStoryboardBoardOriginal({...base,cache:new Map()});assert.equal(traces[0],traces[1]);passed++;
 let current=true;await assert.rejects(saveStoryboardBoardOriginal({...base,cache:new Map(),stillCurrent:()=>current,readOriginal:async()=>{current=false;return{bytes,mime:"image/png"};}}),/变化/);assert.equal(posts,2);passed++;
 await assert.rejects(saveStoryboardBoardOriginal({...base,readOwned:async()=>({...owned,assetId:"other-owner-file"})}),/归属/);passed++;
 await assert.rejects(saveStoryboardBoardOriginal({...base,readOwned:async()=>({...owned,width:960,height:540})}),/完整尺寸/);passed++;
 assert.equal(needsStoryboardBoardExport({imageUrl:url,imageDeliveryMode:"inline_ephemeral"}),true);assert.equal(needsStoryboardBoardExport({imageRef:{},imageUrl:"https://fixture.invalid/generated"}),false);assert.equal(isOwnedStoryboardBoard({...owned,imageAssetId:owned.assetId,imageStorageKey:owned.storageKey,imageRecordId:record},record),true);assert.equal(isOwnedStoryboardBoard({imageAssetId:owned.assetId,imageStorageKey:owned.storageKey,imageRecordId:record},"b".repeat(64)),false);passed++;
 const hasValidatedImage=actual("hasValidatedImage",{});
 for(const outcome of ["success","project-save-failure","CAS-failure","duplicate","stale-owner","token-change","token-change-during-CAS"]){
  const snapshot={prompt:"keep exact prompt"};const before={id:"card",order:2,imageRecordId:record,imageDeliveryMode:"inline_ephemeral",imageUrl:url,imageStatus:"done",imageValidatedAt:1,imageWidth:1920,imageHeight:1080,imageRequestSnapshot:snapshot,imageClientRequestId:"original-paid-key",imagePriceCharged:.28,imageBillingState:"settled",narration:"old",videoPrompt:"silent video"};const runRef={current:{id:"project",cards:[before]}};const locks={current:new Set<string>()};const blobCache=new Map<string,StoryboardBoardBlob>();rememberStoryboardBoardBlob(blobCache,url,{owner:"actor-A\0fixture",runId:"project",cardId:"card",recordId:record,blob:new Blob([bytes],{type:"image/png"})});let exportCalls=0,saveCalls=0;let release:(()=>void)|undefined;let entered:(()=>void)|undefined;const barrier=new Promise<void>(resolve=>{entered=resolve;});const mounted={current:true};const ownerRef={current:"actor-A\0fixture"};const notices:string[]=[];
  const fn=actual("saveBoardForVideo",{token:"fixture",userId:"actor-A",imageDownloadOwnerRef:ownerRef,originalBoardBlobsRef:{current:blobCache},readStoryboardBoardBlob,boardExportHeldUrlsRef:{current:new Set()},ephemeralImageUrlsRef:{current:new Set([url])},scopeMountedRef:mounted,contextReadyRef:{current:true},navigationRef:{current:false},boardExportLocksRef:locks,boardExportCacheRef:{current:new Map()},imageSubmissionsRef:{current:new Set()},videoSubmissionsRef:{current:new Set()},runRef,needsStoryboardBoardExport,hasValidatedImage,isActiveVideoStatus:()=>false,setExportingBoardIds:()=>{},saveStoryboardBoardOriginal:async(input:{stillCurrent:()=>boolean;readOriginal:(url:string)=>Promise<{bytes:Uint8Array;mime:string}>})=>{const original=await input.readOriginal(url);assert.deepEqual(original.bytes,bytes);exportCalls++;entered?.();if(outcome==="duplicate")await new Promise<void>(resolve=>{release=resolve;});if(outcome==="stale-owner"){mounted.current=false;throw Error("scope changed");}if(outcome==="token-change")ownerRef.current="actor-A\0new-token";return owned;},readOwnedStoryboardImage:async()=>owned,setRun:()=>{},createStoryboardPersistenceSnapshot:(value:unknown)=>value,
   saveStoryboardProject:async()=>{
     saveCalls++;
     if (saveCalls === 1) return outcome !== "project-save-failure";
     runRef.current={...runRef.current,cards:runRef.current.cards.map(card=>({...card,narration:"late edit"}))};
     if(outcome==="token-change-during-CAS")ownerRef.current="actor-A\0new-token";
     return outcome!=="CAS-failure"&&outcome!=="token-change-during-CAS";
   },
   rollbackStoryboardBoardBinding,isOwnedStoryboardBoard,setNotice:(notice:string)=>notices.push(notice)});
  const first=fn("card");
  if(outcome==="duplicate"){await barrier;await fn("card");assert.equal(exportCalls,1);release!();}
  await first;
  assert.equal(exportCalls,outcome==="project-save-failure"?0:1);
  assert.equal(locks.current.size,0);assert.equal(runRef.current.cards[0].imageRequestSnapshot,snapshot);
  assert.equal(runRef.current.cards[0].imageClientRequestId,"original-paid-key");assert.equal(runRef.current.cards[0].imagePriceCharged,.28);
  if(outcome==="CAS-failure"){assert.equal(runRef.current.cards[0].imageUrl,url);assert.equal(runRef.current.cards[0].imageDeliveryMode,"inline_ephemeral");assert.equal(runRef.current.cards[0].narration,"late edit");}
  else if(["stale-owner","token-change","project-save-failure"].includes(outcome)){assert.equal(saveCalls,1);assert.equal(runRef.current.cards[0],before);}
  else{assert.equal(runRef.current.cards[0].imageUrl,owned.url);assert.equal(runRef.current.cards[0].imageDeliveryMode,undefined);assert.equal(runRef.current.cards[0].narration,"late edit");}
  passed++;
 }
 for(const outcome of ["read-success","read-failure","different-record"]){let reads=0;const before={id:"card",imageRecordId:record,imageAssetId:owned.assetId,imageStorageKey:owned.storageKey,imageStatus:"done",imageRecoveryReady:false,imageUrl:owned.url};const runRef={current:{id:"project",ratio:"16:9",cards:[before]}};const patches:Record<string,unknown>[]=[];const restore=actual("restoreOwnedBoard",{runRef,isOwnedStoryboardBoard,effectiveImageRatio:()=>"16:9",userId:"actor-A",token:"fixture",imageDownloadOwnerRef:{current:"actor-A\0fixture"},boardExportLocksRef:{current:new Set()},scopeMountedRef:{current:true},readOwnedStoryboardImage:async()=>{reads++;if(outcome==="read-failure")throw Error("owned GET unavailable");return owned;},patchCard:(_id:string,patch:Record<string,unknown>)=>patches.push(patch)});assert.equal(await restore("card",outcome==="different-record"?"b".repeat(64):record),outcome!=="different-record");assert.equal(reads,outcome==="different-record"?0:1);for(const patch of patches){assert.equal(patch.imageStatus,"done");assert.equal(patch.imageRecoveryReady,false);assert.equal(patch.imageRetryBlocked,false);}passed++;}
 assert.match(source,/await restoreOwnedBoard\(card\.id, status\.recordId, isCurrentInspection\)/u);
 assert.match(source,/await restoreOwnedBoard\(cardId, confirmed\.recordId\)/u);
 assert.match(source,/await restoreOwnedBoard\(cardId, recoveredInlineReceipt\.imageRecordId\)/u);
 assert.match(source,/card.imageRecoveryReady === true\s*&& !isOwnedStoryboardBoard\(card\)/u);passed++;
 let cleanupCode="";function findCleanup(node:ts.Node){if(ts.isCallExpression(node)&&node.expression.getText(tree)==="useEffect"&&node.arguments[0]?.getText(tree).includes("const visible = new Set(run.cards.map"))cleanupCode=node.arguments[0].getText(tree);ts.forEachChild(node,findCleanup);}findCleanup(tree);assert.ok(cleanupCode);
 const cleanup=ts.transpileModule("("+cleanupCode+")",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 for(const phase of ["CAS-pending","CAS-failed","CAS-success"]){const held=new Set(phase==="CAS-pending"?[url]:[]),tracked=new Set([url]),revoked:string[]=[];const run={cards:[{imageUrl:phase==="CAS-failed"?url:owned.url}]};const nativeMap=new Map([[url,{blob:new Blob([bytes],{type:"image/png"})}]]);const callback=vm.runInNewContext(cleanup,{originalBoardBlobsRef:{current:nativeMap},Set,run,previewMedia:null,boardExportHeldUrlsRef:{current:held},ephemeralImageUrlsRef:{current:tracked},URL:{revokeObjectURL:(value:string)=>revoked.push(value)}});callback();assert.equal(revoked.length,phase==="CAS-success"?1:0);assert.equal(tracked.has(url),phase!=="CAS-success");assert.equal(nativeMap.has(url),phase!=="CAS-success");passed++;}
 const ram=new Map<string,StoryboardBoardBlob>();const blob=new Blob([bytes],{type:"image/png"});const identity={owner:"actor-A\0fixture",runId:"project",cardId:"card",recordId:record};rememberStoryboardBoardBlob(ram,url,{...identity,blob});assert.deepEqual((await readStoryboardBoardBlob(ram,url,identity)).bytes,bytes);passed++;
 for(const changed of [{owner:"actor-A\0new-token"},{owner:"actor-B\0fixture"},{cardId:"other-card"},{recordId:"b".repeat(64)}]){await assert.rejects(readStoryboardBoardBlob(ram,url,{...identity,...changed}),/变化/);passed++;}
 const savedFetch=globalThis.fetch;let blobFetches=0;globalThis.fetch=(async()=>{blobFetches++;throw Error("CSP would reject blob fetch");}) as typeof fetch;try{await saveStoryboardBoardOriginal({...base,cache:new Map(),readOriginal:localUrl=>readStoryboardBoardBlob(ram,localUrl,identity)});assert.equal(blobFetches,0);await assert.rejects(saveStoryboardBoardOriginal({...base,cache:new Map(),readOriginal:undefined}),/必须从本页/);assert.equal(blobFetches,0);}finally{globalThis.fetch=savedFetch;}passed++;
 console.log(JSON.stringify({passed,failed:0,scope:"original byte export and stable trace/cache; actual save/CAS/duplicate/stale/owned-recovery callbacks; zero network",providerRequests:0,databaseWrites:0}));
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
