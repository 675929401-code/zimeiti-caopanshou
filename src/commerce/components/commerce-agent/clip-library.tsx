'use client';
import {useEffect,useState,type ReactNode} from 'react';
import type {UIAsset} from './runtime-ui';
import {readOwnedMedia} from './read-owned-media';

type Folder={id:string;name:string;kind?:string};
type Page={folders:Folder[];groups?:Folder[];assets:UIAsset[];nextOffset:number|null};

export function clipLibraryUrl(scope:string,offset:number){
 const query=new URLSearchParams({collection:'assets',kinds:'video',navigation:'1',limit:'60',offset:String(offset)});
 if(scope==='agent')query.set('source','agent');
 else if(scope.startsWith('group:'))query.set('groupId',scope.slice(6));
 else if(scope.startsWith('folder:'))query.set('folder',scope.slice(7));
 else if(scope)throw Error('请选择有效的素材库');
 return '/api/commerce/asset-library?'+query;
}
export function clipFolders(data:Pick<Page,'folders'|'groups'>){
 return [...data.folders.map(f=>({id:'folder:'+f.id,name:f.name})),
  ...(data.groups||[]).filter(f=>f.kind!=='真人').map(f=>({id:'group:'+f.id,name:f.name}))];
}
export function clipVideos(local:UIAsset[],remote:UIAsset[],scope:string){
 // A scoped page is authoritative. Never include the open clip just because it is being edited.
 const items=new Map<string,UIAsset>();
 for(const a of scope?remote:[...local,...remote]){
  if(a.type.startsWith('video/')&&!items.has(a.id))items.set(a.id,a);
 }
 return [...items.values()];
}

export function ClipLibrary({assets,locked,upload,children}:{
 assets:UIAsset[];locked:boolean;upload:ReactNode;children:(asset:UIAsset)=>ReactNode;
}){
 const [scope,setScope]=useState(''),[offset,setOffset]=useState(0),[retry,setRetry]=useState(0);
 const [folders,setFolders]=useState<Folder[]>([]),[remote,setRemote]=useState<UIAsset[]>([]);
 const [next,setNext]=useState<number|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{
  if(locked)return;
  const controller=new AbortController();
  setLoading(true);setError('');
  void readOwnedMedia<Page>(clipLibraryUrl(scope,offset),controller.signal).then(page=>{
   if(controller.signal.aborted)return;
   setFolders(clipFolders(page));
   setRemote(previous=>offset?[...previous,...page.assets]:page.assets);
   setNext(page.nextOffset);
  }).catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[scope,offset,retry,locked]);
 const videos=clipVideos(assets,remote,scope);
 return <section className="cs-clip-library">
  <h3>素材库<select aria-label="选择剪辑素材库" disabled={locked} value={scope}
   onChange={e=>{setScope(e.target.value);setOffset(0);setRemote([]);setNext(null);setError('');setLoading(true);}}>
   <option value="">所有库</option><option value="agent">Agent</option>
   {folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
  </select></h3>
  <div>{upload}{videos.map(children)}</div>
  {loading?<p role="status">正在读取素材…</p>:error?<p role="alert">{error} <button type="button" onClick={()=>setRetry(n=>n+1)}>重试</button></p>
   :!videos.length?<p role="status">当前库暂无视频</p>
   :next!==null&&<button type="button" onClick={()=>setOffset(next)}>加载更多</button>}
 </section>;
}
