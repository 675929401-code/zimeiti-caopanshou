import {canvasReferenceIssue} from './canvas-reference-options';
import {cardVideoIssue} from './card-video-capabilities';
import {edgeType,graphOrder,type CanvasNodeData,type CanvasKind} from './canvas-schema';
import {commerceVideoNativeDurationOptions,commerceVideoResolutionOptions,commerceVideoSupportsAudioToggle} from './video-generation-capabilities';


// Fit the unobstructed part of the editor. Moving the viewport must never
// change a card's coordinates, its execution fingerprint or a saved output.
type Frame={x:number;y:number;width:number;height:number};
export function studioViewport(frame:Frame,screen:{width:number;height:number},inspector:boolean,previous?:{x:number;y:number;zoom:number}){
 const left=screen.width>=800?88:52,top=84;
 const right=screen.width-(inspector&&screen.width>=690?326:26),bottom=screen.height-86;
 const availableWidth=Math.max(100,right-left),availableHeight=Math.max(100,bottom-top);
 const zoom=Math.max(.1,Math.min(previous?.zoom??1,availableWidth/Math.max(1,frame.width),availableHeight/Math.max(1,frame.height)));
 const axis=(origin:number,length:number,start:number,available:number,last?:number)=>{
  const min=start-origin*zoom,max=min+available-length*zoom;
  if(last!==undefined&&previous?.zoom===zoom)return Math.min(max,Math.max(min,last));
  return Math.round((min+max)/2);
 };
 return {x:axis(frame.x,frame.width,left,availableWidth,previous?.x),y:axis(frame.y,frame.height,top,availableHeight,previous?.y),zoom};
}
export type StudioModel={id:string;displayName:string;memberPrice?:string;memberBilling?:{unit?:string};generationReady?:boolean;capabilities:Record<string,unknown>};
type Node={id:string;data:Omit<CanvasNodeData,'mode'>&{mode?:string}};
type Link={source:string;target:string;data?:{role?:string;edgeType?:string}};
type Graph={nodes:Node[];edges:Link[]};
type Directory={models:StudioModel[];defaultModelId?:string;userSelectable?:boolean};
export type StudioDirectory=Directory;
export type Recipe='hero'|'reel'|'story';
export const palette={text:'文案',image:'图片',video:'视频',audio:'音频'} as const;

export function videoChoices(model?:StudioModel){
 const c=model?.capabilities??{};
 const durations=model?commerceVideoNativeDurationOptions(c):[];
 const r=commerceVideoResolutionOptions(c);
 const ratios=Array.isArray(c.aspectRatios)?c.aspectRatios.map(String).filter(Boolean):[];
 return {durations,resolutions:r.options,ratios:ratios.length?ratios:['9:16','16:9','1:1'],audio:commerceVideoSupportsAudioToggle(c),
  defaultResolution:r.defaultResolution||r.options[0]||String(c.defaultResolution||'720p'),
  defaultDuration:durations.includes(Number(c.defaultDuration))?Number(c.defaultDuration):durations.includes(5)?5:durations[0]||5};
}
export function videoPatch(model:StudioModel,prev:Pick<Partial<CanvasNodeData>,'duration'|'aspectRatio'|'resolution'|'generateAudio'>={}):Partial<CanvasNodeData>{
 const v=videoChoices(model);
 return {modelId:model.id,aspectRatio:v.ratios.includes(prev.aspectRatio||'9:16')?prev.aspectRatio||'9:16':v.ratios[0],
  duration:prev.duration&&v.durations.includes(prev.duration)?prev.duration:v.defaultDuration,
  resolution:v.resolutions.find(v=>v.toLowerCase()===prev.resolution?.toLowerCase())||v.defaultResolution,
  generateAudio:v.audio?prev.generateAudio:undefined};
}
// Match canvasJobInput's persisted video defaults for legacy nodes. The
// inspector, validation and transfer must agree before a merchant requests a quote.
export function canvasStoredVideoSettings(data:Pick<CanvasNodeData,'aspectRatio'|'resolution'|'duration'|'generateAudio'>){
 return {aspectRatio:data.aspectRatio||'1:1',resolution:data.resolution||'720p',duration:data.duration||5,generateAudio:data.generateAudio};
}
// Only move a selectable per-second model. Never convert a legacy usage-based order.
export function canTransferCanvasVideo(catalog:Directory,modelId?:string){
 return !!modelId&&catalog.models.some(m=>m.id===modelId&&m.memberBilling?.unit==='output_second'&&m.generationReady===true&&m.capabilities.available!==false);
}
export function recommendedVideo(catalog:Directory){
 const eligible=(m:StudioModel)=>m.memberBilling?.unit==='output_second'&&m.capabilities.available!==false&&m.generationReady!==false;
 return catalog.models.find(m=>m.id===catalog.defaultModelId&&eligible(m))??catalog.models.find(eligible);
}

