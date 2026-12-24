import {edgeType,executionEdges,graphOrder} from './canvas-schema';
import type {WorkflowNode,WorkflowEdge} from '../server/workflow-selection';

// Keep property order stable for quotes and workflows already stored by the server.
export function executionPayload(id:string,d:WorkflowNode['data'],edges:WorkflowEdge[],mentionDocument:string,visit:(id:string)=>string){
 return {kind:d.kind,mode:d.mode||(d.kind==='text'?'input':'generate'),prompt:d.prompt,modelId:d.modelId||'',skillId:d.skillId||'default',assetIds:d.assetIds||[],resolution:d.resolution||'',aspectRatio:d.aspectRatio||'',duration:d.duration||0,outputFormat:d.outputFormat||'',generateAudio:d.generateAudio===undefined?'':String(d.generateAudio),mentionDocument:mentionDocument,parents:edges.filter(e=>e.target===id).map(e=>({source:e.source,role:e.data?.role||'',...(edgeType(e)==='instruction'?{edgeType:'instruction'}:{}),fingerprint:visit(e.source)}))};
}

async function hash(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}

export async function browserNodeFingerprints(nodes:WorkflowNode[],all:WorkflowEdge[]){
 const edges=executionEdges(all);
 const result=new Map<string,string>();
 const allNodes=new Map(nodes.map(n=>[n.id,n]));
 for(const id of graphOrder(nodes,edges)){
  const d=allNodes.get(id)!.data;
  const digest=d.mention_document?await hash(d.mention_document):'';
  result.set(id,await hash(executionPayload(id,d,edges,digest,parent=>result.get(parent)!)));
 }
 return result;
}
