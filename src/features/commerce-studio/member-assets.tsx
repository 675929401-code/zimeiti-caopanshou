'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Upload,MessageSquare,ZoomIn,ZoomOut,Tag,ArrowDown,ArrowUp,Check,ChevronDown,Download,FileText,Folder,Image as ImageIcon,Layers,MoreHorizontal,Music,Pencil,Plus,Search,Trash2,UserRound,Video,X} from 'lucide-react';
import {api,type Runtime,type UIAsset} from '@/commerce/components/commerce-agent/runtime-ui';
import {CastCreateCard} from '@/commerce/components/commerce-agent/member-cast';
import {readOwnedMedia} from '@/commerce/components/commerce-agent/read-owned-media';
import {CharacterCreate,CharacterProfileDetail} from './character-create';
import {downloadSelection,selectedAssets,folderTransfer} from './member-asset-selection';
import './member-assets.css';
type Group={id:string;name:string;kind?:string;assetIds:string[]};
type Props={runtime:Runtime;onUse:(asset:UIAsset,target?:'image'|'video')=>void;manage:(roles:boolean)=>void;go:(path:string)=>void;roles:boolean;generated?:boolean;onNotice:(text:string)=>void};
const assetTime = new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
function formatAssetTime(value:number){
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? assetTime.format(date) : '';
}
const panelLabels:Record<string,string>={'batch-delete':'删除所选素材',preview:'素材预览',rename:'编辑素材','new-group':'新建资产库',delete:'删除素材','delete-group':'删除资产库',import:'导入链接',attach:'添加至文件夹'};
const filters=[['全部',Layers],['图片',ImageIcon],['视频',Video],['音频',Music],['文档',FileText],['角色',UserRound]] as const;
const assetSources=[['','全部来源'],['upload','我上传的'],['generated','AI生成的']] as const;
const tools=[['','全部工具'],['video','视频生成'],['image','图片生成'],['agent','Agent']] as const;
const origins=[['upload','我上传的',Upload],['image','图片创作',ImageIcon],['video','视频创作',Video],['agent','Agent',MessageSquare],['','全部资产',Folder]] as const;
function AssetSourceMenu({value,choose,byTool=false}:{value:string;choose:(v:string)=>void;byTool?:boolean}){
  const options:readonly (readonly [string,string])[]=byTool?tools:assetSources;
  const title=byTool?'生成工具':'素材来源';
  const el=useRef<HTMLDetailsElement>(null);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{const outside=(e:PointerEvent)=>{if(el.current?.open&&!el.current.contains(e.target as Node))el.current.open=false;};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[]);
  function close(){if(el.current){el.current.open=false;el.current.querySelector('summary')?.focus();}}
  return <details ref={el} onToggle={e=>setExpanded(e.currentTarget.open)} className="cs-source-menu" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))e.currentTarget.open=false;}} onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();close();return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();e.currentTarget.open=true;const options=Array.from(e.currentTarget.querySelectorAll('button'));const i=options.indexOf(document.activeElement as HTMLButtonElement);
    const index=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowUp'?(i<=0?options.length-1:i-1):(i+1)%options.length;options[index]?.focus();
  }}><summary role="button" aria-label={title} aria-haspopup="menu" aria-expanded={expanded}>{options.find(x=>x[0]===value)?.[1]}<ChevronDown size={14}/></summary><div role="menu" aria-label={'选择'+title}>{options.map(([key,label])=><button role="menuitemradio" aria-checked={key===value} key={key} onClick={()=>{choose(key);close();}}>{label}{key===value&&<Check size={14}/>}</button>)}</div></details>;
}
function mediaKind(a:UIAsset){if(a.type.startsWith('image/'))return '图片';if(a.type.startsWith('video/'))return '视频';if(a.type.startsWith('audio/'))return '音频';return '文档';}
function Media({asset,full=false}:{asset:UIAsset;full?:boolean}){
  const kind=mediaKind(asset);
  if(kind==='图片')return <img src={asset.url} alt={asset.name} loading="lazy"/>;
  if(kind==='视频')return <video src={asset.url} controls={full} muted={!full} preload="metadata"/>;
  if(kind==='音频')return full?<audio src={asset.url} controls/>:<Music size={32}/>;
  return <FileText size={32}/>;
}
export function MemberAssets({runtime,onUse,manage,roles,generated=false,go,onNotice}:Props){
  const [kind,setKind]=useState('全部'),[source,setSource]=useState(''),[query,search]=useState(''),[asc,ascending]=useState(false);
  const [groups,setGroups]=useState<Group[]>([]),[group,setGroup]=useState(''),[refresh,refreshGroups]=useState(0);
  const [rail,setRail]=useState(false);
  const [origin,setOrigin]=useState(generated?'':'upload');
  const types=generated?filters.slice(0,-1):filters;
  useEffect(()=>{
    const mq=window.matchMedia('(min-width: 820px)');
    const update=()=>setRail(mq.matches&&!generated);
    // Changing the asset scope clears selection. Resizing only changes layout.
    setIds([]);setBatch(false);
    update();mq.addEventListener('change',update);
    return ()=>mq.removeEventListener('change',update);
  },[generated]);
  const [batch,setBatch]=useState(false),[ids,setIds]=useState<string[]>([]),[panel,show]=useState(''),[name,rename]=useState(''),[selected,select]=useState<UIAsset|null>(null);
  const [folderTarget,setFolderTarget]=useState('');
  const [deleteProgress,setDeleteProgress]=useState(0);
  const [characterMethod,setCharacterMethod]=useState<'image'|'camera'|null>(null);
  const [zoom,setZoom]=useState(1);
  const previewArea=useRef<HTMLDivElement>(null);
  const lightbox=panel==='preview'&&selected?.type.startsWith('image/')&&selected.collection!=='roles';
  const [groupKind,setGroupKind]=useState('普通');
  const [importUrl,setUrl]=useState(''),[importKind,setImportKind]=useState('image'),[error,report]=useState(''),[busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
  const [loadError,setLoadError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setLoadError('');
    readOwnedMedia<{groups:Group[]}>('/api/commerce/v1/asset-groups',controller.signal)
      .then(d=>{if(!controller.signal.aborted)setGroups(d.groups);})
      .catch(e=>{if(!controller.signal.aborted)setLoadError(e.message);});
    return()=>controller.abort();
  },[refresh]);
  useEffect(()=>{if(!panel)return;const el=dialog.current!;el.showModal();if(panel==='new-group'||panel==='rename')el.querySelector<HTMLInputElement>('input')?.focus();return()=>el.close();},[panel]);
  useEffect(()=>{
    const el=previewArea.current;
    if(el)el.scrollTo((el.scrollWidth-el.clientWidth)/2,(el.scrollHeight-el.clientHeight)/2);
  },[zoom]);
  function close(){if(!lock.current){show('');select(null);report('');}}
  async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);report('');try{await action();}catch(e){report((e as Error).message);}finally{lock.current=false;setBusy(false);}}
  const current=groups.find(g=>g.id===group),filter=roles?'角色':kind;
  const byJob=new Map(runtime.jobs.map(j=>[j.id,j.input.kind]));
  const byOutput=new Map(runtime.jobs.flatMap(j=>(j.assetIds||[]).map(id=>[id,j.input.kind] as const)));
  function assetOrigin(a:UIAsset){
    const task=(a.jobId?byJob.get(a.jobId):undefined)||byOutput.get(a.id);
    if(task)return task;
    if(a.source==='upload')return 'upload';
    if(a.source!=='generated')return '';
    return a.type.startsWith('image/')?'image':a.type.startsWith('video/')?'video':'generated';
  }
  const chosen=generated||rail?origin:(roles?'':source);
  const typed=runtime.assets.filter(a=>filter==='全部'||(filter==='角色'?a.collection==='roles':filter===mediaKind(a)));
  const counts=new Map<string,number>([['',typed.length]]);
  for(const item of typed){
    const value=assetOrigin(item);
    if(value)counts.set(value,(counts.get(value)||0)+1);
  }
  const rows=typed.filter(a=>{
    if(current&&!current.assetIds.includes(a.id))return false;
    if(generated&&a.source!=='generated')return false;
    if(chosen&&(generated||rail?assetOrigin(a):a.source)!==chosen)return false;
    if(query.trim()&&!a.name.toLowerCase().includes(query.trim().toLowerCase()))return false;
    return true;
  }).sort((a,b)=>(asc?1:-1)*(a.createdAt-b.createdAt)||a.id.localeCompare(b.id));
  const selection=selectedAssets(rows,ids);
  const pendingBatch=useRef<AbortController|null>(null);
  useEffect(()=>()=>pendingBatch.current?.abort(),[]);
  const [confirmItems,setConfirmItems]=useState<UIAsset[]>([]);
  async function batchAction(action:'download'|'delete'){
    const controller=new AbortController();
    pendingBatch.current=controller;
    try{
      if(action==='download')return await downloadSelection(selection,controller.signal);
      const removed=new Set<string>();
      let held=0,failure='';
      setDeleteProgress(0);
      for(let i=0;i<confirmItems.length;i+=10){
        if(controller.signal.aborted)break;
        const selection=confirmItems.slice(i,i+10).map(({id,createdAt,sha256})=>({id,createdAt,sha256}));
        try{
          const result=await api<{removed:string[];deferred:string[];failed:{id:string;reason:string}[]}>('/api/commerce/assets',{selection},'DELETE');
          for(const id of [...result.removed,...result.deferred])removed.add(id);
          held+=result.deferred.length;
          if(result.failed.length)failure=result.failed[0].reason;
          setDeleteProgress(Math.min(i+10,confirmItems.length));
        }catch(error){failure=(error as Error).message;break;}
      }
      if(controller.signal.aborted)return;
      show('');setConfirmItems([]);setIds(values=>values.filter(id=>!removed.has(id)));
      if(removed.size===confirmItems.length)setBatch(false);
      refreshGroups(x=>x+1);await runtime.refresh();
      const summary='已移出 '+removed.size+' 项素材'+(held?'，其中 '+held+' 项待任务释放后删除文件':'');
      if(failure)throw Error(summary+'。'+failure);
      onNotice(summary);
    }finally{if(pendingBatch.current===controller)pendingBatch.current=null;}
  }
  function chooseFilter(value:string){setIds([]);setBatch(false);setKind(value==='角色'?'全部':value);if(value==='角色')setSource('');if(roles!==(value==='角色'))go('/assets'+(value==='角色'?'?tab=roles':''));}
  function openPanel(id:string,asset:UIAsset|null=null){if(id==='new-group')setGroupKind('普通');setZoom(1);report('');select(asset);rename(id==='rename'?asset?.name||'':'');show(id);}
  function changeGroup(value:string){setGroup(value);setIds([]);setBatch(false);setSource('');setOrigin('');search('');}
  function changeOrigin(value:string){changeGroup('');setOrigin(value);}
  function folderSection(face:boolean){
    const items=groups.filter(g=>(g.kind==='真人')===face);
    const label=face?'人脸库':'文件夹';
    return <section><h2>{label}<button aria-label={'新建'+label} onClick={()=>{openPanel('new-group');setGroupKind(face?'真人':'普通')}}><Plus size={12}/>新建</button></h2>
      {items.map(g=><button key={g.id} title={g.name} aria-pressed={g.id===group} onClick={()=>changeGroup(group===g.id?'':g.id)}><Folder size={15}/><span>{g.name}</span><small>{g.assetIds.length}</small></button>)}
      {!items.length&&<p>暂无{label}</p>}</section>;
  }
  async function submit(){
    if(panel==='batch-delete')return batchAction('delete');
    if(panel==='attach'){
      const request=folderTransfer(ids,selection,groups,folderTarget,name);
      const {group:destination}=await api<{group:Group}>(request.url,request.body);
      if(!destination?.assetIds||ids.some(id=>!destination.assetIds.includes(id)))throw Error('添加结果未确认，请刷新文件夹核对');
      setGroups(prev=>[destination,...prev.filter(g=>g.id!==destination.id)]);
      refreshGroups(v=>v+1);setBatch(false);setIds([]);show('');
      onNotice('已将 '+ids.length+' 项素材添加至「'+destination.name+'」');
      return;
    }
    if(panel==='new-group'){const result=await api<{group:Group}>('/api/commerce/v1/asset-groups',{name,kind:groupKind});changeGroup(result.group.id);refreshGroups(v=>v+1);}
    else if(panel==='rename'&&selected){await api('/api/commerce/asset-library',{ids:[selected.id],name},'PATCH');await runtime.refresh();}
    else if(panel==='delete'&&selected){await api('/api/commerce/assets',{id:selected.id},'DELETE');await runtime.refresh();}
    else if(panel==='delete-group'&&current){await api('/api/commerce/v1/asset-groups/'+current.id,null,'DELETE');changeGroup('');refreshGroups(v=>v+1);}
    else if(panel==='import'){await api('/api/commerce/assets/import',{url:importUrl,kind:importKind});await runtime.refresh();setUrl('');}
    show('');
  }
  const groupCard=(id:string,label:string,detail:string,add=false)=><button key={id} className="cs-asset-folder" aria-label={label} onClick={()=>{if(add){openPanel('new-group');return;}if(id==='generated'){go('/assets?tab=generated');}else changeGroup(group===id?'':id);}} aria-pressed={add||id==='generated'?undefined:group===id}><span className={'cs-folder-art'+(add?' cs-new-folder':'')}>{add?<Plus size={28} strokeWidth={1.5}/>:id!=='generated'&&<Folder size={25}/>}</span><strong>{id==='generated'&&<b aria-hidden="true">AI</b>}{label}</strong><small>{detail}</small></button>;
  return <main className="cs-member-assets" data-rail={rail||undefined} data-generated={generated||undefined}>
    {rail&&<aside className="cs-asset-rail" aria-label="资产导航"><h1>我的资产</h1><nav aria-label="按来源选择"><h2>来源</h2>
      {origins.map(([value,title,Icon])=><button key={value} aria-pressed={!group&&origin===value} onClick={()=>changeOrigin(value)}><Icon size={16}/>{title}{(!roles||value==='agent')&&<small>{counts.get(value)||0}</small>}</button>)}
    </nav>{folderSection(false)}{folderSection(true)}</aside>}
    {generated&&<button className="cs-asset-back" onClick={()=>go('/assets')}><ArrowLeft size={15}/>我的资产库</button>}
    <header>{!rail&&<h1>{generated?'生成结果':'我的资产'}</h1>}<details className="cs-assets-more"><summary aria-label="更多资产操作"><MoreHorizontal size={18}/></summary><div>
    {rail&&<button onClick={()=>go('/assets?tab=generated')}>生成结果</button>}
    <button onClick={()=>manage(roles)}>素材选择与文件夹管理</button><button onClick={()=>openPanel('import')}>导入链接</button><button onClick={()=>{void runtime.refresh();refreshGroups(v=>v+1);}}>刷新</button>
    {['works','recent','favorites'].map((t,i)=><button key={t} onClick={()=>go('/assets?tab='+t)}>{['作品','最近','收藏'][i]}</button>)}{current&&<button onClick={()=>openPanel('delete-group')}>删除当前资产库</button>}</div></details></header>
    {!rail&&!generated&&<div className="cs-asset-folders">{groupCard('new','新建资产库','',true)}{groupCard('generated','生成结果','图片 / 视频 / 音频')}{groups.map(g=>groupCard(g.id,g.name,(g.kind&&g.kind!=='普通'?g.kind+' · ':'')+g.assetIds.length+' 个素材'))}</div>}
    <div className="cs-asset-toolbar" data-roles={roles}><nav role="tablist" aria-label="素材类型">{types.map(([label,Icon],i)=><button role="tab" key={label} aria-selected={filter===label} tabIndex={filter===label?0:-1} onKeyDown={e=>{
        const next=e.key==='Home'?0:e.key==='End'?types.length-1:e.key==='ArrowRight'?(i+1)%types.length:e.key==='ArrowLeft'?(i+types.length-1)%types.length:-1;
        if(next<0)return;e.preventDefault();e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();chooseFilter(types[next][0]);
      }} onClick={()=>chooseFilter(label)}><Icon size={14}/>{label}</button>)}</nav>
      {!generated&&!rail&&!roles&&<AssetSourceMenu value={source} choose={v=>{setSource(v);setIds([]);}}/>}
      <label><Search size={15}/><input type="search" placeholder={generated?'搜索素材':rail&&roles?'搜索角色名称':'关键词搜索'} aria-label="关键词搜索" value={query} onChange={e=>{search(e.target.value);setIds([]);}}/></label>
      {generated&&<AssetSourceMenu byTool value={origin} choose={changeOrigin}/>}
      <button aria-pressed={batch} onClick={()=>{setBatch(!batch);setIds([]);}}><Check size={15}/>{batch?'退出批量操作':'批量操作'}</button><button onClick={()=>ascending(!asc)} aria-label={'按创建时间'+(asc?'降序':'升序')}>{asc?<ArrowUp size={14}/>:<ArrowDown size={14}/>}{asc?'升序':'降序'}</button></div>
    {current&&<button className="cs-asset-crumb" onClick={()=>changeGroup('')}>{current.name} <X size={13}/></button>}
    {batch&&selection.length>0&&<div className="cs-assets-batch" role="toolbar" aria-label="已选素材操作">
      <span role="status"><b>{selection.length}</b> 已选择资产</span>
      <button disabled={busy} onClick={()=>setIds(selection.length===rows.length?[]:rows.map(a=>a.id))}>{selection.length===rows.length?'取消全选':'全选'}</button>
      <button disabled={busy} onClick={()=>{setFolderTarget(groups.length?'':'new');openPanel('attach');}}><Folder size={14}/>添加至文件夹</button>
      <button disabled={busy} onClick={()=>void run(()=>batchAction('download'))}><Download size={14}/>{busy?'处理中…':'批量下载'}</button>
      <button disabled={busy} className="cs-batch-delete" onClick={()=>{setDeleteProgress(0);setConfirmItems(selection);openPanel('batch-delete');}}><Trash2 size={14}/>删除</button>
      <button disabled={busy} aria-label="取消选择" onClick={()=>setIds([])}><X size={15}/></button>
    </div>}
    <input ref={input} type="file" multiple hidden accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav" onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';void run(async()=>{const added:string[]=[];for(const file of files){const a=await runtime.upload(file);added.push(a.id);if(current)await api('/api/commerce/v1/asset-groups/'+current.id+'/attach-assets',{assetIds:[a.id]});}if(current)refreshGroups(v=>v+1);if(added.length)onNotice('素材已保存');});}}/>
    {loadError&&!panel&&<p role="alert">{loadError} <button onClick={()=>refreshGroups(v=>v+1)}>重新读取</button></p>}
    {error&&!panel&&<p role="alert">{error} <button onClick={()=>report('')}>关闭</button></p>}
    <section className="cs-media-grid" data-personal-roles={roles||undefined} aria-label="资产列表" role="tabpanel">
      {!generated&&!batch&&(!rail||!origin||origin==="upload"||roles)&&(roles?<CastCreateCard onCreate={setCharacterMethod} disabled={busy}/>:<article className="cs-role-entry"><button className="cs-asset-add" disabled={busy} onClick={()=>input.current?.click()}><Plus size={26}/>添加</button><div className="cs-asset-details"><strong>添加资产</strong><small><span>本地上传</span><span>—</span></small></div></article>)}
      {rows.map(a=><article key={a.id}><button className="cs-asset-preview" aria-label={(batch?'选择：':'预览：')+a.name} aria-pressed={batch?ids.includes(a.id):undefined} onClick={()=>batch?setIds(curr=>curr.includes(a.id)?curr.filter(i=>i!==a.id):[...curr,a.id]):openPanel('preview',a)}><Media asset={a}/>{batch&&<i className="cs-asset-check" aria-hidden="true">{ids.includes(a.id)&&<Check size={14}/>}</i>}<span>{a.collection==='roles'?'角色':mediaKind(a)}</span></button>
        <div className="cs-asset-details">
          <div className="cs-asset-caption"><strong title={a.name}>{a.name}</strong>{!batch&&<div className="cs-asset-actions"><button aria-label={'编辑 '+a.name} onClick={()=>openPanel('rename',a)}><Pencil size={14}/></button><a href={a.url+'?download=1'} title="下载"><Download size={14}/></a><button aria-label={'删除 '+a.name} onClick={()=>openPanel('delete',a)}><Trash2 size={14}/></button></div>}</div>
          <small><span>{generated?(tools.find(([key])=>key&&key===assetOrigin(a))?.[1]||'生成结果'):a.source==='generated'?'生成结果':'上传素材'}</span><time dateTime={Number.isFinite(a.createdAt)?new Date(a.createdAt).toISOString():undefined}>{formatAssetTime(a.createdAt)}</time></small>
        </div></article>)}</section>
    {!rows.length&&!loadError&&runtime.ready&&(!roles||!!query||batch)&&<p className="cs-assets-empty" role="status">{query.trim()?'未找到匹配的素材':batch?'暂无可选择的素材':'暂无素材'}{query&&<button onClick={()=>{search('');setIds([]);}}>清空搜索</button>}</p>}
        {characterMethod&&<CharacterCreate method={characterMethod} runtime={runtime} close={()=>setCharacterMethod(null)} saved={()=>{setCharacterMethod(null);onNotice('角色参考已保存');}}/>}
    {panel&&<dialog ref={dialog} className={'cs-asset-dialog'+(lightbox?' cs-asset-zoom':'')} onCancel={e=>{e.preventDefault();close();}} aria-label={panelLabels[panel]}>
      {lightbox&&selected?<div className="cs-asset-zoom-tools" role="toolbar" aria-label="预览操作">
        <button type="button" aria-label="缩小" disabled={zoom<=1} onClick={()=>setZoom(zoom-.25)}><ZoomOut size={17}/></button>
        <button type="button" aria-label="放大" disabled={zoom>=3} onClick={()=>setZoom(zoom+.25)}><ZoomIn size={17}/></button>
        <a aria-label="下载" href={selected.url+'?download=1'} download><Download size={17}/></a>
        <button type="button" aria-label="关闭" onClick={close}><X size={17}/></button>
      </div>:<header><h2>{panel==='batch-delete'?'删除所选素材':panel==='preview'?selected?.name:panel==='delete'?'删除素材':panel==='delete-group'?'删除资产库':panel==='attach'?'添加至文件夹':panel==='new-group'?'新建资产库':panel==='rename'?'编辑素材':'导入链接'}</h2><button aria-label="关闭" onClick={close} disabled={busy}><X size={17}/></button></header>}
      {panel==='preview'&&selected?<>{lightbox?<div className="cs-zoom-area" ref={previewArea} onClick={e=>{if(e.target===e.currentTarget)close();}}>
        <img alt={selected.name} src={selected.url} style={{width:zoom*100+'%',height:zoom*100+'%'}} onDoubleClick={()=>setZoom(zoom===1?2:1)}/>
      </div>:<Media asset={selected} full/>}{selected.collection==='roles'&&<CharacterProfileDetail id={selected.id}/>}<footer>{!lightbox&&<a href={selected.url+'?download=1'}>下载</a>}{selected.type.startsWith('image/')&&<button onClick={()=>{show('');onUse(selected,'image');}}>用于图片</button>}{/^(image|video|audio)\//.test(selected.type)&&<button onClick={()=>{show('');onUse(selected,'video');}}>用于视频</button>}</footer></>:panel==='attach'?<form onSubmit={e=>{e.preventDefault();void run(submit);}}>
        <label>选择目标文件夹
          <select aria-label="选择目标文件夹" value={folderTarget} disabled={busy} onChange={e=>{setFolderTarget(e.target.value);report('');}}>
            <option disabled value="">请选择文件夹</option>
            {groups.map(g=><option key={g.id} value={g.id}>{g.name}{g.kind==='真人'?'（人脸库）':''}</option>)}
            <option value="new">＋ 新建文件夹</option>
          </select>
        </label>
        {folderTarget==='new'&&<label>文件夹名称<input required disabled={busy} value={name} maxLength={60} onChange={e=>rename(e.target.value)}/></label>}
        <p>已选择 {ids.length} 项素材</p>
        <footer><button type="button" disabled={busy} onClick={close}>取消</button>
          <button type="submit" disabled={busy||!folderTarget||!ids.length||folderTarget==='new'&&!name.trim()}>{busy?'正在添加…':'添加'}</button></footer>
      </form>:<form onSubmit={e=>{e.preventDefault();void run(submit);}}>
      {(panel==='new-group'||panel==='rename')&&<label>{panel==='new-group'?<span><Tag size={13}/><em aria-hidden="true">*</em>资产库名称</span>:'名称'}<input autoFocus required placeholder={panel==='new-group'?'例如：品牌虚拟人像 / 主播授权库':undefined} value={name} maxLength={panel==='rename'?80:60} onChange={e=>rename(e.target.value)}/></label>}
      {panel==='new-group'&&<fieldset className="cs-asset-types"><legend><Folder size={13}/><em aria-hidden="true">*</em>资产库类型 <small>单选</small></legend><div className="cs-type-choices">{['普通','虚拟人','真人'].map(value=><label key={value}><input type="radio" name="assetGroupType" checked={groupKind===value} onChange={()=>setGroupKind(value)}/>{value==='普通'?<Folder size={14}/>:<UserRound size={14}/>}{value}{groupKind===value&&<Check size={15}/>}</label>)}</div></fieldset>}
      {panel==='import'&&<><select aria-label="导入素材类型" value={importKind} onChange={e=>setImportKind(e.target.value)}><option value="image">图片</option><option value="video">视频</option><option value="audio">音频</option></select><input required type="url" aria-label="公开 HTTPS 素材地址" placeholder="公开 HTTPS 素材地址" value={importUrl} onChange={e=>setUrl(e.target.value)}/></>}
      {panel==='batch-delete'&&<><p>确认删除以下 {confirmItems.length} 项私人素材？删除后无法恢复。正在使用的素材会先移出列表，任务释放后清理文件。</p>{busy&&<p role="status">已处理 {deleteProgress} / {confirmItems.length}</p>}<ul>{confirmItems.map(item=><li key={item.id}>{item.name}</li>)}</ul></>}
      {(panel==='delete'||panel==='delete-group')&&<p>确认删除「{selected?.name||current?.name}」？</p>}<footer><button type="button" onClick={close} disabled={busy}>取消</button><button disabled={busy||((panel==='new-group'||panel==='rename')&&!name.trim())}>{panel==='batch-delete'?'确认删除 '+confirmItems.length+' 项':panel.startsWith('delete')?'删除':panel==='new-group'?'创建资产库':'保存'}</button></footer></form>}{error&&<p role="alert">{error}</p>}</dialog>}</main>;
}