export async function approveCanvasAudioTransfer(audioReferenceIds:string[],
 ask:(request:{kind:'audio-transfer';count:number})=>Promise<{accepted:true}|null>){
 if(!audioReferenceIds.length)return true;
 return !!(await ask({kind:'audio-transfer',count:audioReferenceIds.length}))?.accepted;
}

export function canvasVideoTransfer(graph:Graph,nodeId:string,catalog:Directory){
 const nodes=new Map(graph.nodes.map(n=>[n.id,n.data]));
 const target=nodes.get(nodeId);
 if(!target||target.kind!=='video'||target.mode==='input'||!target.modelId||!canTransferCanvasVideo(catalog,target.modelId))
  throw Error('当前节点的模型选择已变化，请重新检查。');
 const referenceIssue=canvasReferenceIssue(graph,{id:nodeId,data:target});if(referenceIssue)throw Error(referenceIssue);
 const incoming=graph.edges.filter(e=>e.target===nodeId&&edgeType(e)!=='derived');
 const prompts:string[]=[];
 const reference:string[]=[],instructions:string[]=[],sound=new Set<string>();
 for(const edge of incoming){
  const source=nodes.get(edge.source);
  if(!source)throw Error('上游节点已移除，请检查连线。');
  const input=source.mode==='input'||source.kind==='text'&&!source.mode;
  const missing=()=>Error('请先完成“'+source.label+'”，再转到视频制作。');
  if(!input&&source.status!=='succeeded')throw missing();
  // Match workflowInput's prompt and reference ordering. Never silently
  // replace an unresolved upstream result with its generation request.
  const text=input?(source.kind==='text'?source.prompt:''):source.resultText;
  if(source.kind==='text'&&!text?.trim())throw missing();
  if(source.kind==='text'&&text)prompts.push(text);
  if(source.kind==='text')continue;
  const ids=input?source.assetIds:source.resultAssetIds;
  if(!ids?.length)throw missing();
  for(const assetId of ids){
   if(!assetId)throw missing();
   (edgeType(edge)==='instruction'?instructions:reference).push(assetId);
   if(source.kind==='audio')sound.add(assetId);
  }
 }
 if(target.prompt)prompts.push(target.prompt);
 const ids=[...new Set([...reference,...instructions])];
 const text=prompts.join('\n\n');
 if(!ids.length&&!text.trim())throw Error('请先为视频节点填写创作要求或连接素材。');
 const reason=canvasVideoIssues(graph,nodeId,catalog,target.modelId).get(target.modelId);
 if(reason)throw Error(reason);
 return {text,ids,settings:{modelId:target.modelId,...canvasStoredVideoSettings(target),audioReferenceIds:ids.filter(id=>sound.has(id))}};
}

