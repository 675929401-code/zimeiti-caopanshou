import assert from 'node:assert/strict';
import {checkStudio,changedNodes,dropObsoleteResults,planStudio,recommendedVideo,videoPatch,studioViewport} from '../src/commerce/shared/canvas-studio';
import {normalizeCanvasGraph} from '../src/commerce/shared/canvas-schema';
import {browserNodeFingerprints} from '../src/commerce/shared/canvas-fingerprint';
import {nodeFingerprints} from '../src/commerce/server/workflow-selection';
import {fixedCanvasTextRoute} from '../src/commerce/server/fixed-assist-model';
import {canvasLocalVersions,checkpointCanvas,retireRevertedCheckpoint} from '../src/commerce/components/commerce-agent/canvas-local-drafts';

function checkRevertedDraft(){
 const rows=new Map<string,string>();
 const storage={
  get length(){return rows.size;},key:(i:number)=>[...rows.keys()][i]??null,
  getItem:(key:string)=>rows.get(key)??null,setItem:(key:string,value:string)=>{rows.set(key,value);},
  removeItem:(key:string)=>{rows.delete(key);}
 };
 const draft={id:'sample',title:'moved',nodes:[],edges:[]};
 checkpointCanvas(storage,'a','here',9,draft);
 checkpointCanvas(storage,'a','other',9,{...draft,title:'other tab'});
 checkpointCanvas(storage,'b','here',9,{...draft,title:'other account'});
 retireRevertedCheckpoint(storage,'a','here',draft.id,8);
 assert.equal(rows.size,3);
 retireRevertedCheckpoint(storage,'a','here',draft.id,9);
 assert.deepEqual(canvasLocalVersions(storage,'a','sample').map(d=>d.value.title),['other tab']);
 assert.deepEqual(canvasLocalVersions(storage,'b','sample').map(d=>d.value.title),['other account']);
 checkpointCanvas(storage,'a','here',-1,{...draft,title:'conflict'});
 retireRevertedCheckpoint(storage,'a','here',draft.id,9);
 assert.equal(rows.size,3);
}

async function main(){
 checkRevertedDraft();
 const screen={width:1280,height:720},frame={x:-100,y:80,width:1210,height:420};
 const fit=studioViewport(frame,screen,true);
 assert.ok(frame.x*fit.zoom+fit.x>=87&&(frame.x+frame.width)*fit.zoom+fit.x<=955);
 const previous={zoom:0.9,x:0,y:45};
 const panned=studioViewport({x:820,y:180,width:320,height:200},screen,true,previous);
 assert.ok(panned.x<0&&panned.zoom===previous.zoom&&panned.y===previous.y);
 assert.deepEqual(studioViewport({x:280,y:180,width:320,height:200},screen,true,previous),previous);
 const locked={id:'agent.chat',kind:'agent',userSelectable:false,modelId:'705eab71-df2d-4e4d-ab1d-ab2de6cc8ddd'} as const;
 assert.ok(fixedCanvasTextRoute(locked));
 assert.ok(!fixedCanvasTextRoute(locked,'agent'));
 assert.ok(!fixedCanvasTextRoute({...locked,userSelectable:true}));
 assert.ok(!fixedCanvasTextRoute({...locked,id:'prompt-assist.analyze'}));
 assert.ok(!fixedCanvasTextRoute({...locked,modelId:'other'}));
 assert.ok(!fixedCanvasTextRoute({...locked,fallbackModelIds:['other']}));
 const model={id:'video-fixture',displayName:'Fixture',memberBilling:{unit:'output_second'},capabilities:{aspectRatios:['16:9'],nativeDurations:[4,8],resolutionOptions:['720p']}};
 assert.equal(recommendedVideo({models:[{...model,id:'unavailable',generationReady:false},model],defaultModelId:'unavailable'}),model);
 assert.equal(videoPatch(model,{aspectRatio:'9:16'}).aspectRatio,'16:9');
 const hero=planStudio('hero','白底');
 assert.equal(checkStudio(hero).issues[0]?.id,hero.nodes[1].id);
 assert.equal(checkStudio(hero,[hero.nodes[0].id]).issues.length,0);
 const reel=normalizeCanvasGraph(planStudio('reel','户外',model));
 const [instruction,photo,cover,film]=reel.nodes;
 photo.data.assetIds=['photo-original'];
 assert.equal(checkStudio(reel).calls,2);
 assert.deepEqual(checkStudio(reel).issues,[]);
 assert.equal(checkStudio(reel,[cover.id]).calls,1);
 assert.equal(checkStudio(reel,[film.id]).ordered.length,4);
 cover.data.resultAssetIds=['thumb'];film.data.resultJobId='job';film.data.status='succeeded';
 const moved=structuredClone(reel);
 moved.nodes[1].position.x+=68;
 assert.equal(changedNodes(moved,reel).size,0);
 assert.equal(dropObsoleteResults(moved,reel).nodes[3].data.resultJobId,'job');
 const changed=structuredClone(reel);
 changed.nodes[1].data.assetIds=['photo-replaced'];
 assert.deepEqual([...changedNodes(changed,reel)],[photo.id,cover.id,film.id]);
 const cleaned=dropObsoleteResults(changed,reel);
 assert.equal(cleaned.nodes[3].data.status,undefined);
 assert.equal(cleaned.nodes[2].data.resultAssetIds,undefined);
 assert.deepEqual(cleaned.nodes[1].data.assetIds,['photo-replaced']);
 const branch=structuredClone(reel);branch.nodes[3].data.modelId='other';
 assert.deepEqual(dropObsoleteResults(branch,reel).nodes[2].data.resultAssetIds,['thumb']);
 const story=normalizeCanvasGraph(planStudio('story','窗边',model));
 assert.equal(checkStudio(story,[story.nodes[1].id]).calls,1);
 assert.equal(checkStudio(story).calls,2);
 assert.ok(checkStudio(planStudio('story','')).issues.length>=2);
 const cycle={source:film.id,target:instruction.id};
 assert.throws(()=>checkStudio({...reel,edges:[...reel.edges,cycle]}));
 assert.deepEqual(checkStudio({...reel,edges:[...reel.edges,{...cycle,data:{edgeType:'derived'}}]}).issues,[]);
 for(const graph of [reel,story,branch,moved,cleaned]){
  const actual=await browserNodeFingerprints(graph.nodes,graph.edges);
  assert.deepEqual(Object.fromEntries(actual),nodeFingerprints(graph.nodes,graph.edges));
 }
 console.log('PASS: plans, scope, invalidation, cycles, selection and client/server fingerprints');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
