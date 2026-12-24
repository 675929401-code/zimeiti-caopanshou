'use client';
import {useEffect,useRef,useState} from 'react';
import {canvasLocalVersions,checkpointCanvas,acknowledgeCanvas,retireRevertedCheckpoint,canvasBody as bodyOf,canvasDraftKey,type CanvasDraft,type LocalCanvasDraft as LocalDraft} from './canvas-local-drafts';
export {canvasDraftKey};export type {CanvasDraft};
const channelName='commerce-canvas-revisions-v1';
// Notifications carry no draft data. Always verify the signed-in owner's
// version at the server before changing a document's status.
export function announceCanvasChange(owner:string,id:string,sender?:string){
 try{const bus=new BroadcastChannel(channelName);bus.postMessage({owner,id,sender});bus.close();}catch{/* Focus and pageshow also revalidate. */}
}
export function useCanvasAutosave(value:CanvasDraft,opened:boolean,ownerId:string){
 const [status,setStatus]=useState(''),[conflict,setConflict]=useState(false),revisions=useRef(new Map<string,number>()),queue=useRef(Promise.resolve()),saved=useRef(new Map<string,string>()),blocked=useRef(new Set<string>()),current=useRef(value.id),latest=useRef(value),owner=useRef(ownerId),open=useRef(opened);
 const [missing,setMissing]=useState(false);
 const [uncertain,setUncertain]=useState(false);
 const pendingSaves=useRef(new Map<string,symbol>());
 const client=useRef(crypto.randomUUID()),sessionOwner=useRef(ownerId),adopted=useRef(new Map<string,{key:string;raw:string}>());sessionOwner.current=ownerId;
 current.current=value.id;latest.current=value;if(!opened||!owner.current)owner.current=ownerId;open.current=opened;
 function readLocal(id:string):LocalDraft|null{if(!owner.current)return null;try{const rows=canvasLocalVersions(localStorage,owner.current,id);return rows.find(row=>row.key===canvasDraftKey(owner.current,id)+':'+client.current)||rows[0]||null;}catch{return null;}}
 function persistLocal(draft:CanvasDraft){
   const account=owner.current,id=draft.id;
   if(!account||account!==sessionOwner.current||!id)return;
   const serialized=JSON.stringify(bodyOf(draft)),revision=revisions.current.get(id)||0;
   if(saved.current.get(id)===serialized&&!pendingSaves.current.has(id)){
     if(!blocked.current.has(id)&&current.current===id&&JSON.stringify(bodyOf(latest.current))===serialized){
       try{retireRevertedCheckpoint(localStorage,account,client.current,id,revision);}
       catch{setStatus('本机草稿暂时无法核对，请保留当前页面');}
     }
     return;
   }
   const previous=readLocal(id);
   try{checkpointCanvas(localStorage,account,client.current,blocked.current.has(id)?previous?.baseRevision??-1:revision,draft);}
   catch{setStatus('本机草稿空间不足，请保存或导出当前画布');}
 }
 function accept(draft:CanvasDraft){setMissing(false);setUncertain(false);revisions.current.set(draft.id,draft.revision||0);if(draft.updatedAt)saved.current.set(draft.id,JSON.stringify(bodyOf(draft)));else saved.current.delete(draft.id);setConflict(blocked.current.has(draft.id));setStatus(draft.updatedAt?'已保存':'等待同步本机草稿');}
 function restore(draft:CanvasDraft):CanvasDraft{
   accept(draft);let local=readLocal(draft.id);
   if(!local&&draft.updatedAt&&owner.current){try{const legacy=JSON.parse(localStorage.getItem('commerce-canvas-draft:'+draft.id)||'null');if(legacy?.value?.id===draft.id&&legacy.at>(draft.updatedAt||0)){local={ownerId:owner.current,baseRevision:-1,at:legacy.at,value:legacy.value};localStorage.setItem(canvasDraftKey(owner.current,draft.id),JSON.stringify(local));}}catch{}}
   if(!local)return draft;const versions=canvasLocalVersions(localStorage,owner.current,draft.id);
   const differentVersions=versions.filter(item=>JSON.stringify(bodyOf(item.value))!==JSON.stringify(bodyOf(draft)));if(!differentVersions.length){acknowledgeCanvas(localStorage,owner.current,client.current,draft,draft.revision||0);return draft;}
   if(JSON.stringify(bodyOf(local.value))===JSON.stringify(bodyOf(draft)))local=differentVersions[0];const selected=versions.find(item=>JSON.stringify(bodyOf(item.value))===JSON.stringify(bodyOf(local!.value)));if(selected)adopted.current.set(draft.id,{key:selected.key,raw:selected.raw});
   if(local.baseRevision!==(draft.revision||0)||new Set(differentVersions.map(item=>JSON.stringify(bodyOf(item.value)))).size>1){blocked.current.add(draft.id);setConflict(true);setStatus('本机与服务器或其他页面存在不同修改，已分别保留');}
   else{blocked.current.delete(draft.id);setConflict(false);setStatus('已恢复本机未同步修改');}
   return {...local.value,revision:draft.revision};
 }
 // A separate copy is not a new server revision of the original. Only retire
 // this exact local checkpoint; leave other tabs and newer edits untouched.
 function acknowledgeCopy(source:CanvasDraft){
   const id=source.id,account=owner.current;
   if(!account||sessionOwner.current!==account||current.current!==id||!blocked.current.has(id))return;
   const serialized=JSON.stringify(bodyOf(source));
   if(JSON.stringify(bodyOf(latest.current))!==serialized)return;
   try{
     const selected=adopted.current.get(id),mine=canvasDraftKey(account,id)+':'+client.current;
     for(const item of canvasLocalVersions(localStorage,account,id)){
       if(item.key!==mine&&(item.key!==selected?.key||item.raw!==selected.raw))continue;
       if(JSON.stringify(bodyOf(item.value))===serialized&&localStorage.getItem(item.key)===item.raw)localStorage.removeItem(item.key);
     }
     adopted.current.delete(id);blocked.current.delete(id);
   }catch{/* Retain local recovery if browser storage is unavailable. */}
 }
 function discard(server:CanvasDraft){localStorage.removeItem(canvasDraftKey(owner.current,server.id)+':'+client.current);const selected=adopted.current.get(server.id);if(selected&&localStorage.getItem(selected.key)===selected.raw)localStorage.removeItem(selected.key);localStorage.removeItem('commerce-canvas-draft:'+server.id);adopted.current.delete(server.id);blocked.current.delete(server.id);setConflict(false);accept(server);}
 function save(draft:CanvasDraft=latest.current):Promise<CanvasDraft>{
   const body=bodyOf(draft),serialized=JSON.stringify(body),savedOwner=owner.current;persistLocal(draft);
   // An undo while the previous move is in flight needs its own follow-up save.
   const ticket=Symbol();pendingSaves.current.set(draft.id,ticket);
   const work=queue.current.catch(()=>{}).then(async()=>{
     if(!savedOwner||owner.current!==savedOwner||sessionOwner.current!==savedOwner)throw Error('画布账号已变化，请重新打开当前账号的画布');
     if(blocked.current.has(draft.id))throw Error('本机与服务器画布有冲突，请先导出本机修改或选择服务器版本');
     if(saved.current.get(draft.id)===serialized){
       const revision=revisions.current.get(draft.id)||0;
       const response=await fetch('/api/commerce/canvases?id='+encodeURIComponent(draft.id),{cache:'no-store'});
       if(!response.ok)throw Error('暂时无法核对画布，请稍后重试或导出本机稿');
       const data=await response.json();
       if(data.ownerId!==savedOwner||sessionOwner.current!==savedOwner)throw Error('画布账号已变化，请重新打开');
       if(!data.canvas||data.canvas.revision!==revision){
         blocked.current.add(draft.id);
         if(current.current===draft.id){setConflict(true);setMissing(!data.canvas);}
         throw Error(data.canvas?'画布已在别处更新，请选择保留方式':'原画布已不在当前账号中，当前页面内容仍保留');
       }
       if(current.current===draft.id){setStatus('已保存');setUncertain(false);}
       return {...draft,revision};
     }
     if(current.current===draft.id)setStatus('保存中…');
     const response=await fetch('/api/commerce/canvases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,ownerId:savedOwner,expectedRevision:revisions.current.get(draft.id)||0})});
     const data=await response.json();if(!response.ok){if(response.status===409){blocked.current.add(draft.id);if(current.current===draft.id)setConflict(true);}throw Error(data.error||'画布保存失败');}
     const result=data.canvas as CanvasDraft;if(owner.current!==savedOwner||sessionOwner.current!==savedOwner)throw Error('画布保存期间账号已变化，请重新打开画布');revisions.current.set(draft.id,result.revision||0);saved.current.set(draft.id,serialized);
     acknowledgeCanvas(localStorage,savedOwner,client.current,draft,result.revision||0);
     announceCanvasChange(savedOwner,draft.id,client.current);
     if(current.current===draft.id){setUncertain(false);setStatus('已自动保存');}return result;
   }).finally(()=>{if(pendingSaves.current.get(draft.id)===ticket)pendingSaves.current.delete(draft.id);});
   queue.current=work.then(()=>{},error=>{if(current.current===draft.id)setStatus((error as Error).message);throw error;});queue.current.catch(()=>{});return work;
 }
 const serialized=JSON.stringify(bodyOf(value));
 useEffect(()=>{
   if(!opened||!ownerId||!value.id)return;
   if(saved.current.get(value.id)===serialized&&!pendingSaves.current.has(value.id)){
     persistLocal(value);
     if(!blocked.current.has(value.id))setStatus(s=>s==='待保存'?'已保存':s);
     return;
   }
   if(blocked.current.has(value.id)){persistLocal(value);return;}
   setStatus('待保存');persistLocal(value);
   const timer=setTimeout(()=>void save(JSON.parse(serialized)).catch(()=>{}),700);
   return()=>clearTimeout(timer);
 },[opened,ownerId,serialized]);
 useEffect(()=>{
   if(!opened||!ownerId||!value.id)return;
   const id=value.id;
   let gone=false,checking:AbortController|undefined,bus:BroadcastChannel|undefined;
   const verify=async()=>{
     const revision=revisions.current.get(id)||0;
     if(gone||!revision||sessionOwner.current!==ownerId||current.current!==id)return;
     checking?.abort();
     const request=new AbortController();checking=request;
     const obsolete=()=>gone||request.signal.aborted||current.current!==id||sessionOwner.current!==ownerId||revisions.current.get(id)!==revision;
     try{
       const response=await fetch('/api/commerce/canvases?id='+encodeURIComponent(id),{cache:'no-store',signal:request.signal});
       if(!response.ok)throw Error();
       const data=await response.json();
       if(obsolete())return;
       if(data.ownerId!==ownerId)throw Error();
       setUncertain(false);
       if(data.canvas&&data.canvas.revision===revision)return;
       blocked.current.add(id);setMissing(!data.canvas);setConflict(true);
       setStatus(data.canvas?'其他页面已更新':'原画布已不可用');
     }catch{if(!obsolete())setUncertain(true);}
   };
   const wake=()=>{if(!document.hidden)void verify();};
   try{
     bus=new BroadcastChannel(channelName);
     bus.onmessage=({data})=>{if(data?.owner===ownerId&&data.id===id&&data.sender!==client.current)void verify();};
   }catch{/* Older browsers recheck on focus. */}
   window.addEventListener('focus',wake);window.addEventListener('pageshow',wake);document.addEventListener('visibilitychange',wake);
   setConflict(blocked.current.has(id));setMissing(false);setUncertain(false);
   if(revisions.current.get(id))void verify();
   return ()=>{gone=true;checking?.abort();bus?.close();window.removeEventListener('focus',wake);window.removeEventListener('pageshow',wake);document.removeEventListener('visibilitychange',wake);};
 },[opened,ownerId,value.id]);
 useEffect(()=>{const checkpoint=()=>{if(open.current)persistLocal(latest.current);};window.addEventListener('pagehide',checkpoint);return()=>{checkpoint();window.removeEventListener('pagehide',checkpoint);};},[]);
 return {status:uncertain&&!conflict?'暂时无法核对保存状态':status,conflict,missing,save,accept,restore,discard,acknowledgeCopy,localSnapshots:()=>canvasLocalVersions(localStorage,owner.current,current.current).map(({value,baseRevision,at})=>({value,baseRevision,at}))};
}
