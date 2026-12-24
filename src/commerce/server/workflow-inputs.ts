import {canvasReferenceIssue} from '../shared/canvas-reference-options';
import {validateImageReferenceDocument} from '../shared/image-reference-mentions';
import {resolveAgentPlanInput,type PlanStepExecution} from './agent-plan-compiler';
import {createHash} from 'node:crypto';
import {IMAGE_SKILLS} from '../components/commerce-agent/catalog';
import {readAsset,assertAssetIntegrity} from './assets';
import {executionEdges,edgeType} from '../shared/canvas-schema';
import type {WorkflowNode,WorkflowEdge} from './workflow-selection';
import {validateImageInput,validateImageTextSources} from '../image-input-contract';
export type WorkflowOutput={text:string;assets:{id:string;slot:string}[]};
export type TextInstructionSource={sourceNodeId:string;kind:'text';text:string;contentHash:string;role:'instruction'|'reference'|'derived'};
export type MediaInstructionSource={sourceNodeId:string;kind:'image'|'video'|'audio';role:string|null;assets:{id:string;slot:string}[]};
export type InstructionSources={text:TextInstructionSource[];media:MediaInstructionSource[]};
export function verifyWorkflowRoles(nodes:WorkflowNode[],edges:WorkflowEdge[]){for(const edge of executionEdges(edges)){const source=nodes.find(n=>n.id===edge.source),target=nodes.find(n=>n.id===edge.target);if(!source||!target)throw Error('画布连线无效');if(source.data.kind==='text')continue;const slot=edge.data?.role;if(target.data.kind==='image'){const skill=IMAGE_SKILLS.find(s=>s.id===(target.data.skillId||'default'));if(!skill)throw Error('图片技能不存在');const role=slot||skill.slots.find(s=>s.kinds.includes(source.data.kind as 'image'|'video'|'audio'))?.id;if(!skill.slots.some(s=>s.id===role&&s.kinds.includes(source.data.kind as 'image'|'video'|'audio')))throw Error(`“${target.data.label}”的连线角色与图片技能不匹配`);}else if(target.data.kind==='video'&&slot&&(!['reference','sound'].includes(slot)||slot==='sound'&&source.data.kind!=='audio'||slot==='reference'&&source.data.kind==='audio'))throw Error('视频连线角色与素材类型不匹配');}}
export function workflowInput(owner:string,target:WorkflowNode,nodes:WorkflowNode[],edges:WorkflowEdge[],steps:Record<string,{status?:string;output?:WorkflowOutput}>,planStep?:PlanStepExecution,
 resolveAsset:(id:string,owner:string)=>{id:string;type:string}|undefined=readAsset){
 if(planStep)return {...resolveAgentPlanInput(owner,target,nodes,edges,steps,planStep),instructionSources:{text:[],media:[]} satisfies InstructionSources};
 const incoming=executionEdges(edges).filter(e=>e.target===target.id),firstSlot=(IMAGE_SKILLS.find(s=>s.id===target.data.skillId)||IMAGE_SKILLS[0]).slots[0]?.id||'reference';
 const textSources:TextInstructionSource[]=incoming.flatMap(e=>{const source=nodes.find(n=>n.id===e.source),text=steps[e.source]?.output?.text||'';return source?.data.kind==='text'?[{sourceNodeId:source.id,kind:'text' as const,text,contentHash:createHash('sha256').update(text).digest('hex'),role:edgeType(e)}]:[];});
 const mediaInstructions:MediaInstructionSource[]=incoming.filter(e=>edgeType(e)==='instruction').flatMap(e=>{const source=nodes.find(n=>n.id===e.source);if(!source||source.data.kind==='text')return [];const role=e.data?.role||null;const assets=(steps[e.source]?.output?.assets||[]).map(a=>{const asset=resolveAsset(a.id,owner);if(!asset)throw Error('上游输出素材不存在或不属于当前账号');return {id:a.id,slot:role||(target.data.kind==='video'&&asset.type.startsWith('audio/')?'sound':firstSlot)};});return assets.length?[{sourceNodeId:source.id,kind:source.data.kind as 'image'|'video'|'audio',role,assets}]:[];});
 // Media outputs may carry their own generation instructions as display text.
 // A reference contributes its asset. Only a text node supplies a script.
 const prompt=[...textSources.map(source=>source.text).filter(Boolean),target.data.prompt].join('\n\n');
 const references=[...incoming.filter(e=>edgeType(e)!=='instruction'),...incoming.filter(e=>edgeType(e)==='instruction'&&nodes.find(n=>n.id===e.source&&n.data.kind!=='text'))].flatMap(e=>(steps[e.source]?.output?.assets||[]).map(a=>{const asset=resolveAsset(a.id,owner);if(!asset)throw Error('上游输出素材不存在或不属于当前账号');return {id:a.id,slot:e.data?.role||(target.data.kind==='video'&&asset.type.startsWith('audio/')?'sound':firstSlot)};}));
 const seen=new Set<string>(),uniqueReferences=references.filter(r=>{const key=r.id+':'+r.slot;if(seen.has(key))return false;seen.add(key);return true;});
 const instructionSources:InstructionSources={text:textSources,media:mediaInstructions};
 const issue=canvasReferenceIssue({nodes,edges},target);
 if(issue)throw Error(issue);
 const doc=target.data.kind==='image'?target.data.mention_document:undefined;
 const numbered=doc?.mentions.filter(m=>/^图片\d+$/u.test(m.label))||[];
 const scopedReferences:{id:string;slot:string;instanceId?:string}[]=uniqueReferences;
 let imageReferenceDocument;
 if(doc&&numbered.length){
  // Include unmentioned inputs too. The image contract requires one stable
  // instance per asset/role and ranges referring to the full submitted text.
  const prefix=prompt.length-doc.text.length;
  const mentions=numbered.map(m=>{
   const outputs=steps[m.sourceNodeId!]?.output?.assets||[];
   const assetId=m.assetId||outputs[0]?.id;
   const ref=scopedReferences.find(r=>r.id===assetId&&r.slot===m.slot);
   if(!ref||!outputs.some(a=>a.id===assetId)||!m.instanceId||ref.instanceId&&ref.instanceId!==m.instanceId)
    throw Error('图片引用与上游素材不一致，请重新选择。');
   ref.instanceId=m.instanceId;
   return {instanceId:m.instanceId,assetId:ref.id,slot:ref.slot,label:'@'+m.label,
    start:m.start+prefix,end:m.end+prefix,status:'resolved' as const};
  });
  scopedReferences.forEach((r,index)=>{r.instanceId??='canvas-ref:'+index;});
  const slots=(IMAGE_SKILLS.find(s=>s.id===target.data.skillId)||IMAGE_SKILLS[0]).slots.map(s=>s.id);
  imageReferenceDocument=validateImageReferenceDocument({version:1,text:prompt,mentions},prompt,
   scopedReferences.map(r=>({assetId:r.id,slot:r.slot,instanceId:r.instanceId!,name:r.id})),slots);
 }
 if(target.data.kind==='image'){
  validateImageTextSources(target.data.skillId||'default',textSources);
  validateImageInput({skillId:target.data.skillId||'default',prompt,references:scopedReferences},scopedReferences.map(r=>resolveAsset(r.id,owner)!));
 }
 return {prompt,textSources,instructionSources,references:scopedReferences,imageReferenceDocument};
}
// Project immediate upstream outputs through the same role, ordering and
// deduplication rules used at execution. Future IDs never leave preflight.
export async function canvasQuoteInput(owner:string,target:WorkflowNode,nodes:WorkflowNode[],edges:WorkflowEdge[],
 steps:Record<string,{output?:WorkflowOutput}>,verified:Set<string>){
 const projected:Record<string,{output?:WorkflowOutput}>={};
 const future=new Map<string,{id:string;type:string}>();
 for(const edge of executionEdges(edges)){
  if(edge.target!==target.id||Object.hasOwn(projected,edge.source))continue;
  const upstream=nodes.find(n=>n.id===edge.source);
  if(!upstream)throw Error('上游节点已移除，请重新连接');
  const {kind,mode,assetIds,prompt}=upstream.data;
  const prior=steps[upstream.id]?.output;
  if(prior)projected[upstream.id]={output:prior};
  else if(mode==='input'||kind==='text'&&mode!=='generate'){
   for(const id of assetIds||[]){
    const asset=readAsset(id,owner);
    if(!asset||!asset.type.startsWith(kind+'/'))throw Error('节点素材已失效或与输入类型不匹配');
   }
   projected[upstream.id]={output:{text:prompt,assets:(assetIds||[]).map(id=>({id,slot:'reference'}))}};
  }else if(kind==='text')projected[upstream.id]={output:{text:'待生成的上游文案',assets:[]}};
  else{
   const id=crypto.randomUUID();
   future.set(id,{id,type:kind==='image'?'image/png':kind==='video'?'video/mp4':'audio/mpeg'});
   projected[upstream.id]={output:{text:prompt,assets:[{id,slot:'reference'}]}};
  }
 }
 const assembled=workflowInput(owner,target,nodes,edges,projected,undefined,(id,user)=>future.get(id)||readAsset(id,user));
 const draft=canvasJobInput(target,assembled),assets:{id:string;type:string}[]=[];
 for(const ref of draft.references){
  const pending=future.get(ref.id);
  if(pending){assets.push(pending);continue;}
  const asset=readAsset(ref.id,owner);
  if(!asset||asset.owner!==owner)throw Error('上游素材已删除或不属于当前账号');
  if(!verified.has(asset.id)){
   try{await assertAssetIntegrity(asset);}catch{throw Error('上游素材文件不可用，请重新选择后再报价');}
   verified.add(asset.id);
  }
  assets.push(asset);
 }
 return {draft,assets,referenceCount:assets.length,pendingReferenceCount:future.size};
}
/** Pure canvas node → JobInput projection; no owner/state access so tests can check the request contract. */
export function canvasJobInput(node:WorkflowNode,assembled:{prompt:string;references:{id:string;slot:string;instanceId?:string}[];imageReferenceDocument?:unknown}){
 return {kind:(node.data.kind==='text'?'agent':node.data.kind) as 'agent'|'image'|'video',modelId:node.data.modelId!,prompt:assembled.prompt,skillId:node.data.skillId||'default',references:assembled.references,...(assembled.imageReferenceDocument?{imageReferenceDocument:assembled.imageReferenceDocument as import('./jobs').JobInput['imageReferenceDocument']}:{}),aspectRatio:node.data.aspectRatio||'1:1',resolution:node.data.resolution||(node.data.kind==='image'?'2K':'720p'),duration:node.data.duration||5,...(node.data.kind==='image'&&node.data.outputFormat!==undefined?{format:node.data.outputFormat}:{}),...(node.data.kind==='video'&&node.data.generateAudio!==undefined?{generateAudio:node.data.generateAudio}:{})};
}
