import {createHash,randomUUID} from 'node:crypto';
import {outfitTemplate} from '../shared/outfit-storyboard';
import {get,put} from './store';
import {convertDiscoveryCanvas} from '../shared/discovery-canvas-import';
import type {DiscoveryCanvasIds} from '../shared/discovery-canvas-import-schema';
import {outfitTemplateId,outfitSourceRef,outfitSourceNode} from '../shared/discovery-template-slots';
import {canvasAssetIds,normalizeCanvasGraph,type CanvasDocument,type CanvasGraph} from '../shared/canvas-schema';
import type {DiscoveryCanvasImportResult,DiscoveryOwnedAssetMap} from '../shared/discovery-canvas-import-schema';
import type {DiscoveryItem} from '../shared/discovery-catalog-types';

export type MaterializedCanvasCertification={
 schemaVersion:1;
 status:'certified';
 sourceItemId:string;
 sourceSha256:string;
 graphSha256:string;
 executionReady:true;
 executionMode:'materialized-snapshot';
 regenerationReady:false;
 billingMode:'zero-cost-owned-assets';
 nodes:number;
 edges:number;
 groups:number;
 assets:number;
 sourceIssueCounts:Record<string,number>;
 certifiedAt:number;
};

type Profile={sha256:string;nodes:number;edges:number;groups:number;assets:number;issueCounts:Record<string,number>};
const profiles:Record<string,Profile>={
 'e4c34e3a-4c29-49ae-860a-20545e4b5bd3':{sha256:'9401e847b077a6b962a42e02ef5fa2bf2eaea128329a0b8d2c0224f749a6c4c6',nodes:5,edges:10,groups:1,assets:5,issueCounts:{REFERENCE_ORDER_NOT_PUBLIC:5,MODEL_MAPPING_REQUIRED:3,GENERATION_PROMPT_NOT_PUBLIC:3,LAYOUT_PROVENANCE_SIDECAR:1,PUBLIC_WORKFLOW_NOT_EXECUTION_CERTIFIED:1}},
 'c6ee02ae-09b3-45d9-9dc3-268f89141ede':{sha256:'3e4bab820700760e767eeb174ce20c6cfed39c19ac0b8e623af722774d7f9f87',nodes:2,edges:1,groups:1,assets:3,issueCounts:{REFERENCE_ORDER_NOT_PUBLIC:2,MODEL_MAPPING_REQUIRED:2,LAYOUT_PROVENANCE_SIDECAR:1,PUBLIC_WORKFLOW_NOT_EXECUTION_CERTIFIED:1}},
 '6ca453a1-57c1-4577-bdfc-7e07dce4adc6':{sha256:'fd113bdbdda2373213be3659b8651d3d78997c9c595b9adb7bd7d3634ce5a2cb',nodes:22,edges:41,groups:3,assets:15,issueCounts:{REFERENCE_ORDER_NOT_PUBLIC:22,MODEL_MAPPING_REQUIRED:21,GENERATION_PROMPT_NOT_PUBLIC:21,OUTPUT_TEXT_REFERENCES_REQUIRE_REVIEW:1,LAYOUT_PROVENANCE_SIDECAR:1,PUBLIC_WORKFLOW_NOT_EXECUTION_CERTIFIED:1}},
};
// These templates have public outputs but no authoritative binding between
// prompt mentions and assets. Only the exact reviewed content can be imported
// as editable input nodes. Original instructions stay in the source record.
const materialSources:Record<string,string>={
  'e5cd2a24-4b85-432f-a420-678162d31fcf':'1dd66c0e4dda3cb86fc7c7625b44a6b87bed703332e1ddd190428b559739caa5',
  '6b98667c-0052-4741-9961-3fd343ba5036':'5195f26921ce96d4343d9baceb8b2dcd8b321cc8adbe9c91dcecf10a4fe25797',
  '9ad082b5-8e5a-4497-bb79-6fdc7417692f':'02960be89284b2af601266a995a756ec92813aadfc35302292b285d7c673a1bb',
  'd2c561c3-2e6c-4bcf-b2a0-e377b1adbb94':'787a160906cd0f067597fcb604ea1547d245e90af0f07f24194c6349c520d78b',
  '3fd559e7-4fbe-4bbc-a607-54b8a1b32bbb':'d542939d04bd632b79709e7f217aaa9dc7d7579ee38c4895fd03becfb4483057',
  '894be74e-7816-4fb7-b66d-58d5f1dd2575':'b72dc31d7936a026e48587df42d358caf7a08412a21f79ba9b1c34159f224a73',
  '21f7626b-294f-40fb-b569-a0ef69343b2f':'aed090845cb2b300352f0fdc7e06d108d47110b7ea489f22a1fb43fe28927431',
  'd576a571-a40c-4adc-9b68-d32218b3bea9':'11c1b3c9d99b9369fa40fc5cfff5be39b44c74e7a1d36ecc8dc9a354dee09646',
  '06ee61a1-9988-4ee3-8a2d-ec14bb4c4e1f':'323bcb58efae522235920f28355f925a0b90af1c525338f566418b0f141d99f9',
  '8376e4d6-823a-411e-a1d2-d24e0235a172':'c48ef1d5afb991d933fb8d3a530afe3cbd2937a6d497dad428909f7d827093fc',
  '16e9d15d-0718-4c0b-8d77-149e3ea6ed14':'9f34e3591afc5606ae90c35329a904cb942f3fbde5a215cbeb0e9cfe1de0ada0',
  'f5ab438e-9125-43d3-94f2-b658caae1209':'735f9464e47301744cfa0b024334bca0396a049008cd3dd2ac0e31bb570e0967',
  '73c68cc6-0ceb-4bfa-a7e9-e180e2519085':'e46206baa45b76e8a5a11a649ac0162e486a814b1284fb7e2527fbce9974a3c6',
  '5d877132-eb49-4e79-b2be-39d6b4ea654d':'28be2beb27117bcc153884e6b45b187cd82ac447277273fdabb6df53da099296',
  '0bc42688-ac77-45bc-bf4e-d39e58b7c39c':'10a7939026d36503fe9be59e0b0c36cac48fa14323da421201de30535539cd30',
};
// Only a pinned example supplies the original grid, script and clothing views.
// The new editable steps use our own skills. They never inherit example outputs,
// provider IDs, certification of a free replay, or a public editor's instructions.
export function createOutfitDraft(item:DiscoveryItem,sha:string,assets:DiscoveryOwnedAssetMap,garments:string[]){
 if(item.kind!=='canvas'||item.id!==outfitTemplateId||materialSources[item.id]!==sha||digest(JSON.stringify(item))!==sha)return null;
 const script=(item.snapshot.nodes as {local_id:string;current_payload:{markdown?:string}}[]).find(n=>n.local_id==='node_2')?.current_payload.markdown;
 const clothes=garments.length?garments:['asset_2','asset_3','asset_4','asset_5','asset_6'].map(key=>assets[key]?.id);
 if(!script||!clothes.every(Boolean)||assets.asset_0?.kind!=='video'||assets.asset_1?.kind!=='image')return null;
 return outfitTemplate({source:assets.asset_0.id,grid:assets.asset_1.id,script,clothes,makeId:randomUUID});
}

