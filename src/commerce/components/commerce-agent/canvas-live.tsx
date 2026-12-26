'use client';
import {useCommerceQuoteCash,QuoteCashNotice} from './commerce-wallet';
import {workspaceInputs} from '@/commerce/shared/transient-workspace';
import {CanvasLessonDialog,canvasLessons} from '@/features/commerce-studio/canvas-lesson-dialog';
import {DiscoveryCanvasPreview} from './discovery-gallery';
import type {CanvasImportReview} from '../../shared/canvas-schema';
import {useCanvasAutosave,canvasDraftKey,announceCanvasChange} from './canvas-draft-controller';
import {canvasLocalVersions} from './canvas-local-drafts';
import {AssetPicker} from './asset-picker';
import {CanvasShareDialog} from './canvas-share-dialog';
import {editableShotScript,outfitLinks,outfitBranch,addPortrait,analyzeVideoBranch,outfitVideoDefaults,vacant} from '../../shared/outfit-storyboard';
import {CanvasFrameTools} from './canvas-frame-tools';
import {planFrameInsertion,type CanvasExtractedFrame} from './canvas-frame-insertion';
import {ImageRevision} from './image-revision';
import {CanvasReferencePrompt} from './canvas-reference-prompt';
import {CanvasNodePrompts} from './canvas-node-prompts';
import {useVideoPreflight} from './video-preflight';
import {changeCanvasImageSkill,groupedCanvasSkills,generalCanvasSkills} from './canvas-image-skills';
import {CanvasEditorTools,CanvasConversation} from './canvas-editor-tools';
import {CanvasStart,NodeFoot,NodeTools,RunCheck,StudioQuote,studioEdges,statuses,type CanvasExecutionQuote} from './canvas-studio';
import {browserNodeFingerprints} from '../../shared/canvas-fingerprint';
import {approveCanvasAudioTransfer,canvasVideoIssues,canvasVideoTransfer,canTransferCanvasVideo,checkStudio,changedNodes,dropObsoleteResults,planStudio,studioViewport,newCanvasVideoSettings,type Recipe,type StudioDirectory} from '../../shared/canvas-studio';
import {createContext,useContext,useState,useEffect,useEffectEvent,useRef,useCallback} from 'react';
import {ReactFlow,ReactFlowProvider,Background,useReactFlow,MiniMap,Handle,Position,applyNodeChanges,applyEdgeChanges,type Node,type Edge,type NodeProps,type NodeChange,type EdgeChange} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {Plus,ArrowLeft,ArrowRight,Music,Share2,FileText,Image as ImageIcon,Video,Save,Play,Download,Upload,Trash2,Grid2X2,Copy,Undo2,Redo2,Group,Ungroup,Pencil} from 'lucide-react';
import {IMAGE_SKILLS,DETAIL_PANELS} from './catalog';
import {api,type UIAsset,type Runtime} from './runtime-ui';
import type {Workflow} from '../../server/workflows';
import {normalizeCanvasGraph,defaultCanvasViewport,edgeType,type CanvasNodeData,type CanvasGroup,type CanvasViewport,type CanvasGraph} from '../../shared/canvas-schema';
import {groupBounds,removeGraphNodes,createGraphGroup,reconcileGraphMentions} from '../../shared/canvas-graph-operations';
import {editCanvasMentionText} from '../../shared/canvas-mentions';
import {canvasHistory,type CanvasEdit} from '../../shared/canvas-history';
import './canvas-graph.css';
import './canvas-editor-desktop.css';

type CNode=Node<CanvasNodeData>;
type Canvas={scriptSource?:{sessionId:string;versionId:string};importReview?:CanvasImportReview;revision?:number;id:string;title:string;nodes:CNode[];edges:Edge[];groups?:CanvasGroup[];viewport?:CanvasViewport;createdAt:number;updatedAt:number};
type WorkflowRetryQuote={id:string;workflowId:string;currency:'CNY';payableTotal:number;expiresAt:number;items:{nodeId:string;label:string;kind:'agent'|'image'|'video';model:{id?:string;displayName:string};billingUnit:'per_use'|'output_second';quantity:number;payableTotal:number}[]};
export type CanvasRemix={kind:'image'|'video';sourceId:string;productId:string;requestId:string;isCurrent:()=>boolean};
export type CanvasVideoSettings={modelId:string;audioReferenceIds?:string[];aspectRatio?:string;duration?:number;resolution?:string;generateAudio?:boolean};
type Props={onVideo?:(text:string,ids:string[],settings:CanvasVideoSettings)=>Promise<void>;onRemix:(input:CanvasRemix)=>Promise<void>;onWorkspaceNavigate:(path:string)=>Promise<boolean>;runtime:Runtime;ownerKey:string;detailTemplate:number;replyInputs?:{text:string;assets:{id:string;type:string}[]};panelTitles:string[];onReferenceProject:()=>void;onNotice:(s:string)=>void};
const TextNodeEdit=createContext<{busy:boolean;focus:()=>void;blur:()=>void;write:(id:string,value:string)=>void;pick:(id:string)=>void;branch:(id:string,kind:'image'|'video')=>void;run:(id:string)=>void;locked:boolean;models:StudioDirectory['models']}|null>(null);
function NodeCard({id,data,selected}:NodeProps<CNode>){
 const editor=useContext(TextNodeEdit);
 const outputIds=data.mode==='input'?data.assetIds:data.resultAssetIds,Icon=data.kind==='text'?FileText:data.kind==='image'?ImageIcon:data.kind==='audio'?Music:Video;
 const input=data.mode==='input', empty=input&&(data.kind==='text'?!data.prompt.trim():!outputIds?.length);
 const status=input?(empty?'待补充':'已就绪'):data.status?statuses[data.status]||'待确认':data.kind==='video'&&!data.modelId?'待选模型':'待运行';
 const modelName=editor?.models.find(m=>m.id===data.modelId)?.displayName;
 return <div className={'ca-live-node cc-step '+(selected?'selected':'')} data-kind={data.kind} data-phase={empty?'missing':data.status}>
  {/* Keep an anchor for source links without allowing new wires into an input. */}
  <Handle type="target" position={Position.Left} isConnectable={!input} style={input?{opacity:0,pointerEvents:"none"}:undefined}/>
  <header><Icon size={16}/><strong title={data.label}>{data.label}</strong><small>{status}</small></header>
  {data.kind==='text'&&input&&editor?<textarea aria-label={'文本节点内容 '+data.label} className="nodrag nowheel cc-node-text" value={data.prompt} maxLength={20000} placeholder="请输入您的指令、提示词或脚本等…" disabled={editor.busy} onFocus={editor.focus} onBlur={editor.blur} onChange={e=>editor.write(id,e.target.value)}/>:
   outputIds?.length?<div className="ca-node-result nodrag nowheel" data-gallery={data.kind==='image'&&outputIds.length>1?'true':undefined}>{outputIds.map(assetId=>data.kind==='audio'?<audio key={assetId} controls src={`/api/commerce/assets/${assetId}`}/>:data.kind==='video'?<video key={assetId} controls preload="metadata" src={`/api/commerce/assets/${assetId}`}/>:<img key={assetId} src={`/api/commerce/assets/${assetId}`} alt={data.label}/>)}</div>:
   data.resultText||data.prompt?<p className="cc-step-copy nowheel">{data.resultText||data.prompt}</p>:<div className="cc-media-empty"><Icon size={30}/>{input?'选择本地文件或已有资产':'点击设置模型和创作要求'}</div>}
  {editor&&<NodeFoot data={data} disabled={editor.locked} name={modelName} pick={()=>editor.pick(id)} branch={kind=>editor.branch(id,kind)} run={()=>editor.run(id)}/>}
  <Handle type="source" position={Position.Right}/>
 </div>;
}
function GroupCard({data,selected}:NodeProps<Node<{label:string}>>){return <div className={'ca-graph-group '+(selected?'selected':'')}><strong>{data.label}</strong></div>;}
const nodeTypes={commerce:NodeCard,canvasGroup:GroupCard};
const node=(kind:CanvasNodeData['kind'],index:number):CNode=>({id:crypto.randomUUID(),type:'commerce',position:{x:70+(index%4)*310,y:70+Math.floor(index/4)*240},data:{label:kind==='text'?'文本':kind==='image'?'图片':kind==='audio'?'音频':'视频',kind,prompt:'',mode:kind==='text'||kind==='audio'?'input':'generate',skillId:'default',aspectRatio:kind==='video'?'9:16':'1:1',resolution:kind==='video'?'720p':'2K',duration:5}});
const edgeNames={instruction:'指令',reference:'参考',derived:'派生来源'};
function canvasCardTime(at:number){
 const date=new Date(at);
 if(!Number.isFinite(date.getTime()))return '';
 const two=(v:number)=>String(v).padStart(2,'0');
 return date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())+' '+two(date.getHours())+':'+two(date.getMinutes());
}

