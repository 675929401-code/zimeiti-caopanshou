"use client";

import { useEffect, useRef, useState, type ReactNode, type MutableRefObject } from "react";
import { ArrowLeft, ArrowRight, Eye, GripVertical, LayoutGrid, List, MoreHorizontal, PawPrint, Pencil, Plus, RotateCcw, Settings2, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TrackFlowEditor } from "./square-track-flow-editor";
import { buildSquareCatalog, reconcileTrackFlow, projectSquareLayout, sectionKey, type SquareLayout, type SquareTab } from "@/lib/square-agent-catalog";
import { allSections, findSection, layoutError, moveItem, unassignedIds, type LayoutDirectory } from "@/lib/square-layout";
import { layoutTabs, references, members, sectionName, isCollection, placementOptions, moveCards, reorderCards } from "@/lib/square-arrangement";
import { notifySquareLayout, squareLayoutEvent } from "../use-square-layout";
import styles from "./square-layout-editor.module.css";

type Lane = "tabs"|"tracks";
type NameTask = {type:Lane;key?:string;value:string};
const endpoint="/api/admin/square-layout";
const same=(left:unknown,right:unknown)=>JSON.stringify(left)===JSON.stringify(right);
const uid=()=>"sq-"+crypto.randomUUID().slice(0,12);
const searchable=(s:string)=>s.normalize("NFKC").replace(/\s/g,"").toLowerCase();
const fail=(e:unknown)=>e instanceof Error?e.message:"请求未完成，请重新读取。";

async function readDirectory(token:string) {
  const response=await fetch(endpoint,{headers:{Authorization:"Bearer "+token},cache:"no-store"});
  const data=await response.json();
  if(!response.ok || !data.layout || !Array.isArray(data.cards))throw new Error(data.error||"广场读取失败，请重试。");
  return data as LayoutDirectory;
}

export type SquareCommand={id?:string;tab?:string};
type Row = {id:string;name:string;avatar:string;fallback:string;label:string;description:string;inactive:boolean;selectable:boolean};
type Placement={ids:string[];scope:string;to:string;before:string};
type DragData={kind:"cards";ids:string[];scope:string}|{kind:"group";key:string;lane:string};
type Hit={kind:"category";path:string;owner:SquareTab;lane:string;id:string}|{kind:"order";id:string;after:boolean}|null;
type ListTools={
  dragging:(id:string)=>React.HTMLAttributes<HTMLElement>;
  adjust:(id:string)=>void;
  check:(id:string)=>ReactNode;
  checkAll:ReactNode;
  grip:(id:string)=>ReactNode;
};
type Props={
  token:string; allowed:boolean;unlocked:boolean;onUnlock:()=>void;dirtyRef:MutableRefObject<boolean>;
  directoryKey:string;command?:SquareCommand;onLayout:(layout:SquareLayout|undefined)=>void;
  rows:Row[];all:Row[];selected:string[];onSelection:(ids:string[])=>void;
  active:string;onFilter:(scope:string)=>void;onClearFilters:()=>void;
  search:ReactNode;status:ReactNode;modelTools:ReactNode;renderList:(tools:ListTools)=>ReactNode;
};
const imageFor=(row:Row,size:number)=><img src={row.avatar} alt="" draggable={false} width={size} height={size}
  loading="lazy" decoding="async" onError={e=>{const img=e.currentTarget;if(!img.dataset.fallback){img.dataset.fallback="1";img.src=row.fallback}}}/>;

