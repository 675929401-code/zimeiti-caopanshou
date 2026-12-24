import {edgeType,normalizeCanvasGraph,type CanvasGraph,type CanvasNode,type CanvasNodeData} from './canvas-schema';
import {canvasVideoIssues,newCanvasVideoSettings,type StudioDirectory} from './canvas-studio';

type Base={grid:CanvasNode;script?:CanvasNode;clothes:string[];makeId:()=>string;origin:{x:number;y:number}};
const make=(id:string,x:number,y:number,data:CanvasNodeData):CanvasNode=>({id,type:'commerce',position:{x,y},data});
const garmentPrompt='按宫格图逐格换装。只用服装参考图确定同一件衣服的正背面、颜色、版型和局部细节。保持各格顺序、景别、人物动作和背景，所有镜头穿着一致，不能沿用原衣服或虚构标识。若另有单独的人像参考，只用于人物外观。';
const scriptPrompt='根据前面的原片拆解和下方服装图改写一版可直接拍摄的分镜脚本。沿用镜头节奏与动作，商品细节只写新衣服图片能确认的部分。不要照搬旧商品、明星背书、价格或促销。给出逐镜起止时间、运镜、展示动作和自然中文口播。只输出成片脚本，控制在 1000 字内。';
const filmPrompt='按换装分镜图从左至右、从上到下依次演绎，结合脚本衔接动作。服装图只决定服装外观和细节，人物参考仅决定人物外观。保持同一人的衣着、面貌与动作连续，口播与动作同步。输出全屏连续视频，不出现拼图、格线、镜号或叠图。';
export function outfitBranch({grid,script,clothes,makeId,origin:{x,y}}:Base){
 const nodes:CanvasNode[]=[],edges:CanvasGraph['edges']=[];
 const add=(dx:number,dy:number,data:CanvasNodeData)=>{
  const n=make(makeId(),x+dx,y+dy,data);nodes.push(n);return n;
 };
 const link=(a:CanvasNode,b:CanvasNode,role?:string)=>edges.push({id:makeId(),source:a.id,target:b.id,
  data:role?{edgeType:'reference',role}:{edgeType:'instruction'},label:role?'参考':'指令'});
 const dress=add(0,324,{kind:'image',label:'服装图 · 正背面与细节',mode:'input',prompt:'',assetIds:clothes});
 const shots=add(428,0,{kind:'image',mode:'generate',label:'替换服装分镜',skillId:'storyboard-replace',prompt:garmentPrompt,aspectRatio:'16:9',resolution:'2K'});
 const text=add(428,396,{kind:'text',mode:'generate',label:'改写服装脚本',prompt:script?scriptPrompt:
   '先看首张分镜图，按格子顺序提取镜头、景别和动作，再根据后面的服装参考图写一段逐镜带货脚本。不要假设听到原片台词。只写可见细节和原创中文口播，不虚构价格和功效。仅输出脚本，控制在 1000 字内。'});
 const film=add(870,170,{kind:'video',mode:'generate',label:'分镜成片',prompt:filmPrompt,duration:15,resolution:'720p',aspectRatio:'9:16',generateAudio:true});
 link(grid,shots,'grid');link(dress,shots,'reference');
 if(script)link(script,text);else link(grid,text,'reference');
 link(dress,text,'reference');
 link(text,film);link(shots,film,'reference');link(dress,film,'reference');
 return {nodes,edges,dress,shots,text,film};
}
export function outfitTemplate(input:{source:string;grid:string;script:string;clothes:string[];makeId:()=>string}):CanvasGraph{
 const id=input.makeId;
 const video=make(id(),0,235,{kind:'video',mode:'input',label:'参考原片',prompt:'',assetIds:[input.source]});
 const grid=make(id(),405,0,{kind:'image',mode:'input',label:'逐秒分镜图',prompt:'',assetIds:[input.grid]});
 const script=make(id(),405,652,{kind:'text',mode:'input',label:'原片脚本拆解',prompt:input.script.replace(/<br\s*\/?>/gi,'\n').trim()});
 const branch=outfitBranch({grid,script,clothes:input.clothes,makeId:id,origin:grid.position});
 const nodes=[video,grid,script,...branch.nodes];
 const edges=branch.edges.concat([grid,script].map(n=>({id:id(),source:video.id,target:n.id,label:'派生来源',data:{edgeType:'derived' as const}})));
 return normalizeCanvasGraph({nodes,edges,groups:[],viewport:{x:99,y:95,zoom:.55}});
}