export function CommerceCanvas(props:Props){return <ReactFlowProvider><CanvasBody {...props}/></ReactFlowProvider>;}
function CanvasBody({onVideo,onRemix,onWorkspaceNavigate,runtime,ownerKey,detailTemplate,replyInputs,panelTitles,onReferenceProject,onNotice}:Props){
 const {ask:askTransfer,modal:transferDialog}=useVideoPreflight();
 const [remix,setRemix]=useState<{canvas:string;node:string;source:string;kind:'image'|'video'}|null>(null);
 const remixRequest=useRef<{key:string;id:string}|null>(null);
 const [lesson,setLesson]=useState<number|null>(null);
 const [showLessons,setShowLessons]=useState(true);
 const [review,setReview]=useState<CanvasImportReview|null>(null);
 const [shareView,setShareView]=useState<{canvasId:string;revision:number;title:string;ownerKey:string}|null>(null),queryOpened=useRef('');
 const [pickerNode,setPickerNode]=useState(''),[canvasOwner,setCanvasOwner]=useState(''),[savedFrameTaskIds,setSavedFrameTaskIds]=useState<string[]>([]);
 const [canvases,setCanvases]=useState<Canvas[]>([]),[opened,setOpened]=useState(false),[id,setId]=useState(''),[title,setTitle]=useState('未命名画布'),[selected,setSelected]=useState(''),[selectedGroup,setSelectedGroup]=useState(''),[directory,setDirectory]=useState<StudioDirectory>({models:[]}),[assets,setAssets]=useState<UIAsset[]>([]),[workflow,setWorkflow]=useState<Workflow|null>(null),[retryQuote,setRetryQuote]=useState<{value:WorkflowRetryQuote;clientRequestId:string}|null>(null),[busy,setBusy]=useState(false);
 const [nodes,setNodes]=useState<CNode[]>([]),[edges,setEdges]=useState<Edge[]>([]),[groups,setGroups]=useState<CanvasGroup[]>([]),[viewport,setViewport]=useState<CanvasViewport>(defaultCanvasViewport),[,historyTick]=useState(0);
 const localFile=useRef<HTMLInputElement>(null);
 const [projectExpanded,expandProject]=useState(false),[projectExtras,expandExtras]=useState(false);
 const [uploading,setUploading]=useState(false);
 const flow=useReactFlow(),surface=useRef<HTMLDivElement>(null),projectMenu=useRef<HTMLDetailsElement>(null);
 const [pan,setPan]=useState(false),[miniMap,setMiniMap]=useState(false),[dark,setDark]=useState(false),[chat,setChat]=useState(false),[templateTab,setTemplateTab]=useState<'own'|'system'>('own');
 const [quote,setQuote]=useState<CanvasExecutionQuote|null>(null),[inspecting,inspect]=useState(false),[checkError,explain]=useState(''),[pendingIds,setPendingIds]=useState<string[]>(),[loadingDirectory,loadDirectory]=useState(true),[directoryRetry,recheck]=useState(0);
 const [syncIssue,setSyncIssue]=useState(''),[pollVersion,repoll]=useState(0);
 const quoteCash=useCommerceQuoteCash(retryQuote?.value.id,retryQuote?.value.payableTotal);
 const quoteActive=useRef(false);

 useEffect(()=>{setQuote(null);quoteActive.current=false;inspect(false);explain('');setPendingIds(undefined);setSyncIssue('');},[id,opened,ownerKey]);
 useEffect(()=>{try{setDark(localStorage.getItem(ownerKey+':canvas-dark')==='1');}catch{}},[ownerKey]);
 function setTheme(value:boolean){setDark(value);try{localStorage.setItem(ownerKey+':canvas-dark',value?'1':'0');}catch{}}
 function canvasUrl(value:string){if(window.location.pathname!=='/commerce/canvas')return;const u=new URL(window.location.href);if(value)u.searchParams.set('open',value);else u.searchParams.delete('open');window.history.replaceState(window.history.state,'',u.pathname+u.search);}
 function closeMenu(){
  if(projectMenu.current)projectMenu.current.open=false;
  expandProject(false);expandExtras(false);
 }
 useEffect(()=>{if(!opened)return;function dismiss(e:PointerEvent){if(!projectMenu.current?.contains(e.target as Element))closeMenu();}function escape(e:KeyboardEvent){
  if(e.key==='Escape'&&projectMenu.current?.open&&!document.querySelector('dialog[open]')){
    closeMenu();projectMenu.current.querySelector('summary')?.focus();
  }
 }document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);};},[opened]);
 const autosave=useCanvasAutosave({id,title,nodes,edges,groups,viewport},opened&&!review,canvasOwner),importer=useRef<HTMLInputElement>(null),templateSeen=useRef(0),canvasOwnerRef=useRef(''),busyRef=useRef(false),history=useRef(canvasHistory()),gesture=useRef<CanvasEdit|null>(null),textEdit=useRef<CanvasEdit|null>(null),copyPending=useRef<{fingerprint:string;operationId:string}|null>(null),executionPending=useRef<{canvasId:string;quoteId:string;graphFingerprint:string;clientRequestId:string}|null>(null);
 const ownerScope=useRef(ownerKey),ownerEpoch=useRef(0);if(ownerScope.current!==ownerKey){ownerScope.current=ownerKey;ownerEpoch.current++;executionPending.current=null;}
 const current=useRef({id,title,nodes,edges,groups,viewport});current.current={id,title,nodes,edges,groups,viewport};busyRef.current=busy;
 const edit=():CanvasEdit=>({title:current.current.title,nodes:current.current.nodes,edges:current.current.edges as CanvasGraph['edges'],groups:current.current.groups,viewport:current.current.viewport});
 function setGraph(value:CanvasEdit,record=false){value={...value,...reconcileGraphMentions(value)};value=dropObsoleteResults(value,edit());if(record)history.current.record(edit(),value);current.current={...current.current,...value,nodes:value.nodes as CNode[],edges:value.edges};setTitle(value.title);setNodes(value.nodes as CNode[]);setEdges(value.edges);setGroups(value.groups);setViewport(value.viewport);historyTick(t=>t+1);}
 function resetHistory(){history.current.reset();gesture.current=null;textEdit.current=null;historyTick(t=>t+1);}
 function finishText(){if(textEdit.current){history.current.record(textEdit.current,edit());textEdit.current=null;historyTick(t=>t+1);}}
 function patch(data:Partial<CanvasNodeData>){setGraph({...edit(),nodes:current.current.nodes.map(n=>n.id===selected?{...n,data:{...n.data,...data,...(data.prompt!==undefined&&!data.mention_document&&n.data.mention_document?{mention_document:editCanvasMentionText(n.data.mention_document,data.prompt)}:{})}}:n)});}
 function perform(next:CanvasEdit){finishText();setGraph(next,true);}
 function historyAction(direction:'undo'|'redo'){
  if(busyRef.current||autosave.conflict)return;finishText();const value=history.current[direction](edit());if(!value)return;
  // Editing history never rolls provider outputs or confirmed extraction records back.
  value.nodes=value.nodes.map(n=>{const existing=current.current.nodes.find(x=>x.id===n.id);if(!existing||existing.data.kind!==n.data.kind||existing.data.mode!==n.data.mode||JSON.stringify(existing.data.assetIds||[])!==JSON.stringify(n.data.assetIds||[]))return n;const {status,resultAssetIds,resultText,resultJobId,frameExtractions}=existing.data;return {...n,data:{...n.data,status,resultAssetIds,resultText,resultJobId,frameExtractions}};});
  setGraph(value);
  if(!value.nodes.some(n=>n.id===selected))setSelected('');
  if(!value.groups.some(group=>group.id===selectedGroup))setSelectedGroup('');
 }
 async function applyExtractedFrames(frames:CanvasExtractedFrame[],taskId:string,sourceNodeId:string,sourceAssetId:string){
  const value=current.current;if(value.id!==id)throw Error('当前画布已切换，提帧结果保留在原任务中');const source=value.nodes.find(n=>n.id===sourceNodeId);
  if(!source||(source.data.mode==='input'?source.data.assetIds?.[0]:source.data.resultAssetIds?.[0])!==sourceAssetId)throw Error('原视频节点已更改，请从原视频的提帧记录继续');
  if(source.data.frameExtractions?.includes(taskId)){await autosave.save(value);setSavedFrameTaskIds(ids=>[...new Set([...ids,taskId])]);return;}
  const nextNodes=planFrameInsertion(value.nodes,frames,taskId,(frame,index,frameId)=>{const n=node('image',value.nodes.length+index);n.id=frameId;n.data.label=`分镜 ${frame.index} · ${Number(frame.time.toFixed(3))}s`;n.data.mode='input';n.data.assetIds=[frame.assetId];n.position={x:source.position.x+340+(index%3)*300,y:source.position.y+Math.floor(index/3)*240};return n;}).map(n=>n.id===sourceNodeId?{...n,data:{...n.data,frameExtractions:[...(n.data.frameExtractions||[]),taskId]}}:n);
  const draft={...value,nodes:nextNodes};resetHistory();setGraph({...edit(),nodes:nextNodes});await autosave.save(draft);setSavedFrameTaskIds(ids=>[...new Set([...ids,taskId])]);void refresh();
 }
 const refresh=useCallback(async()=>{
  const epoch=ownerEpoch.current,c=await api<{ownerId:string;canvases:Canvas[]}>('/api/commerce/canvases');if(epoch!==ownerEpoch.current)return;
  if(canvasOwnerRef.current&&canvasOwnerRef.current!==c.ownerId){setReview(null);setOpened(false);setId('');setNodes([]);setEdges([]);setGroups([]);setSelected('');setSelectedGroup('');setWorkflow(null);setSavedFrameTaskIds([]);resetHistory();onNotice('账号已变化，已退出原账号画布；未同步内容保留在原账号本地草稿中。');}
  canvasOwnerRef.current=c.ownerId;setCanvasOwner(c.ownerId);const local:Canvas[]=[];
  for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(c.ownerId&&key?.startsWith(canvasDraftKey(c.ownerId,'')))try{const cached=JSON.parse(localStorage.getItem(key)||'null');if(cached?.ownerId===c.ownerId&&cached?.value?.id&&!c.canvases.some(v=>v.id===cached.value.id)){const value={...cached.value,createdAt:cached.at,updatedAt:0,revision:cached.baseRevision||0},found=local.findIndex(item=>item.id===value.id);if(found<0)local.push(value);else if(local[found].createdAt<value.createdAt)local[found]=value;}}catch{}}
  setCanvases([...c.canvases,...local]);const a=await api<{assets:UIAsset[]}>('/api/commerce/assets');if(epoch===ownerEpoch.current)setAssets(a.assets);
 },[onNotice]);
 useEffect(()=>{api('/api/commerce/session').then(()=>refresh()).catch(e=>onNotice(e.message));},[refresh,onNotice,ownerKey]);
 useEffect(()=>{
  let alive=true;loadDirectory(true);
  api<StudioDirectory>('/api/commerce/models?kind=video&operationId=video.generate&surface=canvas')
   .then(value=>{if(alive)setDirectory({...value,models:value.models.filter(m=>m.memberBilling?.unit==='output_second')});}).catch(()=>{if(alive)setDirectory({models:[]});}).finally(()=>{if(alive)loadDirectory(false);});
  return ()=>{alive=false;};
 },[ownerKey,directoryRetry]);
 useEffect(()=>{
  if(!opened||review||!id)return;
  let stopped=false,timer:number|undefined,attempt=0,waiting=false;
  const epoch=ownerEpoch.current;
  const stale=()=>stopped||epoch!==ownerEpoch.current||current.current.id!==id;
  const schedule=(ms:number)=>{if(!stale()){window.clearTimeout(timer);timer=window.setTimeout(poll,ms);}};
  async function poll(){
   if(stale()||waiting)return;
   if(busyRef.current||quoteActive.current||document.hidden){schedule(4000);return;}
   waiting=true;
   try{
    const data=await api<{workflows:Workflow[]}>('/api/commerce/workflows?canvasId='+encodeURIComponent(id));
    if(stale())return;
    if(busyRef.current||quoteActive.current){schedule(4000);return;}
    const latest=data.workflows.filter(w=>w.canvasId===id).sort((a,b)=>b.createdAt-a.createdAt)[0];
    if(!latest){setSyncIssue('');return;}
    const source=edit();
    const fingerprints=await browserNodeFingerprints(source.nodes,source.edges);
    if(stale())return;
    if(busyRef.current||quoteActive.current){schedule(4000);return;}
    const diff=changedNodes(edit(),source);
    const unchanged=(nodeId:string)=>!diff.has(nodeId)&&!!latest.steps[nodeId]?.fingerprint&&latest.steps[nodeId].fingerprint===fingerprints.get(nodeId);
    const outOfDate=latest.nodes.some(n=>!unchanged(n.id));
    const live=['running','waiting','paused'].includes(latest.status);
    const unsettled=latest.status==='blocked'&&Object.values(latest.steps).some(step=>step.status==='save_failed'||step.status==='unknown');
    setWorkflow(outOfDate&&!live&&!unsettled?null:latest);
    const previous=current.current.nodes;
    const applied=previous.map(n=>{
     const step=latest.steps[n.id];
     if(!step||!unchanged(n.id)||n.data.mode==='input')return n;
     const resultAssetIds=step.output?.assets?.map(a=>a.id)||[];
     if(n.data.status===step.status&&n.data.resultText===step.output?.text&&n.data.resultJobId===step.jobId&&JSON.stringify(n.data.resultAssetIds||[])===JSON.stringify(resultAssetIds))return n;
     return {...n,data:{...n.data,status:step.status,resultText:step.output?.text,resultJobId:step.jobId,resultAssetIds}};
    });
    if(applied.some((n,i)=>n!==previous[i])){current.current.nodes=applied;setNodes(applied);}
    attempt=0;setSyncIssue(outOfDate&&unsettled?'画布已修改。恢复时沿用原任务的内容，保留当前编辑。':outOfDate&&live?'原任务仍在处理，修改过的节点会保留本次编辑。':'');
    if(latest.status==='running'||latest.status==='waiting')schedule(4000);
   }catch{
    if(stale())return;
    if(++attempt<4)schedule(4000*attempt);
    else setSyncIssue('进度读取中断，已暂停自动查询。');
   }finally{waiting=false;}
  }
  const wake=()=>{if(!document.hidden&&!waiting)void poll();};
  document.addEventListener('visibilitychange',wake);void poll();
  return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',wake);};
 },[id,opened,review,ownerKey,pollVersion,workflow?.id,workflow?.status]);
 useEffect(()=>{if(workflow?.status!=='blocked')setRetryQuote(null);},[workflow?.id,workflow?.status]);
 function practiceLesson(index:number){
  // 参考视频拆解有自己的登录与素材校验。只有在本页新建练习才需要等待画布归属。
  if(index===1){setLesson(null);onReferenceProject();return;}
  if(!canvasOwner){onNotice('打开练习前，请先登录并等候画布载入。');return;}
  setLesson(null);
  const name=canvasLessons[index].name,brief=node('text',0),reference=node('image',1);
  brief.position={x:30,y:50};brief.data.label='创作指令';brief.data.prompt=index===3?'让商品从画面右侧进入，停在中央，最后定格细节。':'保留参考商品的外形与配色，做一张能看清细节的商品图。';
  reference.position={x:30,y:275};reference.data.label='商品参考图';reference.data.mode='input';
  const outputs=(index===0?['商品全景','商品细节']:[index===2?'生成商品图':'生成商品视频']).map((label,i)=>{
    const output=node(index===3?'video':'image',i+2);output.position={x:410,y:50+230*i};output.data.label=label;output.data.prompt=index===0?(i?'把镜头移近商品细节。':'主体完整入画。'):'';return output;
  });
  const edges=outputs.flatMap(output=>[{id:crypto.randomUUID(),source:brief.id,target:output.id,label:'创作要求',data:{edgeType:'instruction'}},{id:crypto.randomUUID(),source:reference.id,target:output.id,label:'商品参考',data:{role:'reference',edgeType:'reference'}}]);
  const lessonNodes=[brief,reference,...outputs];
  for(const output of outputs)if(output.data.kind==='video')Object.assign(output.data,newCanvasVideoSettings({nodes:lessonNodes,edges},output.id,directory));
  openCanvas({id:crypto.randomUUID(),title:name+'练习',nodes:lessonNodes,edges,groups:[],viewport:{x:30,y:20,zoom:.82},createdAt:Date.now(),updatedAt:0},false);
  setSelected(reference.id);
 }
 function newCanvas(){closeMenu();setChat(false);setReview(null);resetHistory();setSavedFrameTaskIds([]);const nextId=crypto.randomUUID();setId(nextId);canvasUrl(nextId);current.current.id=nextId;setGraph({title:'未命名画布',nodes:[],edges:[],groups:[],viewport:defaultCanvasViewport()});setSelected('');setSelectedGroup('');setWorkflow(null);setRetryQuote(null);setOpened(true);}
 function openCanvas(input:Canvas,persisted=true){
  closeMenu();setChat(false);canvasUrl(input.id);setReview(persisted?input.importReview||null:null);
  resetHistory();setSavedFrameTaskIds(persisted&&input.updatedAt?input.nodes.flatMap(n=>n.data.frameExtractions||[]):[]);const restored=persisted&&!input.importReview?autosave.restore(input) as Canvas:input;
  const graph=normalizeCanvasGraph(restored);setId(restored.id);current.current.id=restored.id;setGraph({title:restored.title,...graph});setSelected('');setSelectedGroup('');setWorkflow(null);setRetryQuote(null);setOpened(true);
 }
 useEffect(()=>{
  const requested=new URLSearchParams(window.location.search).get('open');
  if(opened||!requested||!canvasOwner||canvasOwnerRef.current!==canvasOwner)return;
  const key=ownerKey+':'+requested;
  if(queryOpened.current===key)return;
  const own=canvases.find(c=>c.id===requested);
  if(own){queryOpened.current=key;try{openCanvas(own);}catch(e){onNotice((e as Error).message);}return;}
  // The gallery is capped. Resolve an older link by its own ID before
  // treating it as missing. A late response must never hijack another tab.
  let ignore=false;
  const stale=()=>ignore||canvasOwnerRef.current!==canvasOwner||new URLSearchParams(window.location.search).get('open')!==requested;
  void api<{ownerId:string;canvas:Canvas|null}>('/api/commerce/canvases?id='+encodeURIComponent(requested)).then(data=>{
   if(stale()||data.ownerId!==canvasOwner)return;
   queryOpened.current=key;
   if(data.canvas){openCanvas(data.canvas);return;}
   canvasUrl('');onNotice('该画布已移除或当前账号无法访问，已返回我的创作。');
  }).catch(()=>{if(!stale())onNotice('画布链接暂时无法读取，请刷新重试。');});
  return()=>{ignore=true;};
 },[canvases,canvasOwner,ownerKey,opened]);
 async function openShare(){if(busyRef.current)return;const epoch=ownerEpoch.current,scope=current.current.id;busyRef.current=true;setBusy(true);try{const saved=await save();if(epoch!==ownerEpoch.current||current.current.id!==scope)return;setShareView({canvasId:saved.id,revision:saved.revision||0,title:saved.title,ownerKey});}catch(e){onNotice((e as Error).message);}finally{busyRef.current=false;setBusy(false);}}
 function detail(){const source=node('text',0);source.data.label='商品资料';source.data.prompt=workspaceInputs.get(ownerKey+':canvas-brief')||'填写商品名称、已确认的卖点、规格和目标受众。';source.position={x:30,y:260};const product=node('image',1);product.data.label='商品参考';product.data.mode='input';product.position={x:30,y:50};const screens=(panelTitles.length?panelTitles:DETAIL_PANELS).map((name,index)=>{const n=node('image',index+2);n.data.label=name;n.data.prompt=`制作商品详情图的「${name}」部分，保留商品外观和文字，统一构图和背景。`;n.position={x:410+(index%2)*340,y:30+Math.floor(index/2)*260};return n;});openCanvas({id:crypto.randomUUID(),title:'商详套图',nodes:[source,product,...screens],edges:screens.flatMap(n=>[{id:crypto.randomUUID(),source:source.id,target:n.id,label:'商品信息',data:{edgeType:'instruction'}},{id:crypto.randomUUID(),source:product.id,target:n.id,label:'商品参考',data:{role:'reference',edgeType:'reference'}}]),groups:[],viewport:defaultCanvasViewport(),createdAt:Date.now(),updatedAt:0},false);setSelected(product.id);}
 function openReplyDraft(reply:NonNullable<Props['replyInputs']>){
  const brief=node('text',0);brief.data.label='对话指令';brief.data.prompt=reply.text;brief.position={x:30,y:30};
  const inputs:CNode[]=[];
  for(const kind of ['image','video','audio'] as const){
   const ids=reply.assets.filter(a=>a.type.startsWith(kind+'/')).map(a=>a.id);
   if(!ids.length)continue;
   const n=node(kind,inputs.length+1);
   n.data.mode='input';n.data.assetIds=ids;n.data.label={image:'商品参考',video:'参考视频',audio:'参考音频'}[kind];
   n.position={x:30,y:260+inputs.length*240};inputs.push(n);
  }
  const video=inputs.some(n=>n.data.kind!=='image');
  const output=node(video?'video':'image',inputs.length+1);
  output.data.label=video?'生成视频':'生成图片';output.position={x:440,y:140};
  const edges:Edge[]=[brief,...inputs].map(n=>({id:crypto.randomUUID(),source:n.id,target:output.id,label:n.data.label,
   data:n===brief?{edgeType:'instruction'}:{edgeType:'reference',role:n.data.kind==='audio'?'sound':'reference'}}));
  const draftNodes=[brief,...inputs,output];
  if(video)Object.assign(output.data,newCanvasVideoSettings({nodes:draftNodes,edges},output.id,directory));
  openCanvas({id:crypto.randomUUID(),title:'对话创作',nodes:draftNodes,edges,groups:[],viewport:defaultCanvasViewport(),createdAt:Date.now(),updatedAt:0},false);
  setSelected(output.id);
 }
 useEffect(()=>{
  if(!detailTemplate||templateSeen.current===detailTemplate||!canvasOwner)return;
  templateSeen.current=detailTemplate;
  if(replyInputs)openReplyDraft(replyInputs);else detail();
 },[detailTemplate,canvasOwner,replyInputs]);
 const needsSave=workflow?.status==='blocked'&&Object.values(workflow.steps).some(step=>step.status==='save_failed');
 const workflowBusy=!!workflow&&['running','waiting','paused'].includes(workflow.status),active=nodes.find(n=>n.id===selected),activeGroup=groups.find(g=>g.id===selectedGroup),selectedIds=nodes.filter(n=>n.selected).map(n=>n.id);
 const [outfitPicker,pickOutfit]=useState<{canvas:string;node:string;kind:'start'|'clothes'|'portrait'}>();
 const outfitFlows=outfitLinks({nodes,edges:edges as CanvasGraph['edges']});
 const garmentFlow=outfitFlows.find(row=>row.dress.id===selected);
 const portraitFlow=outfitFlows.find(row=>row.portrait?.id===selected);
 const currentOutfit=outfitFlows.find(row=>[row.grid,row.dress,row.shots,row.script,row.film,row.portrait].some(n=>n?.id===selected));
 const hasSourceLinks=(nodeId:string)=>edges.some(e=>e.source===nodeId&&edgeType(e)==='derived');
 const original=active?.data.kind==='video'&&active.data.mode==='input'&&hasSourceLinks(active.id);
 const uid=()=>crypto.randomUUID();
 const defaultsApplied=useRef('');
 const applyOutfitDefaults=useEffectEvent((graph:CanvasEdit)=>setGraph(graph));
 useEffect(()=>{
  if(!opened||!id||review||loadingDirectory||!directory.models.length||busy||workflowBusy||quote||defaultsApplied.current===id)return;
  const graph=edit(),inputs=outfitLinks(graph);
  if(!inputs.length)return;
  defaultsApplied.current=id;
  let changed=false;
  for(const {film} of inputs){
   if(film.data.modelId||film.data.status)continue;
   const patch=outfitVideoDefaults(graph,film,directory);
   if(!patch.modelId)continue;
   graph.nodes=graph.nodes.map(n=>n.id===film.id?{...n,data:{...n.data,...patch}}:n);
   changed=true;
  }
  if(changed)applyOutfitDefaults(graph);
 },[id,opened,review,loadingDirectory,directory,busy,workflowBusy,quote]);
 const outfitChoice=(node:string,kind:'start'|'clothes'|'portrait')=>pickOutfit({node,kind,canvas:id});
 function pickMaterial(nodeId:string){
  const clothes=outfitFlows.find(row=>row.dress.id===nodeId);
  const face=outfitFlows.find(row=>row.portrait?.id===nodeId);
  if(nodes.some(n=>n.id===nodeId&&n.data.kind==='video'&&n.data.mode==='input')&&hasSourceLinks(nodeId)){
   setPickerNode('outfit-source');return;
  }
  if(clothes||face)outfitChoice((clothes||face)!.dress.id,face?'portrait':'clothes');
  else setPickerNode(nodeId);
 }
 function installOutfit(picked:UIAsset[]){
  if(!outfitPicker||!picked.length)return;
  const {canvas,node:nodeId,kind}=outfitPicker;
  try{
   if(canvas!==current.current.id||busyRef.current||workflowBusy||quoteActive.current||autosave.conflict||ownerScope.current!==ownerKey)
    throw Error('画布已变化，请重新选择素材。');
   const graph=edit(),target=graph.nodes.find(n=>n.id===nodeId);
   if(!target||target.data.kind!=='image')throw Error('请重新选择图片节点。');
   const ids=picked.map(a=>a.id);
   const flowLinks=outfitLinks(graph).find(v=>v.dress.id===target.id);
   let focus=nodeId;
   if(kind==='start'){
    if(target.data.assetIds?.length!==1||target.data.mode!=='input')throw Error('请选择一张分镜宫格图。');
    if(ids.includes(target.data.assetIds[0]))throw Error('请另选服装图，不能用分镜图替代衣服。');
    const parent=graph.edges.find(e=>e.target===nodeId&&edgeType(e)==='derived')?.source;
    const sourceText=parent?graph.nodes.find(n=>n.data.kind==='text'&&n.data.mode==='generate'&&graph.edges.some(e=>e.source===parent&&e.target===n.id&&edgeType(e)==='reference')):undefined;
    const origin={x:target.position.x,y:target.position.y};
    while(graph.nodes.some(n=>n.id!==nodeId&&n.position.x>origin.x-350&&n.position.x<origin.x+1220&&n.position.y>origin.y-280&&n.position.y<origin.y+680))origin.y+=345;
    const branch=outfitBranch({grid:target,script:sourceText,clothes:ids,origin,makeId:uid});
    graph.nodes=[...graph.nodes,...branch.nodes];graph.edges=[...graph.edges,...branch.edges];
    Object.assign(branch.film.data,outfitVideoDefaults(graph,branch.film,directory));
    focus=branch.dress.id;
   }else if(!flowLinks)throw Error('请检查服装图到脚本及分镜的连线。');
   else if(kind==='portrait'){
    Object.assign(graph,addPortrait(graph,nodeId,ids[0],uid));
   }else{
    if(ids.some(assetId=>flowLinks.grid.data.assetIds?.includes(assetId)||flowLinks.portrait?.data.assetIds?.includes(assetId)))throw Error('请分别选择服装、人物和分镜图。');
    graph.nodes=graph.nodes.map(n=>n.id===nodeId?{...n,data:{...n.data,assetIds:ids}}:n);
   }
   normalizeCanvasGraph(graph);perform(graph);
   setAssets(rows=>[...picked,...rows.filter(a=>!ids.includes(a.id))]);pointTo(focus);
   onNotice(kind==='portrait'?'人物图已连接到换装分镜和成片。':'服装图已连接到脚本、分镜和成片。运行前请核对报价。');
  }catch(e){onNotice((e as Error).message);}
  finally{pickOutfit(undefined);}
 }
 function startFromVideo(items:UIAsset[]){
  setPickerNode('');
  const asset=items[0];
  if(!asset?.type.startsWith('video/')||workflowBusy||busyRef.current||quoteActive.current||autosave.conflict)return;
  void leaveCanvas(()=>{
   if(current.current.id!==id||ownerScope.current!==ownerKey||busyRef.current||quoteActive.current)return;
   const source=node('video',0);
   source.data={label:'参考原片',kind:'video',mode:'input',assetIds:[asset.id],prompt:''};
   const next={id:uid(),title:'分镜复刻 · '+asset.name.slice(0,42),nodes:[source],edges:[],createdAt:Date.now(),updatedAt:0};
   openCanvas(next,false);
   setAssets(rows=>[asset,...rows.filter(a=>a.id!==asset.id)]);
   pointTo(source.id);
   onNotice('已另建画布。可先拆解脚本，再提取分镜图并选择服装。');
  });
 }
 function analyzeSource(sourceId:string){
  try{
   const graph=edit(),source=graph.nodes.find(n=>n.id===sourceId);
   if(!source||source.data.kind!=='video'||busyRef.current)return;
   const result=analyzeVideoBranch(graph,source,uid);
   perform({...result.graph,title:graph.title});pointTo(result.id);
   onNotice('已接入原片。查看报价并确认后，编导会根据画面拆解脚本。');
  }catch(e){onNotice((e as Error).message);}
 }
 async function applyGrid(asset:UIAsset,taskId:string,count:number,sourceNodeId:string,sourceAssetId:string){
  const graph=edit(),source=graph.nodes.find(n=>n.id===sourceNodeId);
  if(current.current.id!==id||ownerScope.current!==ownerKey||busyRef.current||quoteActive.current||autosave.conflict||
   !source||(source.data.mode==='input'?source.data.assetIds?.[0]:source.data.resultAssetIds?.[0])!==sourceAssetId)throw Error('画布或原片已变化，请在原任务中重新核对。');
  const key='grid:'+taskId;
  if(!graph.nodes.some(n=>n.id===key)){
   const grid=node('image',graph.nodes.length);grid.id=key;
   grid.data={kind:'image',mode:'input',label:'分镜图 · '+count+' 格',assetIds:[asset.id],prompt:''};
   grid.position=vacant(graph,source.position.x+416,source.position.y);
   graph.nodes=[...graph.nodes,grid];
   graph.edges=[...graph.edges,{id:uid(),source:source.id,target:key,label:'派生来源',data:{edgeType:'derived'}}];
   normalizeCanvasGraph(graph);perform(graph);setAssets(rows=>[asset,...rows.filter(v=>v.id!==asset.id)]);
  }
  await autosave.save(current.current);
  if(current.current.id===id)pointTo(key);
 }
 const directVideo=active?.data.kind==='video'&&canTransferCanvasVideo(directory,active.data.modelId);
 const chosen=activeGroup?activeGroup.nodeIds:selectedIds.length?selectedIds:selected?[selected]:[];
 const remixSources=active&&(active.data.kind==='image'||active.data.kind==='video')
   ? (active.data.mode==='input'?active.data.assetIds:active.data.resultAssetIds)||[] : [];
 const remixScope=useRef('');remixScope.current=JSON.stringify([ownerKey,id,selected,remixSources,opened]);
 async function openStandaloneVideo(nodeId:string){
  if(!onVideo||busyRef.current||workflowBusy||review||autosave.conflict)return;
  const epoch=ownerEpoch.current;
  const sameCanvas=()=>epoch===ownerEpoch.current&&current.current.id===id;
  busyRef.current=true;setBusy(true);
  try{
   const transfer=canvasVideoTransfer(edit(),nodeId,directory);
   if(!await approveCanvasAudioTransfer(transfer.settings.audioReferenceIds,askTransfer))return;
   if(!sameCanvas())return;
   await save();
   if(!sameCanvas())return;
   if(JSON.stringify(transfer)!==JSON.stringify(canvasVideoTransfer(edit(),nodeId,directory)))
    throw Error('视频节点或上游素材已变化，请重新检查后再转到视频制作。');
   await onVideo(transfer.text,transfer.ids,transfer.settings);
  }catch(e){if(sameCanvas())onNotice((e as Error).message);}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function prepareRemix(product:UIAsset){
  if(!remix||busyRef.current||!active||id!==remix.canvas||active.id!==remix.node||!remixSources.includes(remix.source))return;
  if(product.id===remix.source){onNotice('请选择与参考画面不同的商品图。');return;}
  const scope=remixScope.current,key=JSON.stringify([scope,remix.source,product.id]),isCurrent=()=>scope===remixScope.current;
  if(remixRequest.current?.key!==key)remixRequest.current={key,id:crypto.randomUUID()};
  const requestId=remixRequest.current.id;
  busyRef.current=true;setBusy(true);setRemix(null);
  try{
   await save();
   if(isCurrent())await onRemix({sourceId:remix.source,productId:product.id,kind:remix.kind,requestId,isCurrent});
  }catch(error){if(isCurrent())onNotice((error as Error).message);}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function save(){if(review){const own=canvases.find(c=>c.id===id);if(!own)throw Error('请重新打开这份画布');return own;}finishText();const canvas=await autosave.save(current.current);setId(canvas.id);await refresh();return canvas as Canvas;}
 async function saveSeparateCopy(){
  if(busyRef.current||!canvasOwner||!autosave.conflict)return;
  const epoch=ownerEpoch.current,source=current.current;
  busyRef.current=true;setBusy(true);
  try{
   const graph=normalizeCanvasGraph(source);
   const nodes=graph.nodes.map(n=>{
    const data={...n.data};
    delete data.resultJobId;delete data.resultAssetIds;delete data.resultText;delete data.status;delete data.frameExtractions;delete data.thumbnailAssetId;
    return {...n,data};
   });
   const result=await api<{canvas:Canvas}>('/api/commerce/canvases',{...graph,nodes,id:crypto.randomUUID(),ownerId:canvasOwner,expectedRevision:0,title:(source.title.slice(0,94)+' 副本')});
   if(epoch!==ownerEpoch.current||current.current.id!==source.id)return;
   autosave.acknowledgeCopy(source);
   openCanvas(result.canvas);onNotice('已另存到我的创作，原记录未改动。');await refresh();
  }catch(e){onNotice((e as Error).message||'未能另存，请导出保留当前内容');}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function adoptServerCanvas(){try{const data=await api<{ownerId:string;canvas:Canvas|null}>('/api/commerce/canvases?id='+encodeURIComponent(id));if(data.ownerId!==canvasOwner)throw Error('画布账号已变化，请刷新页面');const server=data.canvas;if(!server)throw Error('服务器中已没有这份画布，请先导出当前内容');autosave.discard(server);resetHistory();setSavedFrameTaskIds(server.nodes.flatMap(n=>n.data.frameExtractions||[]));setGraph({title:server.title,...normalizeCanvasGraph(server)});onNotice('已采用服务器版本，本机冲突已清除');}catch(error){onNotice((error as Error).message);}}
 async function control(action:'pause'|'resume'|'retry-save'){
  if(!workflow||busyRef.current)return;
  const epoch=ownerEpoch.current;
  const stillHere=()=>epoch===ownerEpoch.current&&current.current.id===id;
  busyRef.current=true;setBusy(true);
  try{
   const result=await api<{workflow:Workflow}>('/api/commerce/workflows',{action,id:workflow.id});
   if(!stillHere())return;
   setWorkflow(result.workflow);
   onNotice(result.workflow.status==='blocked'?result.workflow.error||'请核对原任务。':
    action==='pause'?'已暂停后续步骤，已提交的任务仍会完成。':'继续处理原执行记录。');
  }catch(e){if(stillHere())onNotice((e as Error).message);}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function quoteFailedSteps(){if(!workflow||busyRef.current)return;busyRef.current=true;setBusy(true);try{const result=await api<{quote:WorkflowRetryQuote}>('/api/commerce/workflows',{action:'quote-retry',id:workflow.id});setRetryQuote({value:result.quote,clientRequestId:crypto.randomUUID()});onNotice(`失败节点正式报价已生成，应付 ¥${result.quote.payableTotal.toFixed(2)}。`);}catch(e){setRetryQuote(null);onNotice((e as Error).message);}finally{busyRef.current=false;setBusy(false);}}
 async function confirmFailedSteps(){if(!workflow||!retryQuote||busyRef.current)return;busyRef.current=true;setBusy(true);try{const result=await api<{workflow:Workflow}>('/api/commerce/workflows',{action:'confirm-retry',id:workflow.id,quoteId:retryQuote.value.id,clientRequestId:retryQuote.clientRequestId});setRetryQuote(null);setWorkflow(result.workflow);onNotice('失败节点的新报价已确认；成功节点与尚未执行节点继续复用原任务。');}catch(e){const message=(e as Error).message;if(/重新报价|报价已过期|报价不存在/.test(message))setRetryQuote(null);onNotice(message);}finally{busyRef.current=false;setBusy(false);}}
 const check=checkStudio(edit(),pendingIds,directory);
 // Keep the rendered and saved viewport in sync. Imperative animation on
 // a controlled flow can be interrupted by its first onViewportChange.
 function moveView(view:CanvasViewport){
  current.current.viewport=view;setViewport(view);
 }
 function fitStudio(){
  const frame=surface.current?.getBoundingClientRect(),items=flow.getNodes();
  if(!frame||!items.length)return;
  const view=studioViewport(flow.getNodesBounds(items),frame,!!active||!!activeGroup||inspecting||chat);
  moveView(view);
 }
 function keepInSight(nodeId:string){
  const frame=surface.current?.getBoundingClientRect(),node=flow.getNode(nodeId);
  if(!frame||!node)return;
  const prev=flow.getViewport(),next=studioViewport(flow.getNodesBounds([node]),frame,true,prev);
  if(Math.abs(prev.x-next.x)>.5||Math.abs(prev.y-next.y)>.5||prev.zoom!==next.zoom)moveView(next);
 }
 function pointTo(nodeId:string){
  const n=current.current.nodes.find(q=>q.id===nodeId);if(!n)return;
  setChat(false);inspect(false);setSelectedGroup('');setSelected(nodeId);
  const next=current.current.nodes.map(q=>({...q,selected:q.id===nodeId}));current.current.nodes=next;setNodes(next);
  // A new node may not be measured yet. Update the controlled view with the selection.
  const frame=surface.current?.getBoundingClientRect();
  if(frame){
   const view=studioViewport({...n.position,width:n.measured?.width||320,height:n.measured?.height||232},frame,true);
   moveView(view);
  }
 }
 function showCheck(scope?:string[],message=''){
  setPendingIds(scope);explain(message);setChat(false);inspect(true);
 }
 async function run(onlySelected=false,scope?:string[],approved?:CanvasExecutionQuote){
  if(busyRef.current||workflowBusy||autosave.conflict)return;
  const selectedScope=scope||(onlySelected?chosen:undefined);
  let pending=executionPending.current;
  if(pending?.canvasId!==id)pending=null;
  if(!pending&&!approved){
   const checks=checkStudio(edit(),selectedScope,directory);
   if(checks.issues.length){showCheck(selectedScope);return;}
  }
  const epoch=ownerEpoch.current;
  const stillCurrent=()=>epoch===ownerEpoch.current&&current.current.id===id;
  inspect(false);busyRef.current=true;setBusy(true);
  try{
   if(!pending&&!approved){
    const canvas=await save();
    if(!stillCurrent())return;
    const result=await api<{quote:CanvasExecutionQuote}>('/api/commerce/workflows',{action:'quote',canvasId:canvas.id,...(selectedScope?{selected:selectedScope}:{})});
    if(!stillCurrent())return;
    setPendingIds(selectedScope);quoteActive.current=true;setQuote(result.quote);return;
   }
   if(approved){
    quoteActive.current=false;setQuote(null);
    if(approved.canvasId!==id||approved.expiresAt<=Date.now())throw Error('报价已过期，请重新运行');
    pending={canvasId:id,quoteId:approved.id,graphFingerprint:approved.graphFingerprint,clientRequestId:crypto.randomUUID()};
    executionPending.current=pending;
   }
   if(!pending)return;
   const result=await api<{workflow:Workflow}>('/api/commerce/workflows',{action:'confirm',quoteId:pending.quoteId,graphFingerprint:pending.graphFingerprint,clientRequestId:pending.clientRequestId});
   if(!stillCurrent())return;
   executionPending.current=null;setWorkflow(result.workflow);repoll(t=>t+1);onNotice(result.workflow.nodes.every(n=>n.data.mode==='input')?'已恢复已有素材，本次免费。':'画布已开始运行，可在这里查看进度。');
  }catch(e){
   if(!stillCurrent())return;
   const message=(e as Error).message.replace(/尚未完成当前配置哈希的带货真实 canary/gi,'尚未通过当前版本的运行验证。请更换可用模型，或联系管理员完成验证。');
   const invalidQuote=/重新报价|报价已过期|报价不存在|报价指纹不一致|执行节点与报价不一致|认证已经变化|已由另一客户端请求确认/.test(message);
   if(invalidQuote)executionPending.current=null;
   showCheck(selectedScope,executionPending.current?.canvasId===id
    ?message+'。若确认响应中断，再次点击运行只会查询同一报价，不会重复扣费。'
    :invalidQuote?message+'。请重新运行并获取新报价。':message);
  }finally{busyRef.current=false;setBusy(false);}
 }
 async function duplicate(selection=false){
  if(busyRef.current)return;busyRef.current=true;setBusy(true);const scope=id,epoch=ownerEpoch.current,before=edit();
  try{const saved=await save(),payload={action:selection?'duplicate-selection':'duplicate',canvasId:saved.id,expectedRevision:saved.revision,...(selection?{selected:chosen}:{title:saved.title+' 副本'})},fingerprint=JSON.stringify(payload);let operation=copyPending.current;if(!operation||operation.fingerprint!==fingerprint)operation={fingerprint,operationId:crypto.randomUUID()};copyPending.current=operation;
   const result=await api<{canvas:Canvas;copiedNodeIds:string[]}>('/api/commerce/canvas-operations',{...payload,operationId:operation.operationId});if(epoch!==ownerEpoch.current||current.current.id!==scope)return;copyPending.current=null;autosave.accept(result.canvas);
   if(selection){const value={title:result.canvas.title,...normalizeCanvasGraph(result.canvas)};history.current.record(before,value);setGraph({...value,nodes:value.nodes.map(n=>({...n,selected:result.copiedNodeIds.includes(n.id)}))});setSelected(result.copiedNodeIds[0]||'');setSelectedGroup('');}else openCanvas(result.canvas);
   await refresh();onNotice(selection?'已复制所选节点及内部连线，旧任务来源已清除。':'已创建本账号画布副本，素材可继续读取。');
  }catch(error){onNotice((error as Error).message);}finally{busyRef.current=false;setBusy(false);}
 }
 async function leaveCanvas(action:()=>void|Promise<void>){if(busyRef.current)return;try{await save();closeMenu();await action();}catch(e){onNotice((e as Error).message);}}
 function gallery(){canvasUrl('');queryOpened.current='';setChat(false);setOpened(false);}
 function beginRecipe(recipe:Recipe,brief:string){
  if(current.current.nodes.length||busyRef.current)return;
  const value=planStudio(recipe,brief);
  for(const output of value.nodes)if(output.data.kind==='video')Object.assign(output.data,newCanvasVideoSettings(value,output.id,directory));
  const el=surface.current?.getBoundingClientRect(),width=el?.width||1280,height=el?.height||720;
  const extent=recipe==='hero'?770:1220,high=recipe==='story'?236:552;
  const zoom=Math.min(1,(width-172)/extent,(height-174)/high);
  const viewport={zoom,x:Math.round((width-extent*zoom)/2+28),y:Math.round((height-high*zoom)/2)};
  perform({...edit(),...value,title:title==='未命名画布'?value.title:title,viewport});
  setSelectedGroup('');setSelected('');inspect(false);setChat(false);
  if(!brief.trim())requestAnimationFrame(()=>surface.current?.querySelector<HTMLTextAreaElement>('.cc-node-text')?.focus({preventScroll:true}));
 }
 function branchFrom(sourceId:string,kind:'image'|'video'){
  const origin=current.current.nodes.find(n=>n.id===sourceId);
  if(!origin||busyRef.current||workflowBusy)return;
  const n=node(kind,current.current.nodes.length);
  n.data.label=kind==='video'?'生成视频':'生成图片';
  if(origin.data.kind!=='text')n.data.prompt=kind==='image'?'参考上游素材，保留主体特征。':'参考上游素材，保持主体与动作连贯。';
  n.position={x:origin.position.x+450,y:origin.position.y};
  while(current.current.nodes.some(q=>Math.abs(q.position.x-n.position.x)<340&&Math.abs(q.position.y-n.position.y)<265))n.position.y+=300;
  const media=origin.data.kind!=='text';
  const graph={...edit(),nodes:[...current.current.nodes.map(v=>({...v,selected:false})),{...n,selected:true}],edges:[...edit().edges,{id:crypto.randomUUID(),source:sourceId,target:n.id,label:media?'参考':'指令',data:media?{edgeType:'reference' as const,role:origin.data.kind==='audio'?'sound':'reference'}:{edgeType:'instruction' as const}}]};
  if(kind==='video')Object.assign(n.data,newCanvasVideoSettings(graph,n.id,directory));
  try{normalizeCanvasGraph(graph);perform(graph);pointTo(n.id);}catch(e){onNotice((e as Error).message);}
 }
 function addCard(kind:CanvasNodeData['kind'],asset?:UIAsset,prompt=''){
  if(busyRef.current||current.current.nodes.length>=100){onNotice('画布暂时无法添加节点');return;}
  const n=node(kind,current.current.nodes.length),el=surface.current?.getBoundingClientRect();
  if(el){const pos=flow.screenToFlowPosition({x:el.left+(el.width-230)/2,y:el.top+el.height/2});
   const origin={x:pos.x-160,y:pos.y-110};n.position=origin;
   for(let j=1;current.current.nodes.some(q=>Math.abs(q.position.x-n.position.x)<350&&Math.abs(q.position.y-n.position.y)<265);j++){
    const k=Math.ceil(j/2)*(j%2?1:-1);n.position={x:origin.x+k*396,y:origin.y};
   }}
  if(!asset&&kind==='video')Object.assign(n.data,newCanvasVideoSettings({nodes:[n],edges:[]},n.id,directory));
  if(asset){n.data.mode='input';n.data.assetIds=[asset.id];n.data.label=asset.name.slice(0,120);}if(prompt)n.data.prompt=prompt;
  perform({...edit(),nodes:[...current.current.nodes.map(item=>({...item,selected:false})),{...n,selected:true}]});setSelected(n.id);setSelectedGroup('');if(el&&(n.position.x<flow.screenToFlowPosition({x:el.left+72,y:el.top}).x||n.position.x+320>flow.screenToFlowPosition({x:el.right-280,y:el.top}).x))pointTo(n.id);
 }
 async function uploadNode(file:File){
  if(busyRef.current||!opened||review||!canvasOwner||current.current.nodes.length>=100)return;
  if(!/^(image\/(jpeg|webp|png)|video\/(mp4|webm)|audio\/(mpeg|wav|x-wav))$/.test(file.type)){
   onNotice('请上传 PNG、JPEG、WebP 图片，MP4、WebM 视频或 MP3、WAV 音频');return;
  }
  const scope=current.current.id,epoch=ownerEpoch.current;
  busyRef.current=true;setBusy(true);setUploading(true);
  let material:UIAsset|undefined;
  try{
   material=await runtime.upload(file);
  }catch(error){
   if(epoch===ownerEpoch.current&&scope===current.current.id)onNotice((error as Error).message);
  }finally{busyRef.current=false;setBusy(false);setUploading(false);}
  if(!material||epoch!==ownerEpoch.current||scope!==current.current.id||!surface.current)return;
  const uploaded=material;
  setAssets(rows=>[uploaded,...rows.filter(a=>a.id!==uploaded.id)]);
  addAsset(uploaded);
 }
 function addAsset(asset:UIAsset){const kind=asset.type.split('/')[0];if(kind==='image'||kind==='video'||kind==='audio')addCard(kind,asset);}
 function arrange(){
  const value=edit();if(!value.nodes.length)return;const layers=new Map<string,number>(),remaining=new Set(value.nodes.map(n=>n.id));
  while(remaining.size){const ready=[...remaining].filter(id=>!value.edges.some(e=>e.target===id&&remaining.has(e.source)));if(!ready.length)break;
   for(const id of ready){layers.set(id,Math.max(0,...value.edges.filter(e=>e.target===id).map(e=>(layers.get(e.source)||0)+1)));remaining.delete(id);}}
  const columns=new Map<number,number>();const arranged=value.nodes.map(n=>{const layer=layers.get(n.id)??0;const y=columns.get(layer)||60;columns.set(layer,y+Math.max(220,n.measured?.height||0)+85);return {...n,position:{x:110+layer*420,y}};});
  perform({...value,nodes:arranged,groups:value.groups.map(g=>({...g,...groupBounds(arranged.filter(n=>g.nodeIds.includes(n.id)))}))});requestAnimationFrame(()=>requestAnimationFrame(fitStudio));
 }
 async function templateCopy(source:Canvas){const result=await api<{canvas:Canvas}>('/api/commerce/canvas-operations',{action:'duplicate',canvasId:source.id,expectedRevision:source.revision,operationId:crypto.randomUUID(),title:source.title+' 副本'});openCanvas(result.canvas);await refresh();}
 async function removeProject(projectId:string,name:string,active=false){
  if(busyRef.current||!canvasOwner||!window.confirm('确定删除画布“'+name+'”及其本机草稿？'))return;
  const epoch=ownerEpoch.current;busyRef.current=true;setBusy(true);
  try{if(active)await save();if(epoch!==ownerEpoch.current)return;
   await api('/api/commerce/canvases',{id:projectId},'DELETE');
   if(epoch!==ownerEpoch.current)return;
   announceCanvasChange(canvasOwner,projectId);
   for(const draft of canvasLocalVersions(localStorage,canvasOwner,projectId))localStorage.removeItem(draft.key);
   if(active)gallery();await refresh();onNotice('画布已删除');
  }catch(e){onNotice((e as Error).message);}finally{busyRef.current=false;setBusy(false);}
 }
 function exportCanvas(){const url=URL.createObjectURL(new Blob([JSON.stringify({version:2,...current.current,...(autosave.conflict?{offlineDrafts:autosave.localSnapshots()}:{})},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=title+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function importCanvas(file?:File){try{if(!file||file.size>2000000)throw Error('画布文件需小于 2 MB');const value=JSON.parse(await file.text()),graph=normalizeCanvasGraph(value);openCanvas({id:crypto.randomUUID(),title:value.title||'导入画布',...graph,nodes:graph.nodes as CNode[],createdAt:Date.now(),updatedAt:0},false);onNotice('画布已导入；素材须属于当前账号，保存时会核对。');}catch(e){onNotice((e as Error).message);}}
 function deleteSelection(){if(busyRef.current||workflowBusy)return;perform({...edit(),...removeGraphNodes(edit(),selectedGroup?[]:chosen),groups:removeGraphNodes(edit(),selectedGroup?[]:chosen).groups.filter(g=>g.id!==selectedGroup)});setSelected('');setSelectedGroup('');}
 function groupSelection(){try{perform({...edit(),...createGraphGroup(edit(),chosen)});setSelected('');setSelectedGroup(current.current.groups.at(-1)?.id||'');}catch(e){onNotice((e as Error).message);}}
 function onNodesChange(changes:NodeChange[]){
  if(busyRef.current)return;const before=edit();let nextNodes=current.current.nodes,nextGroups=current.current.groups;const movedMembers=new Set<string>();
  for(const change of changes){if(!('id' in change))continue;const group=nextGroups.find(g=>g.id===change.id);if(!group)continue;if(change.type==='position'&&change.position){const dx=change.position.x-group.position.x,dy=change.position.y-group.position.y;nextNodes=nextNodes.map(n=>group.nodeIds.includes(n.id)?(movedMembers.add(n.id),{...n,position:{x:n.position.x+dx,y:n.position.y+dy}}):n);nextGroups=nextGroups.map(g=>g.id===group.id?{...g,position:change.position!}:g);}if(change.type==='remove')nextGroups=nextGroups.filter(g=>g.id!==group.id);}
  const normal=changes.filter(c=>(!('id' in c)||!current.current.groups.some(g=>g.id===c.id))&&!(c.type==='position'&&movedMembers.has(c.id))) as NodeChange<CNode>[];nextNodes=applyNodeChanges(normal,nextNodes);const available=new Set(nextNodes.map(n=>n.id));const next={...before,nodes:nextNodes,edges:current.current.edges.filter(e=>available.has(e.source)&&available.has(e.target)) as CanvasGraph['edges'],groups:nextGroups.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>available.has(id))})).filter(g=>g.nodeIds.length||before.groups.some(old=>old.id===g.id&&!old.nodeIds.length))};
  setGraph(next,changes.some(c=>c.type==='remove'));
 }
 function onEdgesChange(changes:EdgeChange[]){if(busyRef.current)return;const next={...edit(),edges:applyEdgeChanges(changes,current.current.edges) as CanvasGraph['edges']};setGraph(next,changes.some(c=>c.type==='remove'));}
 function connect(source:string,target:string){try{if(source===target)throw Error('不能连接节点自身');const from=nodes.find(n=>n.id===source)!,to=nodes.find(n=>n.id===target)!,kind=from.data.kind==='text'?'instruction':'reference',slot=to.data.kind==='image'?(IMAGE_SKILLS.find(s=>s.id===to.data.skillId)||IMAGE_SKILLS[0]).slots.find(s=>s.kinds.includes(from.data.kind as 'image'|'video'|'audio'))?.id:to.data.kind==='video'&&from.data.kind==='audio'?'sound':'reference';if(to.data.mode==='input')throw Error('请连接到生成节点，输入节点只提供素材。');if(from.data.kind!=='text'&&to.data.kind==='image'&&!slot)throw Error('当前图片技能不支持该素材类型。');const next={...edit(),edges:[...current.current.edges,{id:crypto.randomUUID(),source,target,label:edgeNames[kind],data:{edgeType:kind,role:slot}}]};normalizeCanvasGraph(next);perform(next as CanvasEdit);}catch(e){onNotice((e as Error).message);}}
 const renderedNodes:Node[]=[...groups.map(g=>({id:g.id,type:'canvasGroup',position:g.position,width:g.size.width,height:g.size.height,data:{label:g.title},style:{width:g.size.width,height:g.size.height,zIndex:0},zIndex:0,selected:g.id===selectedGroup})),...nodes.map(n=>({...n,zIndex:2}))];
 const visualEdges=edges.map(e=>{
  const from=nodes.find(n=>n.id===e.source),to=nodes.find(n=>n.id===e.target);
  return {...e,type:'studio',label:e.label||edgeNames[edgeType(e)],data:{...e.data,tone:edgeType(e)==='derived'?'derived':from?.data.kind,phase:to?.data.status,focus:e.source===selected||e.target===selected}};
 });
 const blocked=busy||workflowBusy||!!quote;

 if(!opened)return <div className="ca-canvas-gallery">{shareView&&shareView.ownerKey===ownerKey&&<CanvasShareDialog {...shareView} onClose={()=>setShareView(null)}/>}{lesson!==null&&<CanvasLessonDialog index={lesson} close={()=>setLesson(null)} practice={()=>practiceLesson(lesson)}/>}<div className="cs-lesson-heading"><h2>新手教程</h2><button type="button" aria-label={showLessons?"收起新手教程":"展开新手教程"} aria-expanded={showLessons} aria-controls="commerce-canvas-lessons" onClick={()=>setShowLessons(v=>!v)}><span aria-hidden="true">{showLessons?"⌃":"⌄"}</span></button></div><div className="ca-canvas-lessons" id="commerce-canvas-lessons" hidden={!showLessons}>{[['画布组件','批量运行 & 连线逻辑',Grid2X2],['智能编导','分析素材，帮助编写镜头',FileText],['图片创作','文生图、图生图、替换元素',ImageIcon],['视频创作','文生视频、全能参考视频',Video]].map(([name,description,Icon],index)=>{const Glyph=Icon as typeof Grid2X2;return <button key={String(name)} aria-label={'播放视频教程 '+(index+1)} onClick={()=>setLesson(index)}><img className="ca-guide-cover" src={'/commerce/canvas-guide-'+(index+1)+'.jpg'} alt={String(name)}/><div><span>{String(index+1).padStart(2,'0')}</span><h3>{String(name)}</h3><p>{String(description)}</p><i><ArrowRight size={17}/></i></div><div className="ca-lesson-illustration"><Glyph size={32}/><span>参考素材</span><span>创作要求</span><span>生成结果</span></div></button>;})}</div><h2>我的创作</h2><div className="ca-canvas-projects"><button className="ca-create-project" aria-label="新建" disabled={!canvasOwner} onClick={newCanvas}><span className="cs-canvas-new-image"><Plus size={26} strokeWidth={1}/><strong>新建</strong></span><span className="cs-canvas-new-caption">开始创作</span></button>{canvases.map(c=>{
   const imageId=!c.importReview&&c.nodes.find(n=>n.data.kind==='image'&&n.data.assetIds?.length)?.data.assetIds?.[0];
   const cover=imageId&&assets.find(a=>a.id===imageId&&a.type.startsWith('image/'));
   const count=c.importReview?'只读预览':c.nodes.length+' 个节点';
   return <article key={c.id} className="cc-cover-card">
    <div className="cc-cover-frame">
     <button className="cc-cover-open" aria-label={'打开画布「'+c.title+'」'} title={c.title+' · '+count} disabled={busy} onClick={()=>{try{openCanvas(c);}catch(e){onNotice((e as Error).message);}}}>
      {cover?<img loading="lazy" src={cover.url} alt=""/>:<span>{c.importReview?'只读预览':'无预览'}</span>}
     </button>
     <span className="cc-gallery-actions">
      <button title="重命名画布" disabled={busy||!!c.importReview} onClick={()=>{openCanvas(c);requestAnimationFrame(()=>{const field=surface.current?.querySelector<HTMLInputElement>('input[aria-label="画布名称"]');field?.focus();field?.select();});}}><Pencil size={14}/></button>
      <button title="复制画布" disabled={!c.updatedAt||busy||!!c.importReview} onClick={()=>{if(busyRef.current)return;busyRef.current=true;setBusy(true);void templateCopy(c).catch(e=>onNotice(e.message)).finally(()=>{busyRef.current=false;setBusy(false);});}}><Copy size={14}/></button>
      <button title="分享画布" disabled={busy||!c.updatedAt||!!c.importReview} onClick={()=>setShareView({canvasId:c.id,revision:c.revision||0,title:c.title,ownerKey})}><Share2 size={14}/></button>
      <button title="删除画布" disabled={busy} onClick={()=>void removeProject(c.id,c.title)}><Trash2 size={14}/></button>
     </span>
    </div>
    <footer><strong title={c.title}>{c.title}</strong><small>{canvasCardTime(c.updatedAt||c.createdAt)}{c.importReview?' · 只读':''}</small></footer>
   </article>;
  })}</div></div>;
 if(review)return <section className="ca-canvas-import-review" data-canvas-id={id} data-representation-ready={String(review.representationReady)} style={{height:'calc(100dvh - 84px)',display:'flex',flexDirection:'column',gap:10,minHeight:480,padding:16}}>
  <header style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}><button onClick={()=>{gallery();setReview(null);}}>← 返回我的创作</button><strong>{title}</strong><span role="status">已保存 · 只读预览</span><a href="/commerce">去首页选择画布案例</a></header>
  <p style={{margin:0}}>这份副本仅供查看。如需编辑，可在首页的「画布」分类中打开同名案例，选择「复制到我的画布」。</p>
  <DiscoveryCanvasPreview item={review.preview}/>
 </section>;
 return <div ref={surface} className={'ca-live-canvas cc-editor'+(dark?' cc-dark':'')} onKeyDown={e=>{if(quote||(e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true],[role=dialog],dialog'))return;
 if(e.key==='Escape'){if(inspecting)inspect(false);else if(chat)setChat(false);else if(!pickerNode){setSelected('');setSelectedGroup('');}return;}
 if((e.key==='Delete'||e.key==='Backspace')&&edges.some(e=>e.selected)&&!busy&&!workflowBusy){e.preventDefault();perform({...edit(),edges:edit().edges.filter(e=>!e.selected)});return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();historyAction(e.shiftKey?'redo':'undo');}else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();deleteSelection();}}}>
  {transferDialog}
  {quote&&<StudioQuote quote={quote} cancel={()=>{quoteActive.current=false;setQuote(null);}} confirm={()=>void run(false,pendingIds,quote)}/>}
  {!nodes.length&&!chat&&!inspecting&&<CanvasStart key={id} busy={blocked} start={beginRecipe} add={()=>addCard('text')} pick={()=>setPickerNode('canvas-add')} upload={()=>localFile.current?.click()}/>}
  {inspecting&&<RunCheck issues={check.issues} message={checkError} nodes={check.ordered.map(nodeId=>nodes.find(n=>n.id===nodeId)!)} focus={pointTo} close={()=>inspect(false)}/>}
  {syncIssue&&<button className="cc-sync-warning" onClick={()=>repoll(n=>n+1)}>{syncIssue} 重新检查</button>}
  {shareView&&shareView.ownerKey===ownerKey&&shareView.canvasId===id&&<CanvasShareDialog {...shareView} onClose={()=>setShareView(null)}/>}
  {remix&&remix.canvas===id&&remix.node===active?.id&&remixSources.includes(remix.source)&&
    <AssetPicker runtime={runtime} slot={{id:'reference',label:'选择新商品图',min:1,max:1,kinds:['image']}} existing={[]}
      subtitle={remix.kind==='image'?'商品外观以新图为准，原图只参考构图。新建图片草稿后可编辑和查看报价。':'原片只参考动作和节奏，新商品图决定外观。进入分镜复刻后可编辑和查看报价。'}
      onClose={()=>setRemix(null)} onSelect={items=>{if(items[0])void prepareRemix(items[0]);}}/>}
  {outfitPicker?.canvas===id&&<AssetPicker key={id+outfitPicker.kind+outfitPicker.node} runtime={runtime}
    slot={{id:'reference',label:outfitPicker.kind==='portrait'?'人物参考图':'服装图 · 正背面与细节',min:1,max:outfitPicker.kind==='portrait'?1:5,kinds:['image']}}
    existing={[]} limits={{total:outfitPicker.kind==='portrait'?1:5,byKind:{image:outfitPicker.kind==='portrait'?1:5}}}
    onClose={()=>pickOutfit(undefined)} onSelect={installOutfit}/>}
  {pickerNode==='outfit-source'&&<AssetPicker key={id} runtime={runtime} slot={{id:'reference',label:'选择新原片',min:1,max:1,kinds:['video']}} existing={[]} onSelect={startFromVideo} onClose={()=>setPickerNode('')}/>}
  {pickerNode==='canvas-add'&&<AssetPicker runtime={runtime} slot={{id:'reference',label:'选择画布素材',min:0,max:1,kinds:['image','video','audio']}} existing={[]} onClose={()=>setPickerNode('')} onSelect={items=>{if(items[0])addAsset(items[0]);setPickerNode('');}}/>}
  {pickerNode&&nodes.find(n=>n.id===pickerNode)&&<AssetPicker runtime={runtime} slot={{id:'reference',label:'节点参考素材',min:0,max:nodes.find(n=>n.id===pickerNode)!.data.kind==='image'?9:3,kinds:[nodes.find(n=>n.id===pickerNode)!.data.kind as 'image'|'video'|'audio']}} existing={(nodes.find(n=>n.id===pickerNode)?.data.assetIds||[]).map(id=>({id,slot:'reference',name:id,type:nodes.find(n=>n.id===pickerNode)!.data.kind+'/',size:0}))} onClose={()=>setPickerNode('')} onSelect={picked=>{perform({...edit(),nodes:current.current.nodes.map(n=>n.id===pickerNode?{...n,data:{...n.data,assetIds:[...new Set([...(n.data.assetIds||[]),...picked.map(a=>a.id)])]}}:n)});setAssets(value=>[...picked,...value.filter(a=>!picked.some(p=>p.id===a.id))]);setPickerNode('');}}/>}
  <header className="cc-top"><details ref={projectMenu} className="cc-project" onToggle={e=>{expandProject(e.currentTarget.open);if(!e.currentTarget.open)expandExtras(false);}}><summary role="button" aria-label="打开项目菜单" aria-expanded={projectExpanded}><Grid2X2 size={17}/>⌄</summary><div className="cc-project-list"><button onClick={()=>void leaveCanvas(async()=>{await onWorkspaceNavigate('/commerce');})}>回到主页</button><button title="返回我的创作" onClick={()=>void leaveCanvas(gallery)}>全部画布</button><button disabled={busy} onClick={()=>void leaveCanvas(newCanvas)}>创建新画布</button><button aria-expanded={projectExtras} disabled={busy} onClick={()=>expandExtras(v=>!v)}>更多操作<span aria-hidden="true">{projectExtras?'⌃':'⌄'}</span></button>
    {projectExtras&&<div className="cc-project-extra"><button disabled={busy} onClick={()=>void save().then(()=>{closeMenu();onNotice('画布已保存');}).catch(e=>onNotice(e.message))}>保存</button><button onClick={exportCanvas}>导出</button><button onClick={()=>{closeMenu();importer.current?.click();}}>导入</button><button disabled={busy||!nodes.length||autosave.conflict} onClick={()=>void duplicate()}>复制画布</button></div>}<button className="cc-delete-board" disabled={busy||workflowBusy||autosave.conflict} onClick={()=>void removeProject(id,title,true)}>删除画布</button></div></details><input aria-label="画布名称" maxLength={100} value={title} disabled={busy} onFocus={()=>{textEdit.current=edit();}} onBlur={finishText} onChange={e=>setGraph({...edit(),title:e.target.value})}/><div className="ca-canvas-header-actions">{canvases.find(c=>c.id===id)?.scriptSource&&<details><summary>脚本来源</summary><p>项目 {canvases.find(c=>c.id===id)?.scriptSource?.sessionId}</p><p>版本 {canvases.find(c=>c.id===id)?.scriptSource?.versionId}</p></details>}<small role="status">{uploading?'正在上传素材…':autosave.status}</small>{autosave.conflict&&<span className="ca-canvas-conflict" role="alert"><span>{autosave.missing?'原画布已不可用，当前窗口仍保留内容':'发现其他版本，已暂停覆盖'}</span><button disabled={busy} onClick={()=>void saveSeparateCopy()}>另存为新画布</button><button onClick={exportCanvas}>导出本机稿</button>{!autosave.missing&&<button disabled={busy} onClick={()=>void adoptServerCanvas()}>舍弃本机修改，采用服务器版本</button>}</span>}<button aria-label="分享画布" disabled={busy||autosave.conflict} onClick={()=>void openShare()}><Share2 size={15}/>分享</button><button aria-label="打开画布对话" aria-expanded={chat} onClick={()=>{inspect(false);setChat(!chat);}}>对话</button>{nodes.length>0&&<button aria-label="检查运行顺序" aria-expanded={inspecting} onClick={()=>inspecting?inspect(false):showCheck()}>检查流程</button>}<button className="ca-canvas-run" disabled={busy||workflowBusy||!nodes.length||autosave.conflict} onClick={()=>void run()}><Play size={15}/>{executionPending.current?.canvasId===id?"核对原任务":busy&&!uploading?"处理中…":"运行画布"}</button>{workflow&&['running','waiting'].includes(workflow.status)&&<button disabled={busy} onClick={()=>void control('pause')}>暂停后续步骤</button>}{workflow?.status==='paused'&&<button disabled={busy} onClick={()=>void control('resume')}>继续执行</button>}{workflow?.status==='blocked'&&<button disabled={busy} onClick={()=>void control(needsSave?'retry-save':'resume')}>{needsSave?'重试保存原结果并继续':'核对原任务并继续'}</button>}</div></header>
  <input hidden ref={localFile} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,audio/x-wav" onChange={e=>{
    const file=e.currentTarget.files?.[0];e.currentTarget.value='';
    if(file)void uploadNode(file);
  }}/>
  <input hidden ref={importer} type="file" accept="application/json,.json" onChange={e=>{void importCanvas(e.target.files?.[0]);e.target.value='';}}/>
  {workflow&&<div className={`ca-workflow-state ca-workflow-${workflow.status}`}><p>{workflow.status==='succeeded'?'画布执行完成':workflow.status==='paused'?'已暂停后续步骤；已提交任务可继续完成':workflow.status==='blocked'?(workflow.error||'请先核对原任务。'):'按连线顺序运行，等待上游结果…'} · {Object.values(workflow.steps).filter(s=>s.status==='succeeded').length}/{workflow.nodes.length}</p>{workflow.status==='blocked'&&Object.values(workflow.steps).some(step=>step.status==='failed')&&(retryQuote?<div><p>失败节点新报价：{retryQuote.value.items.map(item=>`${item.label}（${item.model.displayName}）¥${item.payableTotal.toFixed(2)}`).join('；')}，合计 ¥${retryQuote.value.payableTotal.toFixed(2)}。本次重试只对成功交付的新步骤扣款。</p><QuoteCashNotice state={quoteCash}/><button disabled={busy} onClick={()=>setRetryQuote(null)}>取消本次报价</button><button className="ca-canvas-run" disabled={busy||quoteCash.blocked||retryQuote.value.expiresAt<=Date.now()} onClick={()=>{quoteCash.markAttempt();void confirmFailedSteps();}}>{`确认报价并重试`}</button></div>:<button disabled={busy} onClick={()=>void quoteFailedSteps()}>获取失败节点新报价</button>)}</div>}
  <CanvasEditorTools id={id} busy={busy} pan={pan} setPan={setPan} map={miniMap} setMap={setMiniMap} dark={dark} setDark={setTheme} zoom={viewport.zoom} arrange={arrange} overview={fitStudio} hasNodes={nodes.length>0} add={addCard} upload={()=>localFile.current?.click()} picker={()=>setPickerNode('canvas-add')} editor={()=>void leaveCanvas(async()=>{await onWorkspaceNavigate('/commerce/toolbox/video-editor');})} assets={assets} useAsset={addAsset} canAdd={!busy&&nodes.length<100} templates={<><nav>{(['own','system'] as const).map(t=><button key={t} aria-pressed={templateTab===t} onClick={()=>setTemplateTab(t)}>{t==='own'?'我的模版':'系统模版'}</button>)}</nav>{templateTab==='own'?(canvases.some(c=>c.id!==id&&!c.importReview&&c.updatedAt>0)?canvases.filter(c=>c.id!==id&&!c.importReview&&c.updatedAt>0).map(c=><button key={c.id} onClick={()=>void leaveCanvas(()=>templateCopy(c))}>{c.title}</button>):<p>暂无可用的项目模版</p>):<button onClick={()=>void leaveCanvas(detail)}>商详套图</button>}</>}/>
  {chat&&<CanvasConversation key={ownerKey+id} id={id} ownerKey={ownerKey} runtime={runtime} close={()=>setChat(false)} context={nodes.map(n=>[n.data.label,n.data.prompt].filter(Boolean).join('：')).join('\n').slice(0,5000)} insert={value=>addCard('text',undefined,value)}/>}
  <div className="ca-canvas-tools" hidden={!chosen.length}><button disabled={busy||!!selectedGroup||chosen.length<2} onClick={groupSelection}><Group size={14}/>成组</button><button disabled={busy||!selectedGroup} onClick={()=>{perform({...edit(),groups:groups.filter(g=>g.id!==selectedGroup)});setSelectedGroup('');}}><Ungroup size={14}/>解组</button><button disabled={busy||!chosen.length||nodes.length+chosen.length>100||autosave.conflict} onClick={()=>void duplicate(true)}><Copy size={14}/>复制选区</button><button title="撤销编辑" disabled={busy||autosave.conflict||!history.current.canUndo} onClick={()=>historyAction('undo')}><Undo2 size={14}/></button><button title="重做编辑" disabled={busy||autosave.conflict||!history.current.canRedo} onClick={()=>historyAction('redo')}><Redo2 size={14}/></button><span>Shift 多选 · {chosen.length} 个节点 · {groups.length} 个分组</span></div>
  <div className="ca-live-canvas-body"><div className="ca-flow"><TextNodeEdit.Provider value={{busy,locked:blocked,models:directory.models,pick:pickMaterial,branch:branchFrom,run:target=>void run(true,[target]),focus:()=>{textEdit.current=edit();},blur:finishText,write:(nodeId,value)=>setGraph({...edit(),nodes:current.current.nodes.map(n=>n.id===nodeId?{...n,data:{...n.data,prompt:value,...(n.data.mention_document?{mention_document:editCanvasMentionText(n.data.mention_document,value)}:{})}}:n)})}}><ReactFlow key={id} nodes={renderedNodes} edges={visualEdges} edgeTypes={studioEdges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} panOnDrag={pan?true:[1,2]} selectionOnDrag={!pan} nodesDraggable={!busy&&!pan} nodesConnectable={!busy&&!pan} elementsSelectable={!busy&&!pan} onNodeClick={(_,n)=>{inspect(false);if(groups.some(g=>g.id===n.id)){setSelectedGroup(n.id);setSelected('');}else{setSelected(n.id);setSelectedGroup('');if(!chat)keepInSight(n.id);}}} onPaneClick={()=>{inspect(false);setSelected('');setSelectedGroup('');}} onNodeDragStart={()=>{finishText();gesture.current=edit();}} onNodeDragStop={()=>{if(gesture.current){history.current.record(gesture.current,edit());gesture.current=null;historyTick(t=>t+1);}}} onConnect={c=>connect(c.source,c.target)} viewport={viewport} onViewportChange={moveView} deleteKeyCode={null} multiSelectionKeyCode="Shift" minZoom={.1} maxZoom={4}><Background gap={22} size={1.05} color={dark?'#48515e':'#d6d8dc'}/>{miniMap&&<MiniMap pannable zoomable/>}</ReactFlow></TextNodeEdit.Provider></div>
   <aside key={active?.id||activeGroup?.id||id} className="ca-live-inspector" hidden={!active&&!activeGroup||chat||inspecting} onFocusCapture={e=>{if((e.target as HTMLElement).matches('input,textarea,select'))textEdit.current=edit();}} onBlurCapture={finishText}>
    {activeGroup?<fieldset disabled={busy}><label>分组名称<input aria-label="分组名称" maxLength={100} value={activeGroup.title} onChange={e=>setGraph({...edit(),groups:groups.map(g=>g.id===activeGroup.id?{...g,title:e.target.value}:g)})}/></label><p>{activeGroup.nodeIds.length} 个节点</p><p>拖动分组边框移动整组；解组保留全部节点和连线。</p><button disabled={busy||workflowBusy} onClick={()=>void run(true)}>运行此分组</button><button onClick={()=>{perform({...edit(),groups:groups.filter(g=>g.id!==activeGroup.id)});setSelectedGroup('');}}>解组并保留节点</button></fieldset>:active?<fieldset disabled={busy}><label>名称<input aria-label="节点名称" maxLength={120} value={active.data.label} onChange={e=>patch({label:e.target.value})}/></label><label>节点用途<select value={active.data.mode||'generate'} onChange={e=>{
      const input=e.target.value==='input';
      if(input&&edges.some(edge=>edge.target===active.id&&edgeType(edge)!=='derived')){onNotice('请先断开输入连线。');return;}
      if(!input&&active.data.assetIds?.length&&!window.confirm('切换用途会解除当前节点的素材引用，原文件仍在资产库。继续吗？'))return;
      const next={...active.data,mode:'generate' as const,assetIds:[]};
      patch({mode:input?'input':'generate',assetIds:[],frameExtractions:[],...(!input?newCanvasVideoSettings({nodes:[{id:active.id,data:next}],edges:[]},active.id,directory):{})});
     }}><option value="input">输入素材 / 文本</option>{active.data.kind!=='audio'&&<option value="generate">调用模型生成</option>}</select></label>
     {original&&<div className="ca-canvas-material-input">
      <button type="button" disabled={blocked} onClick={()=>setPickerNode('outfit-source')}>用自己的原片另建画布</button>
      <p>当前分镜与脚本对应这条原片。换片后重新拆解，原画布会保留。</p>
     </div>}
     {active.data.kind==='video'&&remixSources.length>0&&<div className="ca-canvas-material-input">
      <button type="button" disabled={blocked} onClick={()=>analyzeSource(active.id)}>脚本拆解</button>
      <p>根据画面整理镜头和动作，不转写原声。要换装，可在下方提取分镜图。</p>
     </div>}
     {currentOutfit&&<div className="ca-canvas-material-input cc-outfit-links">
       <strong>服装分镜复刻</strong>
       <p>{currentOutfit.script.data.mode==='input'?'成片将使用你的脚本，换装后请核对台词。':'更换服装后，分别核对改写脚本和换装分镜。成片将同时参考两者和服装细节。'}</p>
       <button type="button" disabled={blocked} onClick={()=>outfitChoice(currentOutfit.dress.id,'clothes')}>更换服装图（1–5 张）</button>
       <button type="button" disabled={blocked} onClick={()=>outfitChoice(currentOutfit.dress.id,'portrait')}>{currentOutfit.portrait?'更换人物参考图':'添加人物参考图（可选）'}</button>
       {currentOutfit.script.id===active.id&&active.data.mode==='generate'&&<button type="button" disabled={blocked}
        onClick={()=>{try{perform({title:edit().title,...editableShotScript(edit(),active.id)});onNotice('可直接编辑脚本，成片将使用这份文字。点撤销可恢复自动改写。');}catch(e){onNotice((e as Error).message);}}}>
        {active.data.resultText?'编辑生成的脚本':'使用我的脚本'}</button>}
       <div>{[currentOutfit.dress,currentOutfit.script,currentOutfit.shots,currentOutfit.film].map((n,i)=><button type="button" key={n.id} aria-pressed={n.id===selected} onClick={()=>pointTo(n.id)}>{['服装','脚本','分镜','成片'][i]}</button>)}</div>
     </div>}
     {active.data.kind==='image'&&active.data.mode==='input'&&active.data.assetIds?.length===1&&!currentOutfit&&<div className="ca-canvas-material-input">
       <button type="button" disabled={blocked} onClick={()=>outfitChoice(active.id,'start')}>用这张分镜图换装</button>
       <p>仅用于宫格图。选择服装图后连接换装、脚本和成片节点，查看报价后再运行。</p>
     </div>}
     {!currentOutfit&&remixSources.length>0&&<div className="ca-canvas-material-input">
      {remixSources.map((source,index)=><button key={source+':'+index} type="button" disabled={busy||workflowBusy}
        onClick={()=>setRemix({canvas:id,node:active.id,source,kind:active.data.kind==='video'?'video':'image'})}>
        换商品再创作{remixSources.length>1?' · 第 '+(index+1)+' 份':''}</button>)}
      <p>{active.data.kind==='video'?'保留原片，另开分镜复刻项目。':'保留参考图，另建图片草稿。'}确认报价前不扣费。</p>
     </div>}
     {active.data.mode==='input'&&active.data.kind!=='text'?garmentFlow||portraitFlow||original||currentOutfit?.grid.id===active.id?null:<div className="ca-canvas-material-input"><label htmlFor="canvas-input-materials">选择已保存素材</label><button type="button" onClick={()=>setPickerNode(active.id)}>选择或上传节点素材</button>{!assets.some(a=>a.type.startsWith(active.data.kind+'/'))&&<p>暂无可选素材，点击上方按钮上传。</p>}<select hidden={!assets.some(a=>a.type.startsWith(active.data.kind+'/'))} id="canvas-input-materials" multiple size={8} value={active.data.assetIds||[]} onChange={e=>patch({assetIds:Array.from(e.target.selectedOptions).map(o=>o.value),frameExtractions:[]})}>{assets.filter(a=>a.type.startsWith(active.data.kind+'/')).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>:<><CanvasNodePrompts key={ownerKey+id+active.id} ownerKey={ownerKey} id={active.id} empty={!active.data.prompt.trim()} onNotice={onNotice}
      read={()=>{if(busyRef.current||workflowBusy||autosave.conflict||current.current.id!==id||ownerScope.current!==ownerKey)throw Error("画布状态已变化，请重新打开提示词。");return edit();}} apply={perform}/>
      <CanvasReferencePrompt key={active.id} graph={edit()} node={active} patch={patch} onNotice={onNotice}/></>}
     {active.data.mode!=='input'&&<><NodeTools key={active.id} data={active.data} video={directory} videoIssues={active.data.kind==='video'?canvasVideoIssues({nodes,edges:edges as CanvasGraph['edges']},active.id,directory):undefined} loading={loadingDirectory} retry={()=>recheck(v=>v+1)} patch={patch}/>
      {active.data.kind==='image'&&<label>图片技能<select aria-label="画布图片技能" value={active.data.skillId||'default'} onChange={e=>perform(changeCanvasImageSkill(edit(),active.id,e.target.value))}>
        {generalCanvasSkills.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        {groupedCanvasSkills.map(group=><optgroup key={group.title} label={group.title}>{group.skills.map(s=><option key={s.id} value={s.id} title={s.description}>{s.name}</option>)}</optgroup>)}
       </select></label>}</>}
     {edges.filter(e=>e.target===active.id).map((e,index)=>{const from=nodes.find(n=>n.id===e.source)?.data.label||'上游节点',connectionName=from+' 到 '+active.data.label+' 第'+(index+1)+'条',skill=IMAGE_SKILLS.find(s=>s.id===(active.data.skillId||'default'))||IMAGE_SKILLS[0],slots=active.data.kind==='image'?skill.slots:[{id:'reference',label:'参考素材'},{id:'sound',label:'声音'}];return <div className="ca-graph-edge-settings" key={e.id}><label>来自 {from}<select aria-label={'连线类型 '+connectionName} value={edgeType(e)} onChange={event=>{try{const value={...edit(),edges:edges.map(edge=>edge.id===e.id?{...edge,data:{...edge.data,edgeType:event.target.value},label:edgeNames[event.target.value as keyof typeof edgeNames]}:edge) as CanvasGraph['edges']};normalizeCanvasGraph(value);perform(value);}catch(error){onNotice((error as Error).message);}}}>{Object.entries(edgeNames).map(([key,label])=><option key={key} value={key} disabled={key==='instruction'&&nodes.find(n=>n.id===e.source)?.data.kind!=='text'}>{label}</option>)}</select></label>{edgeType(e)==='reference'&&nodes.find(n=>n.id===e.source)?.data.kind!=='text'&&<label>引用角色<select aria-label={'引用角色 '+connectionName} value={String(e.data?.role||slots[0]?.id||'reference')} onChange={event=>perform({...edit(),edges:edges.map(edge=>edge.id===e.id?{...edge,data:{...edge.data,role:event.target.value}}:edge) as CanvasGraph['edges']})}>{!!e.data?.role&&!slots.some(s=>s.id===e.data?.role)&&<option value={String(e.data.role)} disabled>角色不适用于当前技能，请重选</option>}{slots.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}<button aria-label={'剪断连线 '+connectionName} onClick={()=>perform({...edit(),edges:edges.filter(x=>x.id!==e.id) as CanvasGraph['edges']})}>剪断连线</button></div>;})}
     {active.data.mode!=='input'&&<>
      <button className="ca-canvas-run" disabled={busy||workflowBusy||autosave.conflict} onClick={()=>void run(true,[active.id])}><Play size={14}/>运行此节点</button>
      {directVideo&&onVideo&&<button type="button" disabled={busy||workflowBusy||autosave.conflict||!!review} onClick={()=>void openStandaloneVideo(active.id)}>转到视频制作</button>}
     </>}
     {active.data.mode!=='input'&&active.data.resultAssetIds?.map((assetId,i)=><a className="cc-deliver" href={'/api/commerce/assets/'+encodeURIComponent(assetId)+'?download=1'} download key={assetId}><Download size={14}/>下载结果 {i+1}</a>)}
     {active.data.resultText&&<button onClick={()=>void navigator.clipboard.writeText(active.data.resultText||'').then(()=>onNotice('已复制文本')).catch(()=>onNotice('无法访问剪贴板，请手动复制'))}>复制结果</button>}
     {active.data.kind==='image'&&active.data.status==='succeeded'&&active.data.resultJobId&&<ImageRevision key={active.data.resultJobId} jobId={active.data.resultJobId} onNotice={onNotice}/>}
     {active.data.kind==='video'&&(active.data.mode==='input'?active.data.assetIds?.[0]:active.data.resultAssetIds?.[0])&&<CanvasFrameTools key={id+':'+active.id+':'+(active.data.mode==='input'?active.data.assetIds?.[0]:active.data.resultAssetIds?.[0])} contextKey={id+':'+active.id} remainingSlots={Math.max(0,100-nodes.length)} appliedTaskIds={savedFrameTaskIds} revealGrid={taskId=>pointTo("grid:"+taskId)} gridNodeIds={nodes.filter(n=>n.id.startsWith('grid:')).map(n=>n.id)} assetId={(active.data.mode==='input'?active.data.assetIds?.[0]:active.data.resultAssetIds?.[0])!} onNotice={onNotice} uploadGrid={runtime.upload} onGrid={(asset,taskId,frames)=>applyGrid(asset,taskId,frames.length,active.id,(active.data.mode==='input'?active.data.assetIds?.[0]:active.data.resultAssetIds?.[0])!)} onFrames={(frames,taskId)=>applyExtractedFrames(frames,taskId,active.id,(active.data.mode==='input'?active.data.assetIds?.[0]:active.data.resultAssetIds?.[0])!)}/>}
     <button className="ca-danger" disabled={workflowBusy} onClick={deleteSelection}><Trash2 size={14}/>删除节点</button>
    </fieldset>:<p>点击节点编辑内容；Shift 多选后可成组或复制。</p>}
   </aside>
  </div>
 </div>;
}