export default function SquareLayoutEditor(props:Props) {
  const {token,allowed,unlocked,onUnlock,dirtyRef,directoryKey,command,onLayout,rows,all,selected,onSelection,active}=props;
  const [source,setSource]=useState<LayoutDirectory>();
  const [draft,setDraft]=useState<SquareLayout>();
  const [history,setHistory]=useState<SquareLayout[]>([]);
  const [editingFlow,setEditingFlow]=useState(false);
  const [preview,setPreview]=useState(false);
  const [view,setView]=useState<"rows"|"icons">("icons");
  const [form,setForm]=useState<NameTask>();
  const [manage,setManage]=useState(false);
  const [move,setMove]=useState<Placement>();
  const [formError,setFormError]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [candidateIds,setCandidateIds]=useState<string[]>([]);
  const [query,setQuery]=useState("");
  const [picker,setPicker]=useState(false);
  const [origin,setOrigin]=useState("");
  const shell=useRef<HTMLDivElement>(null);
  const handled=useRef<SquareCommand|undefined>(undefined);
  const writing=useRef(false);
  const cancelGesture=useRef<(()=>void)|null>(null);
  const ignoreClick=useRef(false);
  const ghost=useRef<HTMLDivElement>(null);
  const [dragging,setDragging]=useState<DragData|null>(null);
  const [hover,setHover]=useState("");
  const dirty=!!source&&!!draft&&!same(draft,source.layout);
  const canEdit=allowed&&!busy&&!!draft;
  const cards=new Map(source?.cards.map(c=>[c.id,c]));
  const meta=new Map(all.map(row=>[row.id,row]));
  const tabs=draft?layoutTabs(draft):[];
  const key=active;
  const tab=tabs.find(t=>t.key===key);
  const section=tab?.sections[0];
  const scope=section?sectionKey(key,section.key):active;
  const inTrack=!!tab&&!!draft?.tracks.includes(tab);
  const pending=draft?unassignedIds(draft):[];
  const checked=selected.filter(id=>cards.has(id));
  const available=rows.filter(row=>row.selectable&&(key==="internal"||cards.has(row.id))).map(row=>row.id);
  const allChecked=available.length>0&&available.every(id=>selected.includes(id));
  const targets=tabs;
  const sections=targets.flatMap(t=>t.sections.map(s=>({path:sectionKey(t.key,s.key),tab:t,group:s})));
  const storageKey="admin.square.display";
  useEffect(()=>{try{if(localStorage.getItem(storageKey)==="rows")setView("rows")}catch{}},[]);
  function switchView(mode:typeof view){
    setView(mode);try{localStorage.setItem(storageKey,mode)}catch{}
  }
  function visit(next:string){
    props.onFilter(next);setHover("");
    requestAnimationFrame(()=>shell.current?.scrollIntoView({block:"start",behavior:"instant"}));
  }
  function closeDialog(){setForm(undefined);setMove(undefined);setManage(false);setPreview(false);setPicker(false);setFormError("");setQuery("")}
  function showInfo(info:string){setError("");setMessage(info)}
  const latest=useRef({dirty,source,draft,busy:busy||editingFlow});
  useEffect(()=>{latest.current={dirty,source,draft,busy:busy||editingFlow}},[dirty,source,draft,busy,editingFlow]);
  useEffect(()=>{onLayout(draft)},[onLayout,draft]);
  useEffect(()=>{
    let disposed=false;
    let generation=0;
    async function sync(){
      if(latest.current.busy)return;
      const ticket=++generation;
      try {
        const data=await readDirectory(token);
        const state=latest.current;
        if(disposed||ticket!==generation||state.busy||data.revision<(state.source?.revision??0))return;
        if(state.dirty&&state.draft){
          if(data.revision!==state.source?.revision){
            setError("已有其他管理员保存了新版本。你的草稿仍在，重新读取前请先核对。");return;
          }
          if(!same(state.source.cards,data.cards)){
            const ids=new Set(data.cards.map(c=>c.id));
            setSource(data);setDraft(projectSquareLayout(state.draft,ids,true));
            setHistory(prev=>prev.map(d=>projectSquareLayout(d,ids,true)));
            setMessage("已同步卡片列表，未保存的分类调整已保留。");
          }
        }else if(!same(data,state.source))install(data);
      }catch(e){if(!disposed&&ticket===generation)setError(fail(e))}
    }
    const changed=(event:StorageEvent)=>{if(event.key===squareLayoutEvent)void sync()};
    const focus=()=>{if(!document.hidden)void sync()};
    void sync();
    window.addEventListener("storage",changed);
    window.addEventListener("focus",focus);
    return ()=>{disposed=true;window.removeEventListener("storage",changed);window.removeEventListener("focus",focus)};
  },[token,directoryKey]);
  useEffect(()=>{
    if(!command?.id||!draft||busy||command===handled.current||!allowed||!draft.order.includes(command.id))return;
    handled.current=command;
    const suggested=tabs.find(t=>t.key===command.tab);
    const to=command.tab&&findSection(draft,command.tab)?command.tab:
      suggested?.sections.length===1?sectionKey(suggested.key,suggested.sections[0].key):"";
    openMove([command.id],"all",to);
  },[command,draft,busy,allowed]);
  useEffect(()=>{
    if(message){const timer=window.setTimeout(()=>setMessage(""),4800);return()=>window.clearTimeout(timer)}
  },[message,draft]);
  useEffect(()=>()=>cancelGesture.current?.(),[draft,active,canEdit,view]);
  useEffect(()=>{
    dirtyRef.current=dirty||busy||editingFlow;
    const warn=(e:BeforeUnloadEvent)=>{if(dirty||busy||editingFlow){e.preventDefault();e.returnValue=""}};
    window.addEventListener("beforeunload",warn);
    return ()=>{dirtyRef.current=false;window.removeEventListener("beforeunload",warn)};
  },[dirty,dirtyRef,busy,editingFlow]);
  function install(data:LayoutDirectory){
    setSource(data);setDraft(data.layout);setHistory([]);setError("");
  }
  async function load(){
    if(busy || (dirty&&!window.confirm("重新读取会放弃本次编排草稿，继续吗？")))return;
    setBusy(true);setError("");setMessage("");
    try {install(await readDirectory(token))}catch(e){setError(fail(e))}finally{setBusy(false)}
  }
  function change(edit:(d:SquareLayout)=>void){
    if(!draft||!canEdit)return;
    const next=structuredClone(draft);
    edit(next);
    next.tracks.forEach(reconcileTrackFlow);
    if(same(next,draft))return;
    // Publish the next filter list in the same render as selecting a newly created group.
    onLayout(next);
    setHistory(prev=>[...prev.slice(-39),draft]);setDraft(next);
    setMessage("");setError("");
  }
  function undo(){
    if(!history.length || !canEdit)return;
    const prev=history[history.length-1];
    setDraft(prev);setHistory(history.slice(0,-1));setMessage("");setError("");
    if(!layoutTabs(prev).some(t=>t.key===key)&&!["all","internal","pending"].includes(key))visit("all");
  }
  async function save(){
    if(!source||!draft||!allowed||writing.current||!dirty||busy)return;
    if(!unlocked){onUnlock();return}
    const problem=layoutError(draft,new Set(cards.keys()));
    if(problem){setError(problem);if(unassignedIds(draft).length){props.onClearFilters();visit("pending")}return}
    const original=[...source.layout.tabs,...source.layout.tracks];
    const updated=[...draft.tabs,...draft.tracks];
    const touched=updated.filter(t=>!same(t,original.find(x=>x.key===t.key))).map(t=>t.label);
    const removed=original.filter(t=>!updated.some(x=>x.key===t.key)).map(t=>t.label);
    const changes=[!same(source.layout.order,draft.order)?"全部助手顺序已调整":"",
      touched.length?"调整了 "+touched.join("、"):"", removed.length?"移除了 "+removed.join("、"):""].filter(Boolean).join("\n");
    const before=allSections(source.layout).reduce((sum,s)=>sum+s.ids.length,0);
    const after=allSections(draft).reduce((sum,s)=>sum+s.ids.length,0);
    if(!window.confirm("确认保存并应用到当前站点？\n"+changes+"\n"+draft.tabs.length+" 个栏目，"+draft.tracks.length+" 个赛道，"+before+" → "+after+" 个展示位置。\n不会修改会员授权、智能体内容和收藏。"))return;
    setBusy(true);writing.current=true;setError("");setMessage("");
    try {
      let recordError="";
      try {
        const r=await fetch(endpoint,{method:"PUT",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
          body:JSON.stringify({expectedRevision:source.revision,layout:draft})});
        const result=await r.json();
        if(!r.ok){setError(result.error||"保存失败，草稿已保留。");return}
        if(result.revision!==source.revision+1)recordError="保存版本不一致。";
      }catch {recordError="保存回执未收到。"}
      const fresh=await readDirectory(token);
      if(fresh.revision!==source.revision+1||!same(fresh.layout,draft)){
        setError(recordError+"回读未匹配，保留草稿，请先核对当前版本。");return;
      }
      install(fresh);notifySquareLayout(fresh.revision);
      try {
        const response=await fetch("/api/square-layout",{cache:"no-store",signal:AbortSignal.timeout(10000),headers:{Authorization:"Bearer "+token}});
        const view=await response.json();
        if(!response.ok||view.revision!==fresh.revision||!view.layout||!Array.isArray(view.layout.order))throw Error();
        const visible=new Set<string>(view.layout.order);
        if(!same(view.layout,projectSquareLayout(fresh.layout,visible)) ||
          fresh.cards.some(c=>c.active&&!c.preview&&!visible.has(c.id)))throw Error();
        setMessage("已保存并生效 · 版本 "+fresh.revision+" · 已核对当前账号的前台分类和顺序");
      }catch{
        setError("后台已保存版本 "+fresh.revision+"，当前账号的前台布局暂未核对一致。请刷新广场检查，无需重复保存。");
      }
    }catch{setError("保存结果暂未确认，请核对当前版本，避免重复提交。")}
    finally{writing.current=false;setBusy(false)}
  }
  function beginName(type:NameTask["type"],item?:{key:string;label:string}){
    closeDialog();setForm({type,key:item?.key,value:item?.label??""});setCandidateIds(checked);setOrigin("");
  }
  function submitName(){
    if(!canEdit||!form||!draft)return;
    const value=form.value.trim();
    if(!value||value.length>20||/[<>]/.test(value)||tabs.some(x=>x.key!==form.key&&x.label.toLowerCase()===value.toLowerCase())||
      ["全部","全部助手","我的收藏","内部工具","待归类","全部行业"].includes(value)){
      setFormError("名称请用 1 至 20 个字，不能重复或使用系统名称。");return;
    }
    const id=form.key??uid();
    change(d=>{
      if(form.key){
        const item=d[form.type].find(t=>t.key===id)!;
        item.label=value;item.sections[0].label=value;
      }else{
        d[form.type].push({key:id,label:value,sections:[{key:"main",label:value,ids:[]}]});
        moveCards(d,candidateIds,scope,sectionKey(id,"main"));
      }
    });
    if(form.key){
      if(tabs.find(t=>t.key===form.key)?.label!==value){
        props.onClearFilters();
        setMessage("已改名为「"+value+"」，保存后前台同步。");
      }
    }else{
      props.onClearFilters();onSelection([]);visit(id);
      setMessage("已新建「"+value+"」"+(candidateIds.length?(form.type==="tracks"?"，加入 "+candidateIds.length+" 张，原分类保留":"，移入 "+candidateIds.length+" 张"):"")+"。保存后生效。");
    }
    closeDialog();
  }
  function removeTab(){
    if(!tab||!draft||!canEdit)return;
    const lane=inTrack?"tracks":"tabs";
    if(!inTrack&&draft.tabs.length===1){setFormError("至少保留一个常规分类。");return}
    if(!window.confirm("删除「"+tab.label+"」？"+(inTrack?"原分类和其他赛道都会保留。":"其中的卡片将进入待归类，赛道不受影响。")))return;
    change(d=>{d[lane]=d[lane].filter(t=>t.key!==key)});
    closeDialog();visit("all");
  }
  function openMove(ids:string[],from:string,to=""){
    if(!draft||!canEdit||!ids.length)return;
    const unique=ids.filter(id=>cards.has(id));
    if(!unique.length)return;
    closeDialog();
    const regular=unique.length===1?references(draft,unique[0]).find(p=>!isCollection(draft,p)):undefined;
    setMove({ids:unique,scope:from==="all"&&regular?regular:from,to,before:""});
  }
  function applyPlacement(p:Placement){
    if(!draft||!canEdit||!p.to||!findSection(draft,p.to))return;
    const info=placementOptions(draft,p.ids,p.to);
    if(info.existing===p.ids.length&&p.scope!==p.to){
      if(move)setFormError("目标内已有这些卡片，无需重复加入。");
      else showInfo("目标内已有这些卡片，原有位置未改动。");
      return;
    }
    const next=structuredClone(draft);
    const result=moveCards(next,p.ids,p.scope,p.to,p.before);
    if(same(next,draft)){closeDialog();showInfo("当前位置未变化。");return}
    change(d=>Object.assign(d,next));
    const reorder=p.scope===p.to&&info.existing===p.ids.length;
    const count=reorder?p.ids.length:result.added;
    showInfo(count+" 张已"+(reorder?"调整位置":info.track?"加入":"移至")+"「"+sectionName(draft,p.to)+"」"+
      (result.kept?"，原位置已保留":"")+(result.skipped?"，跳过 "+result.skipped+" 张重复卡片":"")+"。");
    if(picker)props.onClearFilters();
    closeDialog();onSelection([]);
  }
  function removeHere(ids:string[],from:string){
    if(!draft||!isCollection(draft,from)||!findSection(draft,from))return;
    change(d=>{const g=findSection(d,from)!;g.ids=g.ids.filter(id=>!ids.includes(id))});
    onSelection([]);closeDialog();showInfo("已从「"+sectionName(draft,from)+"」移出，其他位置不受影响。");
  }
  function shiftGroup(lane:string,source:string,target:string){
    if(source===target)return;
    change(d=>{
      const list=lane==="tabs"||lane==="tracks"?d[lane]:undefined;
      if(list)moveItem<{key:string}>(list,list.findIndex(t=>t.key===source),list.findIndex(t=>t.key===target));
    });
  }
  function dropAt(entry:DragData,hit:Hit){
    if(!canEdit||!draft||!hit)return;
    if(hit.kind==="order"){
      if(entry.kind!=="cards")return;
      const next=structuredClone(draft);
      if(!reorderCards(next,entry.ids,entry.scope,hit.id,hit.after)){
        showInfo("请在同一分类或赛道内排序。");return;
      }
      change(d=>Object.assign(d,next));onSelection([]);return;
    }
    const {owner,lane,id}=hit;
    if(entry.kind==="group"){if(entry.lane===lane)shiftGroup(lane,entry.key,id);return}
    const to=sectionKey(owner.key,owner.sections[0].key);
    if(to===entry.scope&&placementOptions(draft,entry.ids,to).existing===entry.ids.length){
      showInfo("这些卡片已在这里。拖到其他卡片上可排序。");return;
    }
    applyPlacement({ids:entry.ids,scope:entry.scope,to,before:""});
  }
  // Capture keeps the gesture alive across the sticky toolbar. Hit-test the pointer
  // itself, since a captured pointer's event target stays on the original card.
  function hitAt(e:PointerEvent,entry:DragData):Hit {
    const element=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-square-target],[data-square-card]");
    if(!element||!shell.current?.contains(element))return null;
    const path=element.dataset.squareTarget;
    if(path){
      const [tabKey,partKey]=path.split("::");
      const owner=tabs.find(t=>t.key===tabKey);
      if(!owner)return null;
      const lane=partKey?owner.key:draft?.tabs.includes(owner)?"tabs":"tracks";
      if(entry.kind==="group"&&entry.lane!==lane)return null;
      return {kind:"category",path,owner,lane,id:partKey??tabKey};
    }
    const id=element.dataset.squareCard;
    if(!id||!cards.has(id)||entry.kind!=="cards"||entry.ids.includes(id))return null;
    const r=element.getBoundingClientRect();
    const after=view==="icons"?e.clientX>=r.left+r.width/2:e.clientY>=r.top+r.height/2;
    return {kind:"order",id,after};
  }
  function startPointer(event:React.PointerEvent<HTMLElement>,entry:DragData){
    if(!canEdit||event.button!==0||!event.isPrimary||cancelGesture.current)return;
    const el=event.currentTarget;
    const target=event.target as Element;
    if(entry.kind==="cards"&&target.closest("input,button,select,textarea,a,summary,label,[contenteditable]"))return;
    if(event.pointerType==="touch"&&!target.closest("[data-square-handle]"))return;
    const {pointerId,clientX,clientY}=event;
    let started=false;
    const moved=(e:PointerEvent)=>{
      if(e.pointerId!==pointerId)return;
      if(!started){
        if(Math.hypot(e.clientX-clientX,e.clientY-clientY)<6)return;
        started=true;
        if(el.isConnected&&!el.hasPointerCapture(pointerId)){
          try{el.setPointerCapture(pointerId)}catch{/* Window listeners also cover uncaptured pointers. */}
        }
        setDragging(entry);
      }
      if(e.cancelable)e.preventDefault();
      if(ghost.current)ghost.current.style.transform="translate3d("+(e.clientX+13)+"px,"+(e.clientY+14)+"px,0)";
      const hit=hitAt(e,entry);
      if(hit?.kind==="category"){
        setHover(hit.path);
      }else{
        setHover(hit?(hit.after?"after:":"before:")+hit.id:"");
      }
    };
    function cancel(){
      cancelGesture.current=null;
      window.removeEventListener("pointermove",moved,true);
      window.removeEventListener("pointerup",released,true);
      window.removeEventListener("pointercancel",cancel,true);
      window.removeEventListener("blur",cancel);
      window.removeEventListener("keydown",keyDown,true);
      if(el.hasPointerCapture(pointerId))el.releasePointerCapture(pointerId);
      if(started){
        ignoreClick.current=true;
        window.setTimeout(()=>{ignoreClick.current=false},0);
        setDragging(null);setHover("");
      }
    }
    function keyDown(e:KeyboardEvent){if(e.key==="Escape")cancel()}
    function released(e:PointerEvent){
      if(e.pointerId!==pointerId)return;
      const hit=started?hitAt(e,entry):null;
      cancel();
      if(hit)dropAt(entry,hit);
    }
    cancelGesture.current=cancel;
    window.addEventListener("pointermove",moved,true);
    window.addEventListener("pointerup",released,true);
    window.addEventListener("pointercancel",cancel,true);
    window.addEventListener("blur",cancel);
    window.addEventListener("keydown",keyDown,true);
  }
  function destinationProps(id:string,lane:string,path:string){
    return {
      draggable:false,"data-movable":canEdit,"data-square-target":path,"data-over":hover===path,
      onPointerDown:(e:React.PointerEvent<HTMLElement>)=>startPointer(e,{kind:"group",key:id,lane}),
    };
  }
  function rowProps(id:string){
    const movable=canEdit&&cards.has(id);
    const moving=dragging?.kind==="cards"&&dragging.ids.includes(id);
    const side=hover==="before:"+id?"before":hover==="after:"+id?"after":"";
    return {
      draggable:false,"data-movable":movable,"data-square-card":id,"data-checked":selected.includes(id),"data-moving":!!moving,"data-insert":side,
      onPointerDown:(e:React.PointerEvent<HTMLElement>)=>{
        if(movable)startPointer(e,{kind:"cards",ids:checked.includes(id)?checked:[id],scope});
      },
    };
  }
  function toggle(id:string){onSelection(selected.includes(id)?selected.filter(k=>k!==id):[...selected,id])}
  const checkAll=allowed?<input type="checkbox" aria-label="全选当前筛选结果" data-testid="agent-batch-model-select-all" checked={allChecked}
    ref={el=>{if(el)el.indeterminate=!allChecked&&available.some(id=>selected.includes(id))}}
    disabled={!available.length||busy} onChange={()=>onSelection(allChecked?selected.filter(id=>!available.includes(id)):[...new Set([...selected,...available])])}/>:null;
  function checkbox(id:string){
    const row=meta.get(id);
    return allowed&&row?.selectable?<input type="checkbox" aria-label={"选择 "+row.name} data-testid={"agent-batch-model-select-"+id}
      disabled={busy} checked={selected.includes(id)} onChange={()=>toggle(id)} onClick={e=>e.stopPropagation()}/>:null;
  }
  const grip=(id:string)=>canEdit&&cards.has(id)?<GripVertical data-square-handle="" className={styles.grip} size={16} aria-hidden="true"/>:null;
  const adjust=(id:string)=>openMove([id],scope);
  const internal=all.filter(a=>!cards.has(a.id)&&a.label==="内部工具");
  const newType=form?.type==="tracks"?"赛道":"分类";
  const subMode=!!form&&!form.key||picker;
  const currentIds=new Set(picker?section?.ids:[]);
  const addingTrack=picker?inTrack:form?.type==="tracks";
  const pool=(subMode&&draft?draft.order.filter(id=>{
    const row=meta.get(id);
    return row&&
      (!origin||references(draft,id).some(path=>path.split("::")[0]===origin))&&
      searchable([row.name,cards.get(id)?.original,row.label,row.description].join(" ")).includes(searchable(query));
  }):[]);
  const availablePool=pool.filter(id=>!currentIds.has(id));
  const orderedPool=picker?[...availablePool,...pool.filter(id=>currentIds.has(id))]:availablePool;
  const moveOptions=move&&draft?placementOptions(draft,move.ids,move.to):undefined;
  const dest=move&&draft?findSection(draft,move.to):undefined;
  const catalog=preview&&draft?buildSquareCatalog(Array.from(cards.values()).filter(c=>c.active).map(c=>({id:c.id,categoryKey:"task:文案创作"})),draft):undefined;
  const previewTab=[...(catalog?.categories??[]),...(catalog?.tracks??[])].find(t=>t.key===key);
  const previewSections=previewTab?.sections??[];
  const dialogOpen=!!form||!!move||manage||preview||picker;
  const hasSelection=selected.length>0;
  const hidden=selected.filter(id=>!rows.some(row=>row.id===id)).length;
  function tabButton(t:SquareTab,lane:Lane){
    return <button type="button" key={t.key} {...destinationProps(t.key,lane,t.key)}
      aria-pressed={key===t.key} onClick={()=>visit(key===t.key?"all":t.key)}
      title={lane==="tracks"?"拖入后保留原分类":"点击筛选，拖入卡片可归类"}>
      {lane==="tracks"&&<PawPrint size={15} aria-hidden="true"/>}{t.label}<span>{members(t).length}</span>
    </button>
  }
  function nameActions(){
    if(!tab||!draft||!canEdit)return null;
    const lane=inTrack?"tracks":"tabs";
    const collection=draft[lane];
    const name=inTrack?"赛道":"分类";
    const index=collection.indexOf(tab);
    return <div className={styles.setting}>
      <div><strong>{name}</strong>{tab.label}</div>
      <div className={styles.actions}>
        <button type="button" disabled={index<=0} onClick={()=>shiftGroup(lane,tab.key,collection[index-1].key)}><ArrowLeft size={14}/>前移</button>
        <button type="button" disabled={index>=collection.length-1} onClick={()=>shiftGroup(lane,tab.key,collection[index+1].key)}>后移<ArrowRight size={14}/></button>
        <button type="button" onClick={()=>beginName(lane,tab)}>重命名{name}</button>
        <button type="button" className={styles.danger} disabled={!inTrack&&collection.length===1} onClick={removeTab}>删除{name}</button>
      </div>
    </div>;
  }
  function openPicker(){
    if(!section)return;
    closeDialog();setOrigin("");setCandidateIds(checked.filter(id=>!section.ids.includes(id)));setPicker(true);
  }
  const previewList=(ids:string[])=>ids.filter(id=>cards.get(id)?.active).map(id=><div key={id}>{meta.get(id)&&imageFor(meta.get(id)!,34)}{cards.get(id)?.name}</div>);
  return <div className={styles.workspace} ref={shell} onClickCapture={e=>{
      if(ignoreClick.current){e.preventDefault();e.stopPropagation()}
    }}>
    <div ref={ghost} aria-hidden="true" hidden={!dragging} className={styles.ghost}>
      {dragging?.kind==="cards"?(dragging.ids.length===1?cards.get(dragging.ids[0])?.name:dragging.ids.length+" 张智能体"):"调整顺序"}
    </div>
    <div className={styles.dock} data-dragging={!!dragging}>
      <div className={styles.top}>
        <div className={styles.controls}>
          {props.search}{props.status}
          <div className={styles.switcher} role="group" aria-label="智能体展示方式">
            <button type="button" aria-pressed={view==="icons"} onClick={()=>switchView("icons")}><LayoutGrid size={15}/>图标</button>
            <button type="button" aria-pressed={view==="rows"} onClick={()=>switchView("rows")}><List size={16}/>列表</button>
          </div>
        </div>
        <div className={styles.actions}>
          {dirty&&<span className={styles.pending}>未保存</span>}
          {allowed&&<button type="button" onClick={undo} disabled={!history.length||!canEdit}><Undo2 size={15}/>撤销</button>}
          <button type="button" disabled={!draft||busy} onClick={()=>setPreview(true)}><Eye size={15}/>预览</button>
          <button type="button" disabled={!draft||busy} title="分类设置和版本恢复" aria-label="分类与版本设置" onClick={()=>setManage(true)}><Settings2 size={16}/></button>
          {allowed&&<button type="button" disabled={!dirty||busy} className={styles.primary} onClick={()=>void save()}>
            {busy?"正在核对…":dirty&&!unlocked?"验证后保存":"保存并生效"}</button>}
        </div>
      </div>
      <nav className={styles.nav} aria-label="广场分类筛选">
        <div className={styles.band}>
          <strong>分类</strong>
          <button type="button" aria-pressed={active==="all"} onClick={()=>visit("all")}>全部<span>{all.length}</span></button>
          {!!pending.length&&<button type="button" aria-pressed={active==="pending"} onClick={()=>visit("pending")}>待归类<span>{pending.length}</span></button>}
          {draft?.tabs.map(t=>tabButton(t,"tabs"))}
          {!!internal.length&&<button type="button" aria-pressed={active==="internal"} onClick={()=>visit("internal")}>内部工具<span>{internal.length}</span></button>}
          {canEdit&&<button type="button" className={styles.create} onClick={()=>beginName("tabs")}><Plus size={15}/>新建分类</button>}
        </div>
        <div className={styles.band}>
          <strong>赛道</strong>
          {draft?.tracks.map(t=>tabButton(t,"tracks"))}
          {canEdit&&<button type="button" className={styles.create} onClick={()=>beginName("tracks")}><Plus size={15}/>新建赛道</button>}

        </div>
      </nav>
      {!draft&&!error&&<p role="status" className={styles.info}>正在读取广场分类…</p>}
      {error&&<div className={styles.problem} role="alert">{error} <button type="button" onClick={()=>void load()}>重新读取</button></div>}
      {hasSelection?<div className={styles.selection}>
        <strong>已选 {selected.length} 张</strong>{!!hidden&&<small>含当前未显示的 {hidden} 张</small>}
        {canEdit&&checked.length===selected.length&&<>
          <button type="button" className={styles.primary} onClick={()=>openMove(checked,scope)}>移到分类 / 加入赛道</button>
          {inTrack&&section&&checked.every(id=>section.ids.includes(id))&&<button type="button" onClick={()=>removeHere(checked,scope)}>移出赛道</button>}
        </>}
        {checked.length<selected.length&&key!=="internal"&&<small>含内部工具，取消勾选后可归类</small>}
        {props.modelTools}
        <button type="button" className={styles.link} onClick={()=>onSelection([])}>取消选择</button>
      </div>:null}
      <div className={styles.hint}>
        {view==="icons"&&allowed&&<label>{checkAll}{active==="all"&&internal.length?"全选业务卡":"全选"}</label>}
          <span>{rows.length} 张</span>
          {tab&&canEdit&&<div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={openPicker}><Plus size={15}/>添加已有智能体</button>
            {inTrack&&<button type="button" onClick={()=>setEditingFlow(true)}><List size={15}/>制作流程</button>}
            <button type="button" onClick={()=>beginName(inTrack?"tracks":"tabs",tab)}><Pencil size={14}/>改名</button>
            <button type="button" onClick={()=>setManage(true)}><MoreHorizontal size={15}/>管理</button>
          </div>}
        {dragging?.kind==="cards"?<b>正在拖动 {dragging.ids.length} 张 · 放到上方分类或赛道，也可拖到卡片之间排序</b>
          :message?<b role="status">{message}</b>:canEdit&&key!=="internal"&&<span>拖到分类会移出原分类，拖到赛道会保留原分类。</span>}
      </div>
    </div>
    {view==="icons"&&rows.length>0?<div className={styles.grid} aria-label="智能体图标">
      {rows.map(row=><div key={row.id} className={styles.tile} {...rowProps(row.id)}
        onClick={e=>{if(row.selectable&&allowed&&!(e.target as HTMLElement).closest("button,input,label"))toggle(row.id)}}>
        <div className={styles.tileTools}>{checkbox(row.id)}{grip(row.id)}</div>
        {imageFor(row,56)}
        <strong title={row.description}>{row.name}</strong>
        <small title={row.label}>{row.inactive?"停用 · ":""}{row.label}</small>
        {canEdit&&cards.has(row.id)&&<button type="button" className={styles.tiny} aria-label={"调整分类 "+row.name} title="调整分类" onClick={()=>adjust(row.id)}><MoreHorizontal size={18}/></button>}
      </div>)}
    </div>:props.renderList({dragging:rowProps,adjust,check:checkbox,checkAll,grip})}
    {!rows.length&&draft&&<div className={styles.empty}>
      {canEdit&&tab&&section&&<button type="button" onClick={openPicker}>从全部智能体添加</button>}
      <button type="button" onClick={()=>{props.onClearFilters();visit("all")}}>查看全部智能体</button>
    </div>}
    {editingFlow&&tab&&inTrack&&canEdit&&<TrackFlowEditor key={tab.key} tab={tab} cards={cards}
      cancel={()=>setEditingFlow(false)} apply={flow=>{
        change(d=>{d.tracks.find(t=>t.key===tab.key)!.flow=flow});
        setEditingFlow(false);
        showInfo("制作流程已加入草稿，点击「保存并生效」同步到广场。");
      }}/>}
    <Dialog open={dialogOpen} onOpenChange={v=>{if(!v)closeDialog()}}>
      <DialogContent className={styles.modal+" !max-w-[min(620px,94vw)]"}>
        <DialogTitle>{form?(form.key?"重命名":"新建")+newType:move?move.ids.length===1?cards.get(move.ids[0])?.name:"调整 "+move.ids.length+" 张卡片":picker?"添加到「"+sectionName(draft!,scope)+"」":preview?"广场预览":"分类与版本设置"}</DialogTitle>
        <DialogDescription>
          {form?.key?"保存后前台同步使用新名称。":subMode?addingTrack?"加入赛道只增加展示入口，原分类和其他赛道不变。":"选中的智能体将自动移出原分类，已加入的赛道不变。":move?"选择分类或赛道，保存后前台生效。":preview?"仅列出启用的卡片，会员可见范围沿用现有权限。":"拖动上方分类或赛道可以排序。删除分类不会删除智能体。"}
        </DialogDescription>
        {form&&<input autoFocus onFocus={e=>{if(form.key)e.target.select()}} aria-label={newType+"名称"} placeholder={"输入"+newType+"名称"} maxLength={20} value={form.value}
          onChange={e=>{setForm({...form,value:e.target.value});setFormError("")}}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();submitName()}}}/>}
        {subMode&&draft&&<>
          <div className={styles.actions}>
            <input type="search" aria-label="搜索可加入的智能体" placeholder="搜索名称、分类或说明" value={query} onChange={e=>setQuery(e.target.value)}/>
            <select aria-label="筛选来源分类" value={origin} onChange={e=>setOrigin(e.target.value)}>
              <option value="">全部来源</option>
              {tabs.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          <div className={styles.between}>
            <label><input type="checkbox" disabled={!availablePool.length} checked={!!availablePool.length&&availablePool.every(id=>candidateIds.includes(id))}
              onChange={e=>setCandidateIds(e.target.checked?[...new Set([...candidateIds,...availablePool])]:candidateIds.filter(id=>!availablePool.includes(id)))}/>全选可添加的 {availablePool.length} 张</label>
            {candidateIds.length?<button type="button" className={styles.link} onClick={()=>setCandidateIds([])}>清空已选 {candidateIds.length} 张</button>
              :<small>共 {pool.length} 张{picker?" · 已在此处 "+(pool.length-availablePool.length)+" 张":""}</small>}
          </div>
          <div className={styles.candidates}>{orderedPool.map(id=>{
            const row=meta.get(id)!;
                const already=currentIds.has(id);
                return <label key={id} title={row.description}><input type="checkbox" aria-label={"加入 "+row.name} disabled={already} checked={already||candidateIds.includes(id)}
                  onChange={e=>setCandidateIds(e.target.checked?[...candidateIds,id]:candidateIds.filter(k=>k!==id))}/>
                  {imageFor(row,32)}<span>{row.name}<small>{already?"已在当前"+(addingTrack?"赛道":"分类"):row.label}</small></span></label>;
              })}{!pool.length&&<p>没有匹配的智能体</p>}</div>
        </>}
        {move&&draft&&moveOptions&&<>
          {move.ids.length===1&&<p>当前归属　{meta.get(move.ids[0])?.label}</p>}
          <label>目标分类或赛道<select autoFocus aria-label="目标分类或赛道" value={move.to} onChange={e=>{
            setMove({...move,to:e.target.value,before:""});setFormError("");
          }}>
            <option value="">选择分类或赛道</option>
            {(["tabs","tracks"] as const).map(lane=><optgroup key={lane} label={lane==="tabs"?"常规分类":"独立赛道"}>
              {sections.filter(s=>draft[lane].includes(s.tab)).map(s=><option key={s.path} value={s.path}>{sectionName(draft,s.path)}</option>)}
            </optgroup>)}
          </select></label>
          {dest&&<label>放置位置<select aria-label="放置位置" value={move.before} onChange={e=>setMove({...move,before:e.target.value})}>
            <option value="">放到最后</option>
            {dest.ids.filter(id=>!move.ids.includes(id)).map((id,i)=><option key={id} value={id}>第 {i+1} 位 · {cards.get(id)?.name} 前</option>)}
          </select></label>}
          {dest&&move.scope!==move.to&&<p>{moveOptions.track?"保留原分类和其他赛道。":"自动移出原分类，已加入的赛道不变。"}</p>}
          {moveOptions.existing>0&&move.scope!==move.to&&<p>已在此处的 {moveOptions.existing} 张会自动跳过。</p>}
        </>}
        {manage&&<>
          {nameActions()}
          <div className={styles.actions}>
            <button type="button" disabled={busy} onClick={()=>{closeDialog();void load()}}>重新读取</button>
            {dirty&&<button type="button" onClick={()=>{if(source&&window.confirm("放弃全部未保存的广场调整？")){install(source);closeDialog();visit("all");setMessage("")}}}>放弃草稿</button>}
            {allowed&&<button type="button" disabled={!source?.previous||!canEdit} onClick={()=>{
              if(source?.previous&&window.confirm("将上一版载入草稿？保存后才会生效。")){
                change(d=>Object.assign(d,structuredClone(source.previous)));closeDialog();visit("all");
              }
            }}><RotateCcw size={14}/>恢复上一版</button>}
          </div>
        </>}
        {preview&&draft&&<div className={styles.preview}>
          {previewTab?.flow?.enabled&&<p>{previewTab.flow.steps.map(s=>s.title).join(" → ")}</p>}
          {tab?previewSections.map(s=><section key={s.key}><strong>{tab.label}</strong>{previewList(s.ids)}</section>):
            <section><strong>全部助手</strong>{previewList(draft.order)}</section>}
          {tab&&!previewSections.length&&<p>此分类暂无可展示卡片。</p>}
        </div>}
        {formError&&<p className={styles.problem} role="alert">{formError}</p>}
        {!manage&&!preview&&<div className={styles.footer}>
          {move&&draft&&isCollection(draft,move.scope)&&move.ids.every(id=>findSection(draft,move.scope)?.ids.includes(id))&&<button type="button" className={styles.danger} onClick={()=>removeHere(move.ids,move.scope)}>移出赛道</button>}
          <button type="button" onClick={closeDialog}>取消</button>
          {form&&<button type="button" className={styles.primary} disabled={!form.value.trim()||!canEdit||tabs.some(t=>t.key===form.key&&t.label===form.value.trim())} onClick={submitName}>
            {form.key?"确认改名":candidateIds.length?(addingTrack?"新建并加入 ":"新建并移入 ")+candidateIds.length+" 张":"确认新建"}</button>}
          {picker&&<button type="button" className={styles.primary} disabled={!candidateIds.length||!canEdit} onClick={()=>applyPlacement({ids:candidateIds,scope:"all",to:scope,before:""})}>{addingTrack?"加入赛道":"移入分类"} {candidateIds.length} 张</button>}
          {move&&moveOptions&&<button type="button" className={styles.primary} disabled={!dest||!canEdit||move.scope!==move.to&&moveOptions.existing===move.ids.length}
            onClick={()=>applyPlacement(move)}>
            {!dest?"确认放置":move.scope===move.to&&moveOptions.existing===move.ids.length?"调整位置":moveOptions.track?"加入赛道":"移到分类"}
          </button>}
        </div>}
      </DialogContent>
    </Dialog>
  </div>;
}