export function planStudio(recipe:Recipe,brief:string,model?:StudioModel){
 const nodes:{id:string;position:{x:number;y:number};type:'commerce';data:CanvasNodeData}[]=[];
 const edges:{id:string;source:string;target:string;data:{edgeType:'instruction'|'reference';role?:string};label:string}[]=[];
 function make(kind:CanvasKind,label:string,x:number,y:number,prompt:string,generate=false){
  const id=crypto.randomUUID();
  const data:CanvasNodeData={kind,label,prompt,mode:generate?'generate':'input'};
  if(generate&&kind==='image')Object.assign(data,{skillId:'default',resolution:'1K',aspectRatio:recipe==='hero'?'1:1':'9:16'});
  if(generate&&kind==='video')Object.assign(data,model?videoPatch(model):{aspectRatio:'9:16',duration:5,resolution:'720p'});
  nodes.push({id,position:{x,y},type:'commerce',data});return id;
 }
 function link(source:string,target:string,media=false){
  edges.push({id:crypto.randomUUID(),source,target,label:media?'参考':'指令',data:media?{edgeType:'reference',role:'reference'}:{edgeType:'instruction'}});
 }
 const need=make('text','创作要求',0,0,brief.trim());
 if(recipe==='story'){
  const script=make('text','分镜脚本',450,0,'为这段需求写一段可直接交给视频模型的镜头描述。明确人物、动作、景别与动作衔接，只输出一条可拍摄的短镜头指令。',true);
  const film=make('video','生成短片',900,0,'按上游镜头指令拍摄，保持主体、空间和光线连续。',true);
  link(need,script);link(script,film);
 }else{
  const photo=make('image','商品参考图',0,318,'');
  const hero=make('image',recipe==='hero'?'商品主图':'首帧设计',450,159,'以参考商品为唯一主体，保留实物结构、配色和已有标识，按创作要求布光和构图，不添加未经提供的宣传文案。',true);
  link(need,hero);link(photo,hero,true);
  if(recipe==='reel'){
   const film=make('video','商品短片',900,159,'以生成图作为画面参考，镜头缓慢推进，展现商品细节。保持商品外观、比例和背景连续。',true);
   link(hero,film,true);link(need,film);
  }
 }
 return {nodes,edges,groups:[],title:({hero:'商品主图',reel:'商品短片',story:'脚本成片'})[recipe]};
}

// Compare executable inputs only. View changes never invalidate a result.
// A change propagates to descendants, but a source-only provenance link carries no data.
function signature(n:Node,links:Link[]){
 const d=n.data;
 return JSON.stringify([d.kind,d.mode||(d.kind==='text'?'input':'generate'),d.prompt,d.assetIds||[],d.modelId||'',d.skillId||'default',d.aspectRatio||'',d.resolution||'',d.duration||0,d.outputFormat||'',d.generateAudio,d.mention_document,
  links.filter(x=>x.target===n.id&&edgeType(x)!=='derived').map(x=>[x.source,edgeType(x),x.data?.role||''])]);
}
export function changedNodes(graph:Graph,prior:Graph){
 const before=new Map(prior.nodes.map(n=>[n.id,n]));
 const changed=new Set<string>();
 for(const n of graph.nodes){
  const old=before.get(n.id);
  if(!old||signature(n,graph.edges)!==signature(old,prior.edges))changed.add(n.id);
 }
 for(const id of changed)for(const edge of graph.edges)if(edge.source===id&&edgeType(edge)!=='derived')changed.add(edge.target);
 return changed;
}
export function dropObsoleteResults<T extends Graph>(next:T,prev:Graph):T{
 if(!next.nodes.some(n=>n.data.status||n.data.resultJobId||n.data.resultText||n.data.resultAssetIds?.length))return next;
 const invalid=changedNodes(next,prev),existing=new Set(prev.nodes.map(n=>n.id));
 if(!invalid.size)return next;
 return {...next,nodes:next.nodes.map(n=>{
  if(!invalid.has(n.id)||!existing.has(n.id))return n;
  const data={...n.data};
  delete data.resultJobId;delete data.resultText;delete data.resultAssetIds;delete data.status;delete data.thumbnailAssetId;
  if(data.mode!=='input')delete data.frameExtractions;
  return {...n,data};
 })};
}
export function canvasVideoIssues(graph:Graph,id:string,catalog:Directory,modelId?:string){
 const byId=new Map(graph.nodes.map(n=>[n.id,n.data])),target=byId.get(id);
 const refs={image:new Set<string>(),audio:new Set<string>(),video:new Set<string>()};
 for(const edge of graph.edges){
   if(edge.target!==id||edgeType(edge)==='derived')continue;
   const source=byId.get(edge.source);
   if(!source||source.kind==='text')continue;
   const ids=source.mode==='input'?source.assetIds:source.resultAssetIds;
   for(const assetId of ids?.length?ids:['pending:'+edge.source])refs[source.kind].add(assetId);
 }
 const counts={images:refs.image.size,videos:refs.video.size,audios:refs.audio.size};
 return new Map(catalog.models.filter(m=>!modelId||m.id===modelId).map(model=>{
   // Selecting a different model applies videoPatch. For validation and replay
   // always use the exact node settings, including an explicit sound choice.
   const selecting=!modelId&&target&&target.modelId!==model.id;
   const settings=selecting?{...videoPatch(model,target),generateAudio:target.generateAudio}
     :target?.modelId?canvasStoredVideoSettings(target):target||{};
   return [model.id,cardVideoIssue(model,settings,counts)];
 }));
}

