'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Check,Folder,Mic,Pause,Play,Square,Upload,X} from 'lucide-react';
import observed from '@/commerce/components/commerce-agent/observed-catalog.json';
import {AssetPicker} from '@/commerce/components/commerce-agent/asset-picker';
import {api,type Runtime,type UIAsset} from '@/commerce/components/commerce-agent/runtime-ui';
import {characterImageSlots,characterGroups,characterGroup,characterVoiceLimits,characterVoiceHelp,type CharacterProfile} from '@/commerce/shared/character-profile';
import './character-create.css';

function RoleVoicePlayer({audio,remove,replace,disabled}:{audio:UIAsset;remove:()=>void;replace:()=>void;disabled:boolean}){
 const player=useRef<HTMLAudioElement>(null);
 const [playing,setPlaying]=useState(false),[failed,setFailed]=useState(false),[length,setLength]=useState('');
 function stop(){
   const el=player.current;if(!el)return;
   el.pause();el.currentTime=0;
 }
 function toggle(){
   const el=player.current;if(!el)return;
   if(!el.paused){el.pause();return;}
   void el.play().catch(error=>{if(error.name!=='AbortError')setFailed(true);});
 }
 return <div className="cs-character-track">
   <audio ref={player} src={audio.url} preload="metadata" onError={()=>setFailed(true)}
     onLoadedMetadata={e=>{const duration=e.currentTarget.duration;
       if(Number.isFinite(duration))setLength(Math.min(duration,characterVoiceLimits.maxSeconds).toFixed(1)+' 秒');}}
     onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={stop}
     onTimeUpdate={e=>{if(e.currentTarget.currentTime>=characterVoiceLimits.maxSeconds)stop();}}/>
   <button type="button" aria-label={(playing?'暂停声音':'播放声音')+' 角色声音'} title={characterVoiceHelp}
     disabled={failed||disabled} onClick={toggle}>{playing?<Pause size={15}/>:<Play size={15}/>}
     <span>{failed?'无法试听，请重新选择':'角色声音'}</span>{length&&!failed&&<small>{length}</small>}</button>
   <button type="button" disabled={disabled} onClick={()=>{stop();replace();}}>替换音频</button>
   <button type="button" disabled={disabled} aria-label="删除声音" title="删除声音" onClick={()=>{stop();remove();}}><X size={15}/></button>
 </div>;
}

function GroupField({value,disabled,onChange}:{value?:string;disabled:boolean;onChange:(value:string)=>void}){
 return <label className="cs-character-group">角色分类
   <select disabled={disabled} value={value||''} onChange={e=>onChange(e.target.value)}>
     <option value="">未分类</option>{characterGroups.map(label=><option key={label}>{label}</option>)}
   </select>
 </label>;
}

export function CharacterProfileDetail({id}:{id:string}){
 return <EditableCharacter key={id} id={id}/>;
}
function EditableCharacter({id}:{id:string}){
 const [updating,setUpdating]=useState(false),[saveError,setSaveError]=useState('');
 async function updateGroup(value:string){
   if(updating)return;
   setUpdating(true);setSaveError('');
   try{
     await api('/api/commerce/asset-library',{ids:[id],roleGroup:value},'PATCH');
     setProfile(previous=>previous?{...previous,group:characterGroup(value)}:previous);
   }catch(e){setSaveError((e as Error).message);}finally{setUpdating(false);}
 }
 const [profile,setProfile]=useState<CharacterProfile|null>(null),[error,setError]=useState('');
 useEffect(()=>{let mounted=true;setProfile(null);setError('');api<{profile:CharacterProfile|null}>('/api/commerce/characters?id='+encodeURIComponent(id)).then(data=>{if(mounted)setProfile(data.profile);}).catch(e=>{if(mounted)setError(e.message);});return()=>{mounted=false;};},[id]);
 if(error)return <p role="alert">{error}</p>;
 if(!profile)return null;
 return <section className="cs-recorded-character" aria-label="已保存的角色参考"><GroupField value={profile.group} disabled={updating} onChange={v=>void updateGroup(v)}/>{saveError&&<p role="alert">{saveError}</p>}<div>{profile.images.map((asset,i)=>asset&&<figure key={i}><img src={'/api/commerce/assets/'+asset} alt={characterImageSlots[i]}/><figcaption>{characterImageSlots[i]}</figcaption></figure>)}</div>{profile.audioId&&<audio controls src={'/api/commerce/assets/'+profile.audioId} aria-label="已保存的角色声音"/>}{profile.videoId&&<video controls src={'/api/commerce/assets/'+profile.videoId} aria-label="已保存的角色录像"/>}</section>;
}

