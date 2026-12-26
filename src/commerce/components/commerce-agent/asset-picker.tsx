'use client';
import {useEffect,useRef,useState} from 'react';
import {MessageSquare,ImageIcon,Folder,Check,FolderPlus,LoaderCircle,Mic,Minus,Music,Plus,Search,Square,Upload,Video,X} from 'lucide-react';
import {api,type Runtime,type UIAsset} from './runtime-ui';
import type {MaterialSlot} from './catalog';
import {duplicateImage,imageDigest,selectionError,type SelectionAsset,type SelectionLimits} from './material-selection';
import {openDirectorSelection,soundSelectionUsage,soundSelectionNumber,visiblePageSelection,type AttachedFile,type ExistingChoice} from './director-picker-selection';
import './asset-picker.css';
import {SharedVoiceLibrary} from './shared-voice-library';
import {MemberCast,CastCreateCard,type Portrait} from './member-cast';
import {characterGroups,characterVoiceHelp,characterVoiceLimits} from '../../shared/character-profile';
import {readOwnedMedia} from './read-owned-media';
type Collection='assets'|'roles'|'faces';
type Folder={id:string;name:string};
type LibraryItem=UIAsset & {characterVoice?:UIAsset;voiceUnavailable?:boolean};
type AssetGroup=Folder & {kind?:string};
type LibraryData={groups?:AssetGroup[];originCounts?:Record<string,number>;assets:LibraryItem[];folders:Folder[];total:number;nextOffset:number|null};
const accept='image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/webm';
// Only read metadata for visible sounds, and allow at most one audition at a time.
function LibraryAudio({asset}:{asset:UIAsset}){
  const media=useRef<HTMLAudioElement>(null);
  const [duration,setDuration]=useState(''),[playing,setPlaying]=useState(false),[unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const player=media.current;
    if(!player)return;
    const load=()=>{player.preload='metadata';player.src=asset.url;};
    if(typeof IntersectionObserver==='undefined'){load();return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(item=>item.isIntersecting)){observer.disconnect();load();}
    });
    observer.observe(player.parentElement!);
    return ()=>{observer.disconnect();player.pause();};
  },[asset.url]);
  return <div className="ca-listen-control">
    <audio ref={media} preload="none" onLoadedMetadata={e=>{
      const seconds=e.currentTarget.duration;
      if(Number.isFinite(seconds))setDuration(Number(seconds.toFixed(1))+' 秒');
    }} onPlay={()=>setPlaying(true)} onEnded={()=>setPlaying(false)} onPause={()=>setPlaying(false)} onError={()=>setUnavailable(true)}/>
    <button type="button" aria-label={(playing?'暂停试听 ':'试听 ')+asset.name} disabled={unavailable} onClick={()=>{
      const player=media.current;
      if(!player)return;
      if(!player.paused){player.pause();return;}
      player.closest('.ca-library-dialog')?.querySelectorAll('audio').forEach(item=>{if(item!==player)item.pause();});
      if(!player.getAttribute('src'))player.src=asset.url;
      void player.play().catch(error=>{if(error.name!=='AbortError')setUnavailable(true);});
    }}>{unavailable?'无法试听':playing?'暂停':'试听'} {duration}</button>
  </div>;
}
export type PickedAsset=UIAsset & {pairedVoice?:UIAsset;asRole?:boolean};
export function AssetPicker({runtime,slot,existing:attachments,editLane=false,imageSlot,limits,voiceSlot,roleSlot,initialCollection='assets',libraryVersion=0,directorPicker=false,profilePicker=false,composerPicker=false,pairedCastOnly=false,subtitle,onCreateRole,onSelect,onClose}:{runtime:Runtime;slot:MaterialSlot;existing:AttachedFile[];editLane?:boolean;imageSlot?:MaterialSlot;limits?:SelectionLimits;initialCollection?:'assets'|'roles';libraryVersion?:number;directorPicker?:boolean;profilePicker?:boolean;composerPicker?:boolean;pairedCastOnly?:boolean;voiceSlot?:MaterialSlot;roleSlot?:MaterialSlot;subtitle?:string;onCreateRole?:(method:'image'|'camera')=>void;onSelect:(assets:PickedAsset[],discard?:Set<string>)=>void;onClose:()=>void}){
 const [opened]=useState(()=>openDirectorSelection(attachments,slot.id,editLane));
 const existing=editLane?opened.outside:attachments;
 const [collection,setCollection]=useState<Collection>(initialCollection),[folder,setFolder]=useState(''),[kind,setKind]=useState<string>(initialCollection==='roles'?'image':composerPicker?'':slot.kinds[0]),[query,setQuery]=useState(''),[source,setSource]=useState(directorPicker&&!composerPicker&&initialCollection==='assets'&&(profilePicker||slot.kinds.includes('image')||slot.kinds.join(',')==='audio')?'upload':'');
 const [data,setData]=useState<LibraryData>({assets:[],folders:[],total:0,nextOffset:null}),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<UIAsset[]>(opened.chosen);
 const [roleFilter,setRoleFilter]=useState('全部');
 const [libraryOpen,setLibraryOpen]=useState(false);
 const [loadIssue,setLoadIssue]=useState('');
 const [showCreateRole,setShowCreateRole]=useState(false);
 const [manage,setManage]=useState(false),[editFolder,setEditFolder]=useState<string|null>(null),[folderName,setFolderName]=useState(''),[moveTo,setMoveTo]=useState(''),[rename,setRename]=useState('');
 const [recording,setRecording]=useState(false),[recordingPending,setRecordingPending]=useState(false),[seconds,setSeconds]=useState(0),[recorded,setRecorded]=useState<File|null>(null),[recordedUrl,setRecordedUrl]=useState('');
 const input=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDivElement>(null),sequence=useRef(0),recorder=useRef<MediaRecorder|null>(null),tracks=useRef<MediaStream|null>(null),busyRef=useRef(false),mounted=useRef(true),recordingLock=useRef(false);
 const kindsKey=slot.kinds.join(',');
 const groupId=folder.startsWith('group:')?folder.slice(6):'';
 const mediaFolder=groupId?'':folder;
 const profileAudio=profilePicker&&kindsKey==='audio';
 const roleVoice=(item:UIAsset)=>(item as LibraryItem).characterVoice||(item as Partial<Portrait>).voice;
 busyRef.current=busy;
 const refresh=()=>{setOffset(0);setRevision(value=>value+1);};
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;return()=>previous?.focus();},[]);
 useEffect(()=>{if(!libraryOpen)dialog.current?.focus();},[libraryOpen]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(recorder.current?.state==='recording')recorder.current.stop();tracks.current?.getTracks().forEach(track=>track.stop());};},[]);
 useEffect(()=>{if(!recorded){setRecordedUrl('');return;}const url=URL.createObjectURL(recorded);setRecordedUrl(url);return()=>URL.revokeObjectURL(url);},[recorded]);
 useEffect(()=>{if(!recording)return;const timer=setInterval(()=>setSeconds(value=>{if(value+1>=(profileAudio?characterVoiceLimits.maxSeconds:15)&&recorder.current?.state==='recording')recorder.current.stop();return value+1;}),1000);return()=>clearInterval(timer);},[recording,profileAudio]);
 useEffect(()=>{const current=++sequence.current;
  if(directorPicker&&!manage&&collection!=='assets'&&!roleFilter.startsWith('我的')){
    setLoading(false);setLoadIssue('');return;
  }
  setLoading(true);setLoadIssue('');const controller=new AbortController();const timer=setTimeout(async()=>{try{const params=new URLSearchParams({collection,navigation:directorPicker&&!composerPicker&&!manage&&(profilePicker||kindsKey==='audio'||kindsKey.includes('image'))?'1':'0',kinds:kind||slot.kinds.join(','),q:query,folder:mediaFolder,groupId,source,offset:String(offset)});const result=await readOwnedMedia<LibraryData>('/api/commerce/asset-library?'+params,controller.signal);if(current===sequence.current){setData(previous=>offset?{...result,assets:[...previous.assets,...result.assets.filter((a:UIAsset)=>!previous.assets.some(p=>p.id===a.id))]}:result);}}catch(e){if(current===sequence.current&&!controller.signal.aborted)setLoadIssue((e as Error).message);}finally{if(current===sequence.current)setLoading(false);}},150);return()=>{clearTimeout(timer);controller.abort();};},[collection,folder,kind,query,source,offset,revision,kindsKey,libraryVersion,roleFilter,manage,directorPicker,composerPicker,profilePicker,groupId,mediaFolder]);
 function filter(change:()=>void){setError('');setLoadIssue('');change();setOffset(0);dialog.current?.querySelector('.ca-library-scroll')?.scrollTo({top:0});}
 function switchCollection(value:Collection){if(busyRef.current||value===collection&&!manage)return;sequence.current+=1;filter(()=>{setFacePage([]);setCollection(value);setKind(value==='assets'?(composerPicker?'':slot.kinds[0]):'image');setFolder('');setSource(value==='assets'&&visualPicker?'upload':'');setQuery('');setRoleFilter('全部');setManage(false);setShowCreateRole(false);setEditFolder(null);if(!directorPicker||manage)setSelected([]);setData({assets:[],folders:[],total:0,nextOffset:null});});}
 const isMediaPicker=directorPicker&&!composerPicker;
 const soundOnly=isMediaPicker&&kindsKey==='audio';
 const compactPicker=directorPicker&&!manage;
 const privateChoices=offset===0&&(loading||loadIssue)?[]:data.assets;
 const directorRole=directorPicker&&collection==='roles'&&!manage;
 const libraryTabs=directorPicker&&collection!=='assets'&&!manage;
 const showShared=libraryTabs&&!roleFilter.startsWith('我的');
 // A director can use a portrait without importing a voice. Only the paired
 // video picker restricts the source to the system role catalogue.
 const castOnly=pairedCastOnly&&!!voiceSlot&&initialCollection==='roles';
 const visualPicker=!!(isMediaPicker&&(profilePicker||soundOnly||slot.kinds.includes('image'))&&!manage);
 const namedPicker=visualPicker&&collection==='roles';
 const personalImages=visualPicker&&collection==='assets';
 const facePicker=visualPicker&&collection==='faces';
 const [facePage,setFacePage]=useState<Portrait[]>([]);
 const localFaces=facePicker&&showShared;
 const faceNames=['全部','都市蓝领','都市银发','儿童','精致妈妈','小镇青年','小镇中老年','新锐白领','资深中产','Z世代'];
 const [roleChoices,setRoleChoices]=useState<Set<string>>(()=>new Set(initialCollection==='roles'?opened.chosen.map(a=>a.id):[]));
 const plainSlot=imageSlot||slot;
 const orderedSelection=initialCollection==='roles'||roleSlot
   ?[...selected.filter(a=>!roleChoices.has(a.id)),...selected.filter(a=>roleChoices.has(a.id))]:selected;
 const checkedItems=()=>selected.flatMap<SelectionAsset>(item=>{
   const voice=paired(item),image={...item,slot:assignedSlot(item).id};
   return voice?[image,{...voice,slot:voiceSlot!.id}]:[image];
 });
 const assignedSlot=(item:UIAsset)=>roleChoices.has(item.id)?roleSlot||slot:plainSlot;
 const paired=(item:UIAsset)=>voiceSlot&&roleChoices.has(item.id)&&!faceChoices.has(item.id)?roleVoice(item):undefined;
 const [faceChoices,setFaceChoices]=useState<Set<string>>(()=>new Set());
 function castIssue(item:UIAsset){
   const useVoice=!!voiceSlot&&collection==='roles'&&roleVoice(item);
   if(voiceSlot&&collection==='roles'&&(item as LibraryItem).voiceUnavailable)return '该角色的配套声音已失效，请从我的资产单独选择图片';
   const pending=profilePicker?[]:checkedItems();
   const seat=collection==='roles'?roleSlot||slot:plainSlot;
   if(editLane&&selected.length>=slot.max)return '当前选择最多 '+slot.max+' 项';
   if(editLane&&existing.some(entry=>(entry.serverId||entry.id)===item.id))return '此素材已在其他位置使用';
   const issue=selectionError(existing,pending,item,seat,limits);
   if(issue||!useVoice||!voiceSlot)return issue;
   return selectionError(existing,[...pending,{...item,slot:seat.id}],useVoice,voiceSlot,limits);
 }
 const privateTab=collection==='faces'?'我的人脸':'我的角色';
 const pickerTitle=profilePicker?(profileAudio?'选择角色声音':'选择角色图片'):directorPicker&&!composerPicker?'添加'+slot.label.replace(/^(?:添加)+/u,''):'选择或上传素材';
 const pickerIsRole=directorPicker&&initialCollection==='roles';
 async function checkRoleAudio(asset:UIAsset){
   if(!profileAudio)return;
   const sample=document.createElement('audio');
   try{
     const duration=await new Promise<number>((resolve,reject)=>{
       const timer=setTimeout(()=>reject(Error('读取声音超时，请重试')),10000);
       sample.preload='metadata';
       sample.onloadedmetadata=()=>{clearTimeout(timer);resolve(sample.duration);};
       sample.onerror=()=>{clearTimeout(timer);reject(Error('该音频无法播放，请重新选择'));};
       sample.src=asset.url;
     });
     // MediaRecorder WebM may have no metadata duration. The server also
     // measures actual decoded samples before saving the character.
     if(Number.isFinite(duration)&&duration<characterVoiceLimits.minSeconds)throw Error('角色声音不能少于 '+characterVoiceLimits.minSeconds+' 秒，请重新选择或录制');
   }finally{sample.onloadedmetadata=null;sample.onerror=null;sample.removeAttribute('src');sample.load();}
 }
 const roleFilePicker=directorRole&&<input hidden ref={input} type="file" multiple={slot.max>1} accept="image/png,image/jpeg,image/webp" onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)void upload(files);}}/>;
 const castImages=selected.filter(a=>a.type.startsWith('image/')).length;
 const castSounds=selected.filter(item=>!!paired(item)||item.type.startsWith('audio/')).length;
 const remaining=(kind:'image'|'audio',limit:number)=>Math.max(0,limit-existing.filter(a=>a.type.startsWith(kind+'/')).length);
 const soundUsage=soundOnly&&!profilePicker?soundSelectionUsage(existing,slot.id,slot.max,castSounds,limits):null;
 const voiceTip=soundUsage
   ?(soundUsage.reserved?'角色自带 '+soundUsage.reserved+' 段音色参考。':'')+'还可选 '+Math.max(0,soundUsage.capacity-soundUsage.count)+' 段。请注明谁参考哪段音色，或标明节奏、环境声。'
   :'';
 const roleTip=collection==='faces'?'公共人脸只提供参考图，不带声音。选中后使用原图。'
   :castOnly?'每个系统角色自带一段音色参考，占用一张图片和一段声音。'
   :voiceSlot?'带声音的角色会同时添加音色参考。':'每位占用一张图片。';
 const selectedCount=soundUsage?.count??(selected.length+existing.filter(asset=>asset.slot===slot.id&&!(editLane&&asset.partnerId)).length);
 const selectionLimit=soundUsage?.capacity??slot.max;
 const roleCount=selected.filter(item=>roleChoices.has(item.id)).length;
 const choices=localFaces?facePage:privateChoices;
 const showPageToggle=visualPicker&&!profilePicker&&!namedPicker;
 const page=showPageToggle?visiblePageSelection(choices,selected,roleChoices,castIssue):null;
 function selectPage(){
   if(page?.checked===true){
     setSelected(rows=>rows.filter(item=>!page.current.has(item.id)));
     setError('');
     return;
   }
   const visible=new Set(choices.map(asset=>asset.id));
   const next=[...selected];
   const checked=checkedItems();
   let limitNotice='';
   for(const asset of choices){
     if(next.some(item=>item.id===asset.id))continue;
     if(editLane&&next.length>=slot.max){limitNotice='最多可选择 '+slot.max+' 个素材';break;}
     if(editLane&&existing.some(entry=>(entry.serverId||entry.id)===asset.id))continue;
     if(!selectionError(existing,checked,asset,plainSlot,limits)){next.push(asset);checked.push({...asset,slot:plainSlot.id});}
   }
   if(next.length===selected.length){if(page||!selected.some(item=>visible.has(item.id))){setError('当前没有可继续添加的素材，请核对上限或已选项目。');return;}setError('');setSelected(selected.filter(item=>!visible.has(item.id)));return;}
   {const incoming=next.slice(selected.length);if(localFaces)setFaceChoices(old=>new Set([...old,...incoming.map(a=>a.id)]));setRoleChoices(old=>new Set([...old].filter(id=>!incoming.some(row=>row.id===id))));}
   setError(limitNotice);setSelected(next);
 }
 function close(){if(!busyRef.current)onClose();}
 function toggle(asset:UIAsset){if(selected.some(a=>a.id===asset.id)){setError('');setSelected(rows=>rows.filter(a=>a.id!==asset.id));return;}const issue=castIssue(asset);if(issue){setError(issue);return;}setError('');setRoleChoices(current=>{const next=new Set(current);if(collection==='roles')next.add(asset.id);else next.delete(asset.id);return next;});setFaceChoices(current=>{const next=new Set(current);if(collection==='faces')next.add(asset.id);else next.delete(asset.id);return next;});setSelected(rows=>profilePicker?[asset]:[...rows,asset]);}
 async function perform(work:()=>Promise<void>){if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');try{await work();}catch(e){setError((e as Error).message);}finally{busyRef.current=false;if(mounted.current)setBusy(false);}}
 async function upload(files:File[]){let saved=false;await perform(async()=>{const additions:UIAsset[]=[],issues:string[]=[];const effectiveSlot:MaterialSlot=collection==='roles'?{...(roleSlot||slot),kinds:['image']}:plainSlot;
  for(const file of files){const candidate={id:crypto.randomUUID(),name:file.name,type:file.type,size:file.size,sha256:await imageDigest(file)};
   if(editLane&&selected.length+additions.length>=slot.max){issues.push('当前选择最多 '+slot.max+' 项');break;}
   if(await duplicateImage(candidate,existing,effectiveSlot)){issues.push(file.name+' 已添加，已跳过重复图片');continue;}
   const issue=selectionError(existing,[...(profilePicker?[]:checkedItems()),...additions.map(a=>({...a,slot:effectiveSlot.id}))],candidate,effectiveSlot,limits);if(issue){issues.push(`${file.name}：${issue}`);continue;}
   let asset:UIAsset;try{asset=await runtime.upload(file);}catch(e){issues.push(`${file.name}：${(e as Error).message}`);continue;}
   if(groupId){
     try{await api('/api/commerce/v1/asset-groups/'+encodeURIComponent(groupId)+'/attach-assets',{assetIds:[asset.id]});}
     catch{issues.push(file.name+' 已保存到我的资产，加入该资产库失败');}
   }else if(folder&&folder!=='ungrouped'||collection==='roles')try{const result=await api<{assets:UIAsset[]}>('/api/commerce/asset-library',{ids:[asset.id],...(folder&&folder!=='ungrouped'?{folderId:folder}:{}),...(collection==='roles'?{collection:'roles'}:{})},'PATCH');asset=result.assets[0];}catch(e){issues.push(`${file.name} 已保存到资产，分类未完成；可在管理素材中重试分类：${(e as Error).message}`);}
   additions.push(asset);
  }if(additions.length)setSelected(rows=>profilePicker?additions:[...rows,...additions]);saved=additions.length>0;
  if(saved&&directorRole){setRoleChoices(old=>new Set([...old,...additions.map(a=>a.id)]));setQuery("");setRoleFilter('我的角色');setShowCreateRole(false);}
  refresh();if(issues.length)setError(issues.join('；'));
 });return saved;}

 async function modify(changes:Record<string,unknown>){await perform(async()=>{const result=await api<{assets:UIAsset[]}>('/api/commerce/asset-library',{ids:selected.map(a=>a.id),...changes},'PATCH');setSelected(result.assets);await runtime.refresh();refresh();});}
 async function startRecording(){
  if(recordingLock.current||recorder.current?.state==='recording')return;recordingLock.current=true;setRecordingPending(true);setSeconds(0);setError('');let stream:MediaStream|undefined;
  try{if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('当前浏览器不支持录音');stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!mounted.current){stream.getTracks().forEach(track=>track.stop());return;}tracks.current=stream;const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(value=>MediaRecorder.isTypeSupported(value));if(!mime)throw Error('当前浏览器没有支持的录音格式');const chunks:Blob[]=[];const value=new MediaRecorder(stream,{mimeType:mime});const activeStream=stream;let failed=false;recorder.current=value;
   value.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};value.onerror=()=>{failed=true;activeStream.getTracks().forEach(track=>track.stop());if(mounted.current){setRecording(false);setError('录音失败，请重新录制');}};
   value.onstop=()=>{activeStream.getTracks().forEach(track=>track.stop());if(mounted.current){setRecording(false);if(!failed&&chunks.length){const type=mime.split(';')[0];setRecorded(new File(chunks,`录音-${Date.now()}.${type==='audio/mp4'?'m4a':'webm'}`,{type}));}}};value.start(250);setRecorded(null);setSeconds(0);setRecording(true);
  }catch(e){stream?.getTracks().forEach(track=>track.stop());if(mounted.current){setRecording(false);setError((e as Error).message);}}
  finally{recordingLock.current=false;if(mounted.current)setRecordingPending(false);}
 }

 if(soundOnly&&!profilePicker&&libraryOpen)return <SharedVoiceLibrary onBack={()=>setLibraryOpen(false)} onUse={asset=>{
   if(!asset.type.startsWith('audio/'))return '请选择音频素材。';
   if(selected.some(item=>item.id===asset.id))return '这段配音已在当前选择中。';
   const issue=castIssue(asset);
   if(issue)return issue;
   setSelected(rows=>[...rows,asset]);
   filter(()=>{setFolder('');setQuery('');setSource('all');});
   refresh();setLibraryOpen(false);
 }}/>;
 return <div className="ca-library-backdrop" data-cast-open={libraryTabs||undefined} onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><div className="ca-library-dialog" data-profile-picker={profilePicker||undefined} data-cast-only={namedPicker||undefined} data-visual-picker={visualPicker||undefined} data-face-picker={facePicker||undefined} data-private-images={personalImages||undefined} data-cast-picker={libraryTabs||undefined} data-public-cast={showShared||undefined} data-director={directorPicker||undefined} data-composer={compactPicker||undefined} data-media-picker={isMediaPicker||undefined} data-audio-only={soundOnly||undefined} ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={pickerTitle} onPaste={event=>{
   if(!directorPicker||collection==='faces'||manage||busy||!slot.kinds.includes('image'))return;
   const pictures=Array.from(event.clipboardData.files).filter(f=>f.type.startsWith('image/'));
   if(!pictures.length)return;
   event.preventDefault();event.stopPropagation();void upload(pictures);
  }} onKeyDown={e=>{if(!(e.target instanceof Node)||!e.currentTarget.contains(e.target))return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(showCreateRole){setShowCreateRole(false);return;}close();}if(e.key==='Tab'){const nodes=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled):not([hidden]),select:not(:disabled),a[href]')||[]).filter(node=>node.offsetParent!==null);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}>
  <header><div><h2>{(directorRole||personalImages?<button type="button" className="ca-cast-upload" aria-label={soundOnly?"上传音频":personalImages?"上传图片":"上传角色图片"} title={soundOnly?"上传音频":personalImages?"上传图片":"上传角色图片"} disabled={busy} onClick={()=>input.current?.click()}><Upload size={16}/></button>:directorPicker&&<Upload size={16} aria-hidden/>)}{composerPicker?'添加素材':pickerTitle}</h2>{profilePicker?(profileAudio?<p>{characterVoiceHelp}</p>:null):<p>{soundUsage?voiceTip:facePicker&&voiceSlot?roleTip:visualPicker&&!castOnly&&!namedPicker?slot.label+"最多添加 "+slot.max+" 个素材；图片最多 "+(limits?.byKind.image??slot.max)+" 个。":pickerIsRole||namedPicker?'最多选择 '+slot.max+' 个角色。'+roleTip:subtitle||`${slot.label} · 最多 ${slot.max} 个 · ${slot.kinds.map(value=>({image:'图片',video:'视频',audio:'音频'})[value as 'image']).join('、')}`}</p>}</div>{directorPicker&&<small className="ca-library-count">{profilePicker?(selectedCount?'已选择 '+selectedCount+' 个':'未选择'):'已选 '+selectedCount+'/'+selectionLimit}</small>}<button aria-label="关闭素材选择" disabled={busy} onClick={close}><X size={19}/></button></header>
   {roleFilePicker}
   {soundUsage&&<div className="ca-voice-route-tip">声音只作参考，添加后可选模型和计费方式可能变化。生成前请核对报价。</div>}
   {!profilePicker&&!soundOnly&&<div className="ca-library-tabs" role="group" aria-label="素材库">{!castOnly&&<button type="button" aria-pressed={collection==='assets'} className={collection==='assets'?'active':''} onClick={()=>switchCollection('assets')}>我的资产</button>}{!composerPicker&&slot.kinds.includes('image')&&<button type="button" aria-pressed={collection==='roles'} className={collection==='roles'?'active':''} onClick={()=>switchCollection('roles')}>角色库</button>}{!castOnly&&directorPicker&&slot.kinds.includes('image')&&<button type="button" aria-pressed={collection==='faces'} className={collection==='faces'?'active':''} onClick={()=>switchCollection('faces')}>{visualPicker?'公共人脸库':'人脸库'}</button>}{!castOnly&&!visualPicker&&!composerPicker&&collection!=='faces'&&<button className="ca-library-manage" disabled={busy} onClick={()=>filter(()=>{setRoleFilter('全部');setManage(!manage);setSelected([]);setShowCreateRole(false);setFolder('');setQuery('');setSource('');})}>{manage?'完成管理':'管理素材'}</button>}</div>}
   {personalImages&&<>
    <nav className="ca-face-nav ca-origin-nav" aria-label="资产导航">
      <strong>来源</strong>
      {soundOnly&&!profilePicker&&<button type="button" disabled={busy||recording||recordingPending||!!recorded} onClick={()=>setLibraryOpen(true)}><Music size={14}/>共用音色</button>}
      {([['upload','我上传的',Upload],['image','图片创作',ImageIcon],['video','视频创作',Video],['agent','Agent',MessageSquare],['all','全部资产',Folder]] as const).map(([key,label,Icon])=>
       <button type="button" key={key} aria-pressed={!folder&&(source||'all')===key} onClick={()=>filter(()=>{setFolder('');setSource(key);})}><Icon size={14}/>{label}<small>{data.originCounts?.[key]??0}</small></button>)}
      {(['文件夹','人脸库'] as const).filter(label=>!soundOnly||label!=='人脸库').map(label=>{
        const face=label==='人脸库';
        const entries=[
          ...(!face?data.folders:[]),
          ...(data.groups||[]).filter(g=>(g.kind==='真人')===face).map(g=>({id:'group:'+g.id,name:g.name})),
        ];
        return <section key={label} className="ca-library-folders"><strong>{label}</strong>
          {entries.map(f=><button type="button" key={f.id} title={f.name} aria-pressed={folder===f.id}
            onClick={()=>filter(()=>{setFolder(f.id);setSource('');})}><Folder size={14}/><span>{f.name}</span></button>)}
          {!entries.length&&<small>暂无{label}</small>}
          {face&&!profilePicker&&<button type="button" onClick={()=>{switchCollection('faces');setRoleFilter('我的人脸');}}>我的人脸</button>}
        </section>;
      })}
    </nav>
    <div className="ca-cast-search"><span>{soundOnly?'仅可选音频':'仅可选图片'}</span><label><Search size={14}/><input type="search" aria-label="搜索素材" placeholder="搜索素材" value={query} maxLength={100} onChange={e=>filter(()=>setQuery(e.target.value))}/></label></div>
   </>}
   {!personalImages&&collection!=='faces'&&!directorRole&&<div className="ca-library-filter"><><select aria-label="选择素材文件夹" value={folder} onChange={e=>filter(()=>setFolder(e.target.value))}><option value="">全部资产</option><option value="ungrouped">未分类</option>{data.folders.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></><label><Search size={16}/><input aria-label="按文件名搜索素材" placeholder="按文件名搜索素材" value={query} onChange={e=>filter(()=>setQuery(e.target.value))}/></label><>{!composerPicker&&<button title="新建素材文件夹" onClick={()=>{setEditFolder('');setFolderName('');}}><FolderPlus size={18}/></button>}{manage&&folder&&folder!=='ungrouped'&&<><button onClick={()=>{setEditFolder(folder);setFolderName(data.folders.find(value=>value.id===folder)?.name||'');}}>重命名文件夹</button><button disabled={busy} onClick={()=>void perform(async()=>{await api('/api/commerce/asset-library',{id:folder},'DELETE');setFolder('');refresh();})}>删除空文件夹</button></>}</></div>}
  {editFolder!==null&&<form className="ca-library-folder-form" onSubmit={e=>{e.preventDefault();void perform(async()=>{const result=await api<{folder:Folder}>('/api/commerce/asset-library',{name:folderName,...(editFolder?{id:editFolder}:{})});setEditFolder(null);setFolder(result.folder.id);refresh();});}}><input autoFocus aria-label="素材文件夹名称" maxLength={80} value={folderName} onChange={e=>setFolderName(e.target.value)} placeholder="输入文件夹名称"/><button disabled={busy||!folderName.trim()}>保存文件夹</button><button type="button" onClick={()=>setEditFolder(null)}>取消</button></form>}
   {namedPicker&&<div className="ca-cast-search"><span>角色与普通素材共享 {slot.max} 项上限，可跨标签确认</span><label><Search size={14}/><input type="search" value={query} aria-label="搜索角色名称或描述" placeholder="搜索角色名称或描述" maxLength={100} onChange={e=>filter(()=>setQuery(e.target.value))}/></label></div>}
   {personalImages?null:facePicker?<><nav className="ca-face-nav" aria-label="官方公共人脸目录"><strong>官方公共人脸目录</strong>
     {faceNames.map(name=><button key={name} type="button" aria-pressed={roleFilter===name} disabled={busy} onClick={()=>{if(name!==roleFilter)filter(()=>{setRoleFilter(name);setFacePage([]);});}}>{name==='全部'?'逼真人脸':name}</button>)}
     <button type="button" disabled={busy} aria-pressed={!showShared} onClick={()=>filter(()=>{setData({assets:[],folders:[],total:0,nextOffset:null});setRoleFilter(privateTab);})}>我的人脸</button></nav>
     <div className="ca-cast-search"><b>{roleFilter==='全部'?'逼真人脸':roleFilter}</b><label><Search size={14}/><input type="search" aria-label="搜索人脸名称" placeholder="搜索人脸名称" value={query} maxLength={100} onChange={e=>filter(()=>setQuery(e.target.value))}/></label></div></>:libraryTabs?<div className="ca-library-role-filters" aria-label={collection==='faces'?'人脸筛选':'角色筛选'}>{['全部',privateTab,...characterGroups].map(label=><button type="button" key={label} aria-pressed={roleFilter===label} onClick={()=>{if(!busyRef.current&&roleFilter!==label)filter(()=>{setShowCreateRole(false);setRoleFilter(label);setData({assets:[],folders:data.folders,total:0,nextOffset:null});});}}>{label}</button>)}</div>:<div className="ca-library-kinds">{collection==='faces'?<strong>我的授权人脸</strong>:(collection==='roles'?['image']:slot.kinds).map(value=><button key={value} className={kind===value?'active':''} onClick={()=>filter(()=>setKind(value))}>{({image:'图片',video:'视频',audio:'音频'})[value as 'image']}</button>)}{collection!=='faces'&&compactPicker&&<div className="ca-composer-sources" aria-label="素材来源">{[['','全部'],['upload','我上传的'],['generated','AI生成的']].map(([id,text])=><button key={id} aria-pressed={source===id} onClick={()=>filter(()=>setSource(id))}>{text}</button>)}</div>}{collection!=='faces'&&!compactPicker&&<select aria-label="素材来源" value={source} onChange={e=>filter(()=>setSource(e.target.value))}><option value="">全部来源</option><option value="upload">我上传的</option><option value="generated">AI生成的</option></select>}<span>{data.total} 个素材</span></div>}
   {collection==='roles'&&!directorRole&&onCreateRole&&<div className="ca-library-kinds" aria-label="创建方式"><button type="button" aria-expanded={showCreateRole} onClick={()=>setShowCreateRole(!showCreateRole)}>创建角色</button>{showCreateRole&&(['image','camera'] as const).map(method=><button type="button" key={method} onClick={()=>{setShowCreateRole(false);onCreateRole(method);}}>{method==='image'?'选择图片创建':'录制视频创建'}</button>)}</div>}
   {collection==='roles'&&!directorRole&&<p className="ca-library-hint">将你的人物参考图加入角色库，后续创作可重复选择。</p>}
  {manage&&<div className="ca-library-edit"><select aria-label="移动到文件夹" value={moveTo} onChange={e=>setMoveTo(e.target.value)}><option value="">未分类</option>{data.folders.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select><button disabled={busy||!selected.length} onClick={()=>void modify({folderId:moveTo||null})}>移动已选素材</button><button disabled={busy||!selected.length||selected.some(a=>!a.type.startsWith('image/'))} onClick={()=>void modify({collection:'roles'})}>加入角色库</button>{collection==='roles'&&<button disabled={busy||!selected.length} onClick={()=>void modify({collection:'assets'})}>移出角色库</button>}{selected.length===1&&<><input aria-label="素材新名称" maxLength={80} value={rename} onChange={e=>setRename(e.target.value)} placeholder={selected[0].name}/><button disabled={busy||!rename.trim()} onClick={()=>void modify({name:rename})}>重命名素材</button></>}</div>}
  {loadIssue&&<p role="alert" className="ca-library-error">{loadIssue}<button type="button" onClick={()=>setRevision(v=>v+1)}>重新读取</button></p>}
   {error&&<p role="alert" className="ca-library-error">{error}</p>}
  {slot.kinds.includes('audio')&&collection==='assets'&&kind==='audio'&&(!compactPicker||recorded||recording||recordingPending)&&<div className="ca-library-record"><Mic size={20}/><strong>录制参考音频</strong><span>{seconds} / {profileAudio?characterVoiceLimits.maxSeconds:15} 秒</span>{recording?<button disabled={profileAudio&&seconds<characterVoiceLimits.minSeconds} onClick={()=>recorder.current?.stop()}><Square size={14}/>停止录音</button>:<button disabled={busy||recordingPending} onClick={()=>void startRecording()}>{recordingPending?'正在连接麦克风…':'开始录音'}</button>}{recordedUrl&&<audio src={recordedUrl} controls/>}{recorded&&<button disabled={busy||recording} onClick={()=>void upload([recorded]).then(saved=>{if(saved)setRecorded(null);})}>保存录音到资产</button>}</div>}
   <div className="ca-library-scroll" onDragOver={e=>{e.preventDefault();}} onDrop={e=>{e.preventDefault();if(!busy&&collection!=='faces')void upload(Array.from(e.dataTransfer.files));}}>
    <div className="ca-library-grid">
    {directorRole&&onCreateRole&&!showShared&&!query.trim()&&<CastCreateCard onCreate={onCreateRole} disabled={busy}/>}
    {collection!=='faces'&&!directorRole&&<><div className="ca-library-upload-group"><button className="ca-library-upload" disabled={busy} onClick={()=>input.current?.click()}>{busy?<LoaderCircle size={28} className="ca-spin"/>:<Plus size={29}/>}<strong>{busy?'正在保存素材…':'上传素材'}</strong><small>{personalImages?'支持本地文件上传':'选择文件或拖拽到这里'}</small></button>{compactPicker&&<div className="ca-upload-choices"><button disabled={busy} onClick={()=>input.current?.click()}>上传文件</button>{slot.kinds.includes('audio')&&<button disabled={busy||recordingPending||recording} onClick={()=>{filter(()=>setKind('audio'));dialog.current?.querySelector('.ca-library-scroll')?.scrollTo({top:0});void startRecording()}}>录音</button>}</div>}</div><input hidden ref={input} type="file" multiple={slot.max>1} accept={accept.split(',').filter(value=>(collection==='roles'?['image']:slot.kinds).some(type=>value.startsWith(type+'/'))).join(',')} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';void upload(files);}}/></>}
    {!showShared&&choices.map(asset=>{const index=orderedSelection.findIndex(value=>value.id===asset.id&&(!visualPicker||roleChoices.has(value.id)===(collection==='roles')));const issue=index<0?castIssue(asset):'';
     const included=existing.some(value=>(value.serverId||value.id)===asset.id&&value.slot===slot.id);
     return <div className="ca-library-item" key={asset.id}><button type="button" data-kind={asset.type.split('/')[0]} data-included={included||undefined} aria-describedby={issue?'selection-hint-'+asset.id:undefined} className={`ca-library-card ${index>=0?'selected':''}`} aria-label={'选择素材 '+asset.name} aria-pressed={index>=0} disabled={busy||!!issue} title={issue||asset.name} onClick={()=>toggle(asset)}><div>{asset.type.startsWith('image/')?<img src={asset.url} alt={asset.name} loading="lazy"/>:asset.type.startsWith('video/')?<Video size={35}/>:<span className="ca-audio-face" aria-hidden><span className="ca-audio-badge"><Music size={20}/></span><span className="ca-audio-wave">{[10,18,24,14,22,12,20,16,24,12,18,10].map((h,i)=><i key={i} style={{height:h}}/>)}</span></span>}{included?<span className="ca-library-in-use">已添加</span>:<span className="ca-library-check">{index>=0?(profilePicker?<Check size={13}/>:soundUsage?soundSelectionNumber(soundUsage,castSounds,index):index+1):<Check size={13}/>}</span>}</div><strong>{asset.name}</strong><small>{(asset as LibraryItem).voiceUnavailable?'配套声音已失效':(asset as LibraryItem).characterVoice&&voiceSlot?'含角色声音 · ':''}{((asset.size/1024/1024).toFixed(2)+' MB · '+(asset.source==='generated'?'生成结果':'上传素材'))}</small></button>{issue&&<span hidden id={'selection-hint-'+asset.id}>{issue}</span>}{collection==='roles'&&(asset as LibraryItem).characterVoice&&<LibraryAudio asset={(asset as LibraryItem).characterVoice!}/>}{asset.type.startsWith('audio/')&&<LibraryAudio asset={asset}/>}</div>;})}
  </div>
    {showShared&&<MemberCast filter={roleFilter} onVisible={facePicker?setFacePage:undefined} search={visualPicker?query:undefined} face={collection==='faces'} busy={busy} selected={orderedSelection.filter(a=>roleChoices.has(a.id)===(collection==='roles'))} onCreate={onCreateRole} issue={castIssue} toggle={toggle}/>}
  {directorRole&&(!onCreateRole||!!query.trim())&&!loading&&!loadIssue&&!data.assets.length&&!showShared&&<p className="ca-library-hint">该分类暂无角色，可切换分类或创建角色。</p>}{!loading&&!loadIssue&&!choices.length&&!directorRole&&!showShared&&<p className="ca-library-hint">{collection==='faces'?'暂无已授权人脸。通过角色库创建角色后，可以在此选择档案中的正脸、侧脸或特征图。':'当前分类暂无素材，可以上传或调整筛选条件。'}</p>}{loading&&<p role="status">正在读取素材…</p>}{!showShared&&data.nextOffset!==null&&<button className="ca-library-more" disabled={loading} onClick={()=>setOffset(data.nextOffset!)}>加载更多素材</button>}

  </div>
   <footer>{page&&<button type="button" role="checkbox" aria-checked={page.checked} className="ca-select-visible" disabled={busy||loading||page.disabled} onClick={selectPage}>
     <span aria-hidden="true">{page.checked==='mixed'?<Minus size={12} strokeWidth={3}/>:page.checked?<Check size={12} strokeWidth={3}/>:null}</span>全选当前
   </button>}{!visualPicker&&directorPicker&&!showShared&&(composerPicker||choices.length>0)&&<button type="button" disabled={busy||loading||!choices.length} onClick={selectPage}>{selected.some(a=>choices.some(item=>item.id===a.id))&&choices.every(a=>selected.some(v=>v.id===a.id)||!!selectionError(existing,selected,a,slot,limits))?'取消全选':data.nextOffset===null?'全选':'选择本页'}</button>}{visualPicker||soundOnly?<>{selected.length>0&&<><section className="ca-cast-strip" aria-label="本次已选素材">{orderedSelection.map(asset=>{const name=(asset as Partial<Portrait>).castCode||asset.name;
     const role=roleChoices.has(asset.id);
     const caption=role?(paired(asset)?"角色，自带音色参考":"角色"):"";
     return <button key={asset.id} title={"移除 "+name+(caption?"（"+caption+"）":"")} aria-label={"移除 "+name} aria-description={caption||undefined} disabled={busy} type="button" onClick={()=>toggle(asset)}>{asset.type.startsWith("image/")?<img src={asset.url} alt=""/>:asset.type.startsWith("video/")?"视频" : "音频"}{role&&roleCount<selected.length&&<span className="ca-cast-role-tag" aria-hidden="true">角色</span>}<X size={13}/></button>})}</section>{profilePicker?<span className="ca-profile-choice" role="status">{selected[0]?.name}</span>:<span className="ca-cast-usage" role="status">
    {!soundOnly&&<>图片 {castImages}/{remaining('image',limits?.byKind.image??slot.max)}</>}
    {soundUsage?<>{'独立声音 '+soundUsage.count+'/'+soundUsage.capacity+'　共 '+soundUsage.total+' 段声音'}</>:!!voiceSlot&&castSounds>0&&<>　{roleCount?'自带音色 ':'音频 '}{castSounds}/{remaining('audio',voiceSlot.max)}</>}
    {roleCount>0&&<>　角色 {roleCount}</>}
   </span>}</>}</>:<span>{directorPicker?'本次新增':'已选'} {selected.length} 个{selected.length>0&&<button disabled={busy} onClick={()=>{setSelected([]);setError('');}}>清空选择</button>}</span>}<div>{(visualPicker||soundOnly)&&!profilePicker&&selected.length>0&&<button type="button" className="ca-cast-clear" disabled={busy} onClick={()=>{setSelected([]);setError("");setFaceChoices(new Set());}}>清空</button>}<button disabled={busy} onClick={close}>取消</button><button className="ca-library-confirm" disabled={busy||(!selected.length&&!opened.chosen.length)||recording||recordingPending} onClick={()=>void perform(async()=>{const imported:PickedAsset[]=[];const checked:SelectionAsset[]=[];
     const discard=new Set(opened.chosen.flatMap(a=>a.retainedId?[a.retainedId]:[]));
     for(const asset of orderedSelection){
      const retained=(asset as ExistingChoice).retainedId;
      const to=assignedSlot(asset),asRole=roleChoices.has(asset.id);
      if(retained){
        discard.delete(retained);checked.push({...asset,slot:to.id});
        const voice=paired(asset);if(voice)checked.push({...voice,slot:voiceSlot!.id});
        continue;
      }
      const issue=selectionError(existing,checked,asset,to,limits);if(issue)throw Error(issue);if(await duplicateImage(asset,existing,to))throw Error(asset.name+' 已添加，不能重复引用同一张图片');const code=(asset as Partial<Portrait>).castCode;
      checked.push({...asset,slot:to.id});
      if(!code){
        if(profileAudio)await checkRoleAudio(asset);
        const privateVoice=asRole&&voiceSlot?(asset as LibraryItem).characterVoice:undefined;
        if(privateVoice&&voiceSlot){
          const issue=selectionError(existing,checked,privateVoice,voiceSlot,limits);
          if(issue)throw Error(issue);
          const current=await readOwnedMedia<LibraryData>('/api/commerce/asset-library?'+new URLSearchParams({collection:'roles',ids:asset.id}),AbortSignal.timeout(15000));
          const match=current.assets[0]?.characterVoice;
          if(!match||match.id!==privateVoice.id||match.sha256!==privateVoice.sha256)throw Error('角色声音已经变更，请重新选择');
          checked.push({...match,slot:voiceSlot.id});
          imported.push({...asset,asRole,pairedVoice:match});
        }else imported.push({...asset,asRole});
        continue;
      }
      const voice=paired(asset);
      if(voice&&voiceSlot){
        const message=selectionError(existing,checked,voice,voiceSlot,limits);
        if(message)throw Error(message);
        checked.push({...voice,slot:voiceSlot.id});
      }
      const copy=await api<{asset:UIAsset;voice?:UIAsset}>('/api/commerce/cast',{code,sha256:asset.sha256,withVoice:!!voice,voiceHash:voice?.sha256});
      if(copy.asset.id!==asset.id||copy.asset.sha256!==asset.sha256||copy.voice?.id!==voice?.id||copy.voice?.sha256!==voice?.sha256)throw Error('当前账号或角色已改变，请重新选择');
      imported.push({...copy.asset,asRole,pairedVoice:copy.voice});
     }
     if(imported.length)await runtime.refresh();if(mounted.current)onSelect(imported,discard);})}>{profilePicker||composerPicker?'确认选择':directorPicker?'确认选择（'+selectedCount+'/'+selectionLimit+'）':'添加到创作 ('+selected.length+')'}</button></div></footer>
 </div></div>;
}
