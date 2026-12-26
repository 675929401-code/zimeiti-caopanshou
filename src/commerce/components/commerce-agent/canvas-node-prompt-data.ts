import type {UserPrompt} from '../../server/user-prompts';
import type {UserPromptCapture} from './user-prompt-library';
import {getImageInputContract} from '../../image-input-contract';
import type {CanvasEdit} from '../../shared/canvas-history';
import {normalizeCanvasGraph,type CanvasNode} from '../../shared/canvas-schema';
import type {CanvasMention} from '../../shared/canvas-mentions';
import {canvasReferenceOptions,canvasReferenceIssue,reconcileCanvasNumbers} from '../../shared/canvas-reference-options';
import {createImageReferenceDocument} from '../../shared/image-reference-mentions';

function editable(graph:CanvasEdit,id:string){
 const node=graph.nodes.find(n=>n.id===id);
 if(!node||node.data.kind==='audio'||node.data.kind!=='text'&&node.data.mode==='input')
  throw Error('请选中可编辑的文字、图片或视频节点。');
 return node;
}

export function captureCanvasPrompt(graph:CanvasEdit,id:string,confirmReferences:boolean):UserPromptCapture{
 const node=editable(graph,id),d=node.data;
 const choices=canvasReferenceOptions(graph,node);
 const refs=choices.map((choice,i)=>{
  const source=graph.nodes.find(n=>n.id===choice.sourceNodeId)!;
  const saved=choice.assetId||(source.data.status==='succeeded'?choice.preview:undefined);
  const mention=d.mention_document?.mentions.find(m=>m.status==='resolved'&&m.sourceNodeId===choice.sourceNodeId&&m.assetId===choice.assetId&&m.slot===choice.slot);
  return {instanceId:mention?.instanceId||'canvas-prompt-'+i,assetId:saved||'',slot:choice.slot,
   name:'@'+choice.label+' · '+choice.name,type:choice.kind+'/*',available:!!saved};
 });
 const metadata:UserPromptCapture['metadata_json']=d.kind==='image'?{image_skill_id:d.skillId||'default',aspect_ratio:d.aspectRatio,resolution:d.resolution,format:d.outputFormat}:
  d.kind==='video'?{aspect_ratio:d.aspectRatio,resolution:d.resolution,duration:d.duration,generate_audio:d.generateAudio}:{};
 const signature=JSON.stringify([id,d.kind,d.prompt,metadata,d.mention_document,refs,choices.map(c=>c.sourceNodeId)]);
 if(confirmReferences){
  if(refs.some(r=>!r.assetId))throw Error('有相连素材尚未生成。可勾选“不保存参考素材”，仅保存正文。');
  const issue=canvasReferenceIssue(graph,node);
  if(issue)throw Error(issue);
  for(const token of d.prompt.matchAll(/@(图片|视频|音频)\d+/gu)){
   if(!d.mention_document?.mentions.some(m=>m.start===token.index&&'@'+m.label===token[0]&&m.status==='resolved'))
    throw Error('请用 @ 菜单选取素材，或勾选“不保存参考素材”。');
  }
  if(d.kind==='image')metadata.imageReferenceDocument=createImageReferenceDocument(d.prompt,refs,getImageInputContract(d.skillId||'default').slots.map(s=>s.id));
 }
 return {prompt_text:d.prompt,context_type:'canvas-'+d.kind,source_type:'canvas',capture_signature:signature,
  metadata_json:metadata,reference_elements_json:refs};
}

function placeInput(nodes:CanvasNode[],target:CanvasNode,kind:'image'|'video'|'audio',name:string,assetId:string):CanvasNode{
 const position={x:target.position.x-420,y:target.position.y};
 while(nodes.some(n=>Math.abs(n.position.x-position.x)<355&&Math.abs(n.position.y-position.y)<260))position.y+=290;
 return {id:crypto.randomUUID(),type:'commerce',position,data:{kind,label:name.slice(0,120),prompt:'',mode:'input',assetIds:[assetId]}};
}

export function applyCanvasPrompt(graph:CanvasEdit,id:string,item:UserPrompt):CanvasEdit{
 const node=editable(graph,id),kind=node.data.kind,refs=item.reference_elements_json;
 const metadata=item.metadata_json;
 if(refs.length&&(kind==='text'||!['canvas-'+kind,kind].includes(item.context_type)))
  throw Error('请选择相同类型的节点，或使用未附带参考素材的提示词。');
 if(refs.some(ref=>ref.available!==true))throw Error('有参考素材已失效。请在我的提示词中核对或编辑后再应用。');
 if(kind==='image'&&refs.length&&(metadata.image_skill_id||'default')!==(node.data.skillId||'default'))
  throw Error('提示词的图片技能与当前节点不同，请先切换到对应技能。');
 // Never replace a pre-existing connection or match a reference by name or index.
 const nodes=[...graph.nodes],edges=[...graph.edges],draft={...graph,nodes,edges};
 const saved=new Map<string,typeof refs[number]>(),counts={image:0,video:0,audio:0};
 const prefixes={image:'图片',video:'视频',audio:'音频'};
 for(const ref of refs){
  const media=ref.type.split('/')[0];
  if(media!=='audio'&&media!=='video'&&media!=='image'||kind==='image'&&media!=='image')
   throw Error('参考素材类型与节点不符。');
  saved.set(prefixes[media]+(++counts[media]),ref);
  if(canvasReferenceOptions(draft,node).some(c=>c.preview===ref.assetId&&c.slot===ref.slot))continue;
  const input=placeInput(nodes,node,media,ref.name,ref.assetId);
  nodes.push(input);
  edges.push({id:crypto.randomUUID(),source:input.id,target:id,label:'参考',data:{edgeType:'reference',role:ref.slot}});
 }
 const options=canvasReferenceOptions(draft,node);
 if(kind==='image'){
  const contract=getImageInputContract(node.data.skillId||'default');
  if(options.length>contract.mediaMaxCount.image)throw Error('应用后会超过当前图片技能的参考素材总数，请先调整连线。');
  for(const slot of contract.slots){
   if(options.filter(c=>c.slot===slot.id).length>slot.max)
    throw Error('应用后会超过当前图片技能的参考素材上限，请先调整连线。');
  }
 }
 const text=item.prompt_text,mentions:CanvasMention[]=[];
 if(kind!=='text')for(const token of text.matchAll(/@(图片|视频|音频)\d+/gu)){
  const start=token.index!,label=token[0].slice(1),end=start+token[0].length;
  const explicit=metadata.imageReferenceDocument?.mentions.find(m=>m.start===start&&m.end===end);
  const ref=metadata.imageReferenceDocument
   ?refs.find(r=>explicit?.status==='resolved'&&r.instanceId===explicit.instanceId&&r.assetId===explicit.assetId&&r.slot===explicit.slot)
   :saved.get(label);
  const input=ref&&options.find(c=>c.preview===ref.assetId&&c.slot===ref.slot);
  mentions.push({start,end,label,instanceId:ref?.instanceId||null,sourceNodeId:input?.sourceNodeId||null,assetId:input?.assetId||null,
   slot:input?.slot||null,status:input?'resolved':'missing'});
 }
 const doc=mentions.length?reconcileCanvasNumbers(draft,node,{version:1,text,mentions}):undefined;
 nodes[nodes.indexOf(node)]={...node,data:{...node.data,prompt:doc?.text??text,mention_document:doc}};
 normalizeCanvasGraph(draft);
 return draft;
}