type Method='image'|'camera';
type Props={method:Method;runtime:Runtime;close:()=>void;saved:()=>void};
const emptySlots=()=>Array<UIAsset|null>(characterImageSlots.length).fill(null);

export function CharacterCreate({method,runtime,close,saved}:Props){
 const dialog=useRef<HTMLDialogElement>(null),preview=useRef<HTMLVideoElement>(null);
 const stream=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),active=useRef(true),locked=useRef(false),attempt=useRef(0);
 const [group,setGroup]=useState('');
 const [images,setImages]=useState(emptySlots),[audio,setAudio]=useState<UIAsset|null>(null),[clip,setClip]=useState<UIAsset|null>(null);
 const [elapsed,setElapsed]=useState(0);
 const [slot,setSlot]=useState<number|null>(null),[consent,setConsent]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [camera,setCamera]=useState(method==='camera'),[ready,setReady]=useState(false),[recording,setRecording]=useState(false),[voice,setVoice]=useState(false);
 function release(){attempt.current++;stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;}
 const focusSlot=useRef<number|null>(null);
 const photoButtons=useRef<(HTMLButtonElement|null)[]>([]);
 const soundBox=useRef<HTMLElement>(null);
 // Close the native modal before React removes it, while its opener can regain focus.
 useLayoutEffect(()=>{
   active.current=true;
   const el=dialog.current!,opener=document.activeElement;
   el.showModal();
   return()=>{
     active.current=false;
     const r=recorder.current;
     if(r&&r.state!=='inactive')r.stop();
     release();
     el.close();
     if(opener instanceof HTMLElement&&opener.isConnected&&document.activeElement===document.body)
       opener.focus({preventScroll:true});
   };
 },[]);
 // Voice controls are replaced as a group. Restore focus to the new control after a pick or removal.
 useLayoutEffect(()=>{
   const index=focusSlot.current;
   if(index===null||slot!==null)return;
   focusSlot.current=null;
   const target=index===-1?soundBox.current?.querySelector<HTMLButtonElement>(audio?'.cs-character-track button':'.cs-character-audio button:last-child'):photoButtons.current[index];
   target?.focus({preventScroll:true});
 },[audio,images,slot]);
 async function connect(video:boolean){
   const id=++attempt.current;setError('');setReady(false);
   try{
     if(!navigator.mediaDevices?.getUserMedia)throw Error('设备接口不可用');
     const value=await navigator.mediaDevices.getUserMedia({video,audio:true});
     if(!active.current||id!==attempt.current){value.getTracks().forEach(t=>t.stop());return;}
     stream.current?.getTracks().forEach(t=>t.stop());stream.current=value;
     if(video&&preview.current){preview.current.srcObject=value;await preview.current.play();}
     setReady(true);return value;
   }catch{if(active.current&&id===attempt.current)setError(video?'未检测到摄像头或麦克风，请连接设备后':'无法读取麦克风，请允许使用麦克风或选择音频文件');}
 }
 useEffect(()=>{if(method==='camera')void connect(true);},[method]);
 async function takeCover(){
   const player=preview.current;if(!player?.videoWidth)throw Error('请等待摄像头画面加载');
   const canvas=document.createElement('canvas');canvas.width=player.videoWidth;canvas.height=player.videoHeight;const context=canvas.getContext('2d');if(!context)throw Error('无法读取录像封面');
   context.drawImage(player,0,0);
   const blob=await new Promise<Blob>((yes,no)=>canvas.toBlob(b=>b?yes(b):no(Error('无法保存录像封面')),'image/jpeg',.9));
   return new File([blob],'角色正脸-'+Date.now()+'.jpg',{type:'image/jpeg'});
 }
 async function begin(video:boolean){
   if(locked.current||recording)return;locked.current=true;setBusy(true);setError('');
   try{
     const media=video?stream.current:await connect(false);if(!media)return;
     if(typeof MediaRecorder==='undefined')throw Error('当前浏览器不支持录制');
     const types=video?['video/webm','video/mp4']:['audio/webm','audio/mp4','audio/ogg'];const mime=types.find(t=>MediaRecorder.isTypeSupported(t));
     if(!mime)throw Error('此设备没有可用的录制格式');
     const image=video?await takeCover():null;if(!active.current)return;
     const device=new MediaRecorder(media,{mimeType:mime}),parts:Blob[]=[];recorder.current=device;
     let failed=false;
     device.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
     device.onerror=()=>{failed=true;release();if(active.current){setRecording(false);setVoice(false);setReady(false);setError('录制中断，请重新录制');}};
     device.onstop=async()=>{release();if(!active.current)return;setRecording(false);setBusy(true);locked.current=true;try{
       if(failed||!parts.length)throw Error('未录到有效素材，请重新录制');
       const name='角色'+(video?'录像':'声音')+'-'+Date.now()+'.'+mime.split('/')[1];
       const mediaAsset=await runtime.upload(new File(parts,name,{type:mime}));if(!active.current)return;
       if(video&&image){const cover=await runtime.upload(image);if(!active.current)return;setClip(mediaAsset);setImages([cover,...emptySlots().slice(1)]);setCamera(false);}
       else setAudio(mediaAsset);
     }catch(e){if(active.current)setError((e as Error).message);}finally{if(active.current){setReady(false);setVoice(false);setBusy(false);locked.current=false;}}};
     device.start();setElapsed(0);setRecording(true);setVoice(!video);
   }catch(e){release();setReady(false);if(active.current)setError((e as Error).message);}
   finally{locked.current=false;if(active.current)setBusy(false);}
 }
 function stop(){if(recorder.current?.state==='recording')recorder.current.stop();}
 useEffect(()=>{
   if(!recording)return;
   const started=Date.now();
   const tick=setInterval(()=>setElapsed(Math.min(characterVoiceLimits.maxSeconds,Math.floor((Date.now()-started)/1000))),250);
   const timer=setTimeout(stop,characterVoiceLimits.maxSeconds*1000);
   return ()=>{clearInterval(tick);clearTimeout(timer);};
 },[recording]);
 function updateSlot(index:number,asset:UIAsset|null){
   focusSlot.current=index;
   setError('');
   if(index===-1){setAudio(asset);return;}
   if(index===0&&images[0]?.id!==asset?.id)setClip(null);
   setImages(old=>old.map((a,i)=>i===index?asset:a));
 }
 async function submit(){
   if(!images[0]||!consent||locked.current||recording)return;locked.current=true;setBusy(true);setError('');
   try{await api('/api/commerce/characters',{images:images.map(x=>x?.id||null),audioId:audio?.id||null,videoId:clip?.id||null,consent,group});await runtime.refresh();if(active.current)saved();}
   catch(e){if(active.current)setError((e as Error).message);}
   finally{locked.current=false;if(active.current)setBusy(false);}
 }
 const label=camera?'录制视频创建':'选择图片创建';
 return <dialog ref={dialog} className={'cs-character-dialog'+(camera?' cs-character-camera':'')} aria-label={label} onCancel={e=>{e.preventDefault();if(slot!==null)setSlot(null);else if(!busy)close();}}>
 {camera?<><button aria-label="退出录制" className="cs-camera-exit" onClick={close} disabled={busy}><X size={20}/></button><video ref={preview} muted autoPlay playsInline hidden={!ready}/><div className="cs-camera-controls">{!ready?<><p>{error||'正在检查摄像头和麦克风…'}</p>{error&&<button onClick={()=>void connect(true)}>点击重试</button>}</>:<><p>请面对摄像头，清晰读出 123 456 789</p><button onClick={()=>recording?stop():void begin(true)} disabled={busy||recording&&elapsed<characterVoiceLimits.minSeconds}>{recording?'完成录制 · '+elapsed+' 秒':'开始录制'}</button>{error&&<p role="alert">{error}</p>}</>}</div></>:<>
 <header><h2>选择图片创建</h2><button aria-label="关闭" onClick={close} disabled={busy}><X size={17}/></button></header>
 <section className="cs-character-slots" aria-label="角色图片">{characterImageSlots.map((name,i)=><div key={i}><button ref={el=>{photoButtons.current[i]=el;}} className="cs-character-photo" title={images[i]?'替换'+name:undefined} disabled={busy||recording} onClick={()=>setSlot(i)} aria-label={'选择'+name+(i>2?' '+(i-2):'')}>{images[i]?<img src={images[i]!.url} alt={name}/>:<img className="cs-character-placeholder" src={observed.upload} alt=""/>}<Upload size={17} className="cs-character-upload"/></button>
    {images[i]&&<button type="button" aria-label={'移除'+name+(i>2?' '+(i-2):'')} className="cs-character-unlink" disabled={busy||recording} onClick={()=>updateSlot(i,null)}><X size={13}/></button>}
    <small>{name}{i>0?'（可选）':''}</small></div>)}</section>
 <section ref={soundBox} aria-label="角色声音" className="cs-character-voice">
   {audio?<RoleVoicePlayer key={audio.id} audio={audio} disabled={busy||recording} remove={()=>updateSlot(-1,null)} replace={()=>setSlot(-1)}/>:
   <div className="cs-character-audio">
     <button disabled={busy||recording&&(!voice||elapsed<characterVoiceLimits.minSeconds)} onClick={()=>voice?stop():void begin(false)}>
       {voice?<Square size={14}/>:<Mic size={14}/>} {voice?'完成录音 · '+elapsed+' 秒':'录制声音'}
     </button>
     <button disabled={busy||recording} onClick={()=>setSlot(-1)}><Folder size={14}/> 选择音频</button>
   </div>}
   {voice&&<p aria-live="polite">请读出下方文字　123 456 789　（4 至 10 秒）</p>}
   {clip&&!audio&&<p>将从角色录像提取前 10 秒的声音，你也可以选择其他音频。</p>}
 </section>
 <label className="cs-character-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>我确认对提交的人脸、形象和声音拥有使用权或已获得授权，同意保存为本账号的角色参考素材。</label>
 {error&&<p role="alert">{error}</p>}
 <footer><GroupField value={group} disabled={busy||recording} onChange={setGroup}/><small>仅自己可见</small><button disabled={!images[0]||!consent||busy||recording} onClick={()=>void submit()}><Check size={14}/>{busy?'正在保存':'创建角色'}</button></footer>
 {slot!==null&&<AssetPicker key={slot} directorPicker profilePicker runtime={runtime} existing={[]} slot={{id:'character-reference',label:slot===-1?'声音':characterImageSlots[slot],min:1,max:1,kinds:[slot===-1?'audio':'image']}} onClose={()=>setSlot(null)} onSelect={assets=>{const asset=assets[0];if(asset)updateSlot(slot,asset);setSlot(null);}}/>}</>}
 </dialog>;
}