// Called only as a new video node is created. Evaluate the incoming edges
// first, including pending upstream results. Never replace an explicit choice.
export function newCanvasVideoSettings(graph:Graph,id:string,catalog:Directory):Partial<CanvasNodeData>{
 const target=graph.nodes.find(n=>n.id===id)?.data;
 if(!target||target.kind!=='video'||target.mode==='input'||target.modelId)return {};
 const issues=canvasVideoIssues(graph,id,catalog);
 const models=catalog.models.filter(m=>m.generationReady===true&&issues.get(m.id)==='');
 const model=recommendedVideo({...catalog,models});
 return model?videoPatch(model,target):{};
}

export function checkStudio(graph:Graph,selected?:string[],catalog?:Directory){
 const ids=new Set(selected?.length?selected:graph.nodes.map(n=>n.id));
 const edges=graph.edges.filter(e=>edgeType(e)!=='derived');
 for(const id of ids)for(const e of edges)if(e.target===id)ids.add(e.source);
 const ordered=graphOrder(graph.nodes,edges).filter(id=>ids.has(id));
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const issues:{id:string;reason:string}[]=[];
 let calls=0;
 for(const id of ordered){
  const d=byId.get(id)!.data;
  const incoming=edges.filter(e=>e.target===id);
  const issue=(reason:string)=>issues.push({id,reason});
  if(d.mode==='input'||(!d.mode&&d.kind==='text')){
   if(incoming.length)issue('输入节点不处理上游内容，请改为调用模型或断开连线');
   else if(d.kind==='text'?!d.prompt.trim():!d.assetIds?.length)issue(d.kind==='text'?'填写创作要求':'添加'+palette[d.kind]+'素材');
   continue;
  }
  calls++;
  const referenceIssue=canvasReferenceIssue(graph,{id,data:d});if(referenceIssue)issue(referenceIssue);
  if(d.kind==='video'&&!d.modelId)issue('选择视频模型');
  else if(d.kind==='video'&&catalog&&!catalog.models.some(m=>m.id===d.modelId&&m.memberBilling?.unit==='output_second')&&!(selected?.length&&!selected.includes(id)&&d.status==='succeeded'&&d.resultAssetIds?.length))issue('原模型暂不可用，请在节点中重新选择按输出秒计费的视频模型。');
  else if(!d.prompt.trim()&&!incoming.some(e=>byId.get(e.source)?.data.kind==='text'))issue('填写创作要求或连接文字节点');
  else if(d.kind==='video'&&catalog&&d.modelId&&!(selected?.length&&!selected.includes(id)&&d.status==='succeeded'&&d.resultAssetIds?.length)){
   const reason=canvasVideoIssues(graph,id,catalog,d.modelId).get(d.modelId);
   if(reason)issue(reason);
  }
 }
 return {ordered,issues,calls};
}