export function projectCanvasMaterials(item:DiscoveryItem,sha:string,original:DiscoveryCanvasImportResult,ids:DiscoveryCanvasIds,assetMap:DiscoveryOwnedAssetMap,now:number){
  if(item.kind!=='canvas'||materialSources[item.id]!==sha||digest(JSON.stringify(item))!==sha)return null;
  const outfit=item.id===outfitTemplateId;
  if(original.issues.some(issue=>issue.severity==='fatal'&&issue.code!=='REFERENCE_BINDING_UNRESOLVED'&&!(outfit&&issue.code==='MISSING_PUBLIC_ASSET')))return null;
  const snapshot=structuredClone(item.snapshot) as {nodes:Array<{type:string;local_id:string;card_role:string;title:string;current_payload:{asset_ref?:string};editor_state:{prompt?:string}}>;edges:unknown[];groups:unknown[];public_assets:unknown[]};
  if(outfit){
    const source=snapshot.nodes.find(node=>node.local_id===outfitSourceNode);
    if(!source||source.card_role!=='import_source'||source.type!=='image'||source.current_payload.asset_ref!==outfitSourceRef||assetMap[outfitSourceRef]?.kind!=='image')return null;
    source.title='我的服装参考图';
    snapshot.public_assets.push({asset_ref:outfitSourceRef,kind:'image',mime_type:'image/*'});
  }
  for(const node of snapshot.nodes)node.editor_state.prompt='';
  const converted=convertDiscoveryCanvas(snapshot,{ids,assetMap});
  if(!converted.ok||!converted.graph)return null;
  const profile={sha256:sha,nodes:snapshot.nodes.length,edges:snapshot.edges.length,groups:snapshot.groups.length,assets:item.assets.length+Number(outfit),issueCounts:counts(original)};
  if(profile.assets!==Object.keys(assetMap).length)return null;
  return materializeGraph(item,sha,converted,assetMap,profile,now);
}
const bucket='discovery-canvas-materialized-certifications';
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
/** Mirrors canvas-storage: non-video model IDs are server-owned and never persisted from a public canvas. */
function storageGraph(graph:CanvasGraph):CanvasGraph{
 const normalized=normalizeCanvasGraph(graph);
 return {...normalized,nodes:normalized.nodes.map(node=>node.data.kind==='video'?node:{...node,data:Object.fromEntries(Object.entries(node.data).filter(([key])=>key!=='modelId')) as typeof node.data})};
}
const graphDigest=(graph:CanvasGraph)=>digest(JSON.stringify(storageGraph(graph)));
const counts=(result:DiscoveryCanvasImportResult)=>result.issues.reduce<Record<string,number>>((all,issue)=>(all[issue.code]=(all[issue.code]||0)+1,all),{});
const sameCounts=(left:Record<string,number>,right:Record<string,number>)=>JSON.stringify(Object.entries(left).sort())===JSON.stringify(Object.entries(right).sort());