// Match the actual edges instead of mutable labels. A generic storyboard skill
// with no matching script and film must keep its regular editor behavior.
export function outfitLinks(graph:Pick<CanvasGraph,'nodes'|'edges'>){
 const {nodes,edges}=graph;
 const targets=new Map<string,Set<string>>();
 for(const e of edges)if(edgeType(e)!=='derived'){
  if(!targets.has(e.source))targets.set(e.source,new Set());
  targets.get(e.source)!.add(e.target);
 }
 const feeds=(source:string,target:string)=>targets.get(source)?.has(target);
 const links:{dress:CanvasNode;shots:CanvasNode;script:CanvasNode;film:CanvasNode;grid:CanvasNode;portrait?:CanvasNode}[]=[];
 for(const shots of nodes.filter(n=>n.data.kind==='image'&&n.data.mode==='generate'&&n.data.skillId==='storyboard-replace')){
  const gridId=edges.find(e=>e.target===shots.id&&e.data?.role==='grid'&&edgeType(e)==='reference')?.source;
  const grid=nodes.find(n=>n.id===gridId);
  const film=nodes.find(n=>feeds(shots.id,n.id)&&n.data.kind==='video'&&n.data.mode==='generate');
  if(!film||!grid)continue;
  const script=nodes.find(n=>n.data.kind==='text'&&feeds(n.id,film.id));
  if(!script)continue;
  const refs=nodes.filter(n=>n.data.kind==='image'&&n.data.mode==='input'&&n.id!==grid.id&&feeds(n.id,shots.id)&&feeds(n.id,film.id));
  const dress=refs.find(n=>edges.some(e=>e.source===n.id&&e.target===script.id));
  if(dress)links.push({dress,shots,script,film,grid,portrait:refs.find(n=>n!==dress)});
 }
 return links;
}
export function outfitVideoDefaults(graph:CanvasGraph,film:CanvasNode,models:StudioDirectory){
 const compatible=models.models.filter(m=>{
  const candidate={...film,data:{...film.data,modelId:m.id}};
  return !canvasVideoIssues({...graph,nodes:graph.nodes.map(n=>n.id===film.id?candidate:n)},film.id,models,m.id).get(m.id);
 });
 return newCanvasVideoSettings(graph,film.id,{...models,models:compatible});
}

export function editableShotScript(graph:CanvasGraph,id:string){
 if(!outfitLinks(graph).some(row=>row.script.id===id&&row.script.data.mode==='generate'))throw Error('请重新选中改写脚本。');
 return normalizeCanvasGraph({...graph,nodes:graph.nodes.map(n=>n.id!==id?n:{...n,data:{
  label:'我的分镜脚本',kind:'text',mode:'input',prompt:n.data.resultText?.trim()||''
 }}),edges:graph.edges.map(e=>e.target!==id?e:{...e,label:'派生来源',data:{edgeType:'derived'}})});
}

export function addPortrait(graph:CanvasGraph,dressId:string,assetId:string,makeId:()=>string){
 const flow=outfitLinks(graph).find(link=>link.dress.id===dressId);
 if(!flow)throw Error('请先连接分镜、服装、脚本与成片。');
 if(flow.dress.data.assetIds?.includes(assetId)||flow.grid.data.assetIds?.includes(assetId))throw Error('人物图应与服装图和分镜图分开选择。');
 if(flow.portrait){
  return {...graph,nodes:graph.nodes.map(n=>n.id===flow.portrait?.id?{...n,data:{...n.data,assetIds:[assetId]}}:n)};
 }
 const id=makeId();
 const portrait=make(id,flow.shots.position.x,flow.shots.position.y+714,{kind:'image',mode:'input',label:'人物参考图',prompt:'',assetIds:[assetId]});
 const edges=[...graph.edges];
 for(const destination of [flow.shots,flow.film])edges.push({id:makeId(),source:id,target:destination.id,label:'参考',data:{edgeType:'reference',role:'reference'}});
 return normalizeCanvasGraph({...graph,nodes:[...graph.nodes,portrait],edges});
}

export function analyzeVideoBranch(graph:CanvasGraph,source:CanvasNode,makeId:()=>string){
 const id=makeId(),position=vacant(graph,source.position.x+410,source.position.y+320);
 const script=make(id,position.x,position.y,{kind:'text',mode:'generate',label:'原片脚本拆解',
  prompt:'只根据所给视频抽帧，按镜头顺序拆解构图、场景、动作、运镜和商品展示。分清可见字幕与推测，不假定听到原声，不补写原台词或未见卖点。只给可编辑的逐镜文字，供后续替换商品或改写口播。'});
 const edge={id:makeId(),source:source.id,target:id,label:'参考',data:{edgeType:'reference' as const,role:'reference'}};
 return {id,graph:normalizeCanvasGraph({...graph,nodes:[...graph.nodes,script],edges:[...graph.edges,edge]})};
}
export function vacant(graph:Pick<CanvasGraph,'nodes'>,x:number,y:number){
 while(graph.nodes.some(n=>Math.abs(x-n.position.x)<360&&Math.abs(y-n.position.y)<284))y+=320;
 return {x,y};
}