/** Certifies byte-pinned public snapshots as owned, already-rendered
 * material. It never certifies regeneration or any private model/prompt logic. */
export function certifyMaterializedCanvas(item:DiscoveryItem,sourceSha256:string,result:DiscoveryCanvasImportResult,assetMap:DiscoveryOwnedAssetMap,now=Date.now()):{graph:CanvasGraph;certification:MaterializedCanvasCertification}|null{
 const profile=profiles[item.id];
 if(!profile||item.kind!=='canvas'||sourceSha256!==profile.sha256||!result.ok||!result.graph)return null;
 if(item.assets.length!==profile.assets||!sameCounts(counts(result),profile.issueCounts))return null;
 return materializeGraph(item,sourceSha256,result,assetMap,profile,now);
}
function materializeGraph(item:DiscoveryItem,sourceSha256:string,result:DiscoveryCanvasImportResult,assetMap:DiscoveryOwnedAssetMap,profile:Profile,now:number){
 if(!result.graph)return null;
 const sourceNodes=Array.isArray(item.snapshot.nodes)?item.snapshot.nodes as Record<string,unknown>[]:[],sourceEdges=Array.isArray(item.snapshot.edges)?item.snapshot.edges:[],sourceGroups=Array.isArray(item.snapshot.groups)?item.snapshot.groups:[];
 if(sourceNodes.length!==profile.nodes||sourceEdges.length!==profile.edges||sourceGroups.length!==profile.groups)return null;
 if(result.graph.nodes.length!==profile.nodes||result.graph.edges.length!==profile.edges||result.graph.groups.length!==profile.groups)return null;
 for(const node of sourceNodes){const kind=node.type,payload=node.current_payload;if(!payload||typeof payload!=='object'||Array.isArray(payload))return null;const value=payload as Record<string,unknown>;if(kind==='markdown'){if(typeof value.markdown!=='string'||!value.markdown.trim())return null;}else if(!['image','video','audio'].includes(String(kind))||typeof value.asset_ref!=='string'||!assetMap[value.asset_ref])return null;}
 let graph:CanvasGraph;
 try{graph=storageGraph({...result.graph,nodes:result.graph.nodes.map(node=>{if(node.data.kind==='text'){const text=node.data.resultText||node.data.prompt;if(!text.trim())throw Error('认证素材快照缺少文本结果');return {...node,data:{...node.data,mode:'input' as const,prompt:text,status:'succeeded'}};}const primary=node.data.resultAssetIds?.length?node.data.resultAssetIds:node.data.assetIds;if(!primary?.length)throw Error('认证素材快照缺少媒体结果');return {...node,data:{...node.data,mode:'input' as const,assetIds:[...primary],status:'succeeded'}};})});}catch{return null;}
 const mappedIds=Object.values(assetMap).map(asset=>asset.id).sort();if(JSON.stringify(canvasAssetIds(graph).sort())!==JSON.stringify(mappedIds))return null;
 const certification:MaterializedCanvasCertification={schemaVersion:1,status:'certified',sourceItemId:item.id,sourceSha256,graphSha256:graphDigest(graph),executionReady:true,executionMode:'materialized-snapshot',regenerationReady:false,billingMode:'zero-cost-owned-assets',nodes:profile.nodes,edges:profile.edges,groups:profile.groups,assets:profile.assets,sourceIssueCounts:profile.issueCounts,certifiedAt:now};
 return {graph,certification};
}

export function registerMaterializedCanvasCertification(owner:string,canvasId:string,certification:MaterializedCanvasCertification){const old=get<MaterializedCanvasCertification>(bucket,canvasId,owner);if(old&&(old.sourceSha256!==certification.sourceSha256||old.graphSha256!==certification.graphSha256))throw Error('画布素材快照认证来源不可替换');put(bucket,canvasId,owner,old||certification);return old||certification;}
export function readMaterializedCanvasCertification(owner:string,canvasId:string){const certification=get<MaterializedCanvasCertification>(bucket,canvasId,owner),canvas=get<CanvasDocument>('canvases',canvasId,owner);if(!certification||!canvas)return undefined;const graph:CanvasGraph={nodes:canvas.nodes,edges:canvas.edges,groups:canvas.groups,viewport:canvas.viewport};return graphDigest(graph)===certification.graphSha256?certification:undefined;}
