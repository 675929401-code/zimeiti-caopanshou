'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Check,Heart,LoaderCircle,Pause,Play,Search} from 'lucide-react';
import VoiceRecord from '@/components/vs/VoiceRecord';
import {useVoiceFavorites} from '@/hooks/use-voice-favorites';
import {readBrowserWorkbenchIdentity} from '@/lib/workbench-user-storage';
import {loadPreview} from '@/lib/vs/preview-cache';
import {TTS3_MODEL} from '@/lib/vs/advanced-voice-config';
import {referenceVoiceName} from './video-sound-summary';
import {emptyVoiceFilters,filterLibrary,voiceAge,voiceAges,voiceAvailable,voiceGender,voiceGenders,voiceUses,voiceLanguage,isJimengPreset,type LibraryVoice,type VoiceFilters} from '../../shared/voice-library';
import {api,type UIAsset} from './runtime-ui';
import {VoiceSynthesisStudio} from './voice-synthesis-studio';
import './shared-voice-library.css';

function release(url:string){if(url.startsWith('blob:'))URL.revokeObjectURL(url);}
function detach(audio:HTMLAudioElement|null){
 if(!audio)return;
 audio.pause();
 release(audio.getAttribute('src')||'');
 audio.removeAttribute('src');audio.load();
}
function clock(seconds:number){return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');}

export function SharedVoiceLibrary({onBack,onUse}:{onBack:()=>void;onUse:(asset:UIAsset)=>string|void}){
 const [owner]=useState(()=>readBrowserWorkbenchIdentity());
 const {favorites,favoriteError,toggleFavorite}=useVoiceFavorites(owner?.userId||'',owner?.token);
 const [voices,setVoices]=useState<LibraryVoice[]>([]);
 const [loading,setLoading]=useState(true),[revision,setRevision]=useState(0),[error,setError]=useState('');
 const [notice,setNotice]=useState(''),[tab,setTab]=useState<'all'|'jimeng'|'tts3'|'starred'>('all');
 const favoriteTab=tab==='starred';
 const [filters,setFilters]=useState<VoiceFilters>({...emptyVoiceFilters,onlyReady:true});
 const [chosen,setChosen]=useState<LibraryVoice|null>(null);
 const [active,setActive]=useState(''),[waiting,setWaiting]=useState(false),[playing,setPlaying]=useState(false);
 const [elapsed,setElapsed]=useState(0),[duration,setDuration]=useState(0);
 const player=useRef<HTMLAudioElement>(null),ticket=useRef(0),dialog=useRef<HTMLDivElement>(null);
 const cards=useRef<HTMLDivElement>(null),position=useRef(0),lastChoice=useRef('');
 const presets=useMemo(()=>voices.filter(isJimengPreset),[voices]);
 const flagship=useMemo(()=>voices.filter(v=>v.modelId===TTS3_MODEL),[voices]);
 const languages=useMemo(()=>Array.from(new Set(voices.map(voiceLanguage))),[voices]);
 const results=useMemo(()=>filterLibrary(tab==='tts3'?flagship:tab==='jimeng'?presets:voices,{...filters,onlyReady:false},favoriteTab?favorites:undefined),[voices,presets,flagship,tab,filters,favoriteTab,favorites]);
 const readyResults=useMemo(()=>results.filter(voiceAvailable),[results]);
 const visible=filters.onlyReady?readyResults:results;
 const count=readyResults.length;
 const duplicateNames=useMemo(()=>{
   const seen=new Set<string>(),duplicates=new Set<string>();
   for(const v of visible){
     const name=referenceVoiceName(v.name);
     if(seen.has(name))duplicates.add(name);
     seen.add(name);
   }
   return duplicates;
 },[visible]);
 useEffect(()=>{
   let live=true;
   void api<{voices:LibraryVoice[]}>('/api/commerce/voice-synthesis?action=catalog').then(data=>{
     if(live){setVoices(data.voices||[]);setError('');}
   }).catch(()=>{if(live)setError('暂时无法读取音色，请检查连接后重试。');})
    .finally(()=>{if(live)setLoading(false);});
   return()=>{live=false;};
 },[revision]);
 useEffect(()=>{
   dialog.current?.focus({preventScroll:true});
   if(!chosen&&cards.current){
     cards.current.scrollTop=position.current;
     const button=Array.from(cards.current.querySelectorAll<HTMLButtonElement>('[data-voice-choice]')).find(b=>b.dataset.voiceChoice===lastChoice.current);
     button?.focus({preventScroll:true});
     button?.closest('article')?.scrollIntoView({block:'nearest',inline:'nearest'});
   }
   const element=player.current;
   return()=>{ticket.current++;detach(element);};
 },[chosen]);
 useEffect(()=>{
   if(!notice)return;
   const timer=window.setTimeout(()=>setNotice(''),4500);
   return()=>window.clearTimeout(timer);
 },[notice]);
 function stop(){
   ticket.current++;detach(player.current);setActive('');setWaiting(false);setPlaying(false);setElapsed(0);setDuration(0);
 }
 function update(values:Partial<VoiceFilters>){
   stop();setNotice('');setFilters(old=>({...old,...values}));cards.current?.scrollTo(0,0);
 }
 function back(){stop();setNotice('');if(chosen)setChosen(null);else onBack();}
 async function audition(v:LibraryVoice){
   const audio=player.current;
   if(!audio)return;
   setNotice('');
   if(active===v.voiceId&&!waiting&&audio.hasAttribute('src')){
     if(!audio.paused){audio.pause();return;}
     const current=ticket.current;
     try{await audio.play();}catch{if(current===ticket.current){stop();setNotice('试听中断，请重试。');}}
     return;
   }
   stop();const current=ticket.current;setActive(v.voiceId);setWaiting(true);
   try{
     const audioUrl=v.modelId===TTS3_MODEL&&v.demoUrl?.startsWith('https://portal.volccdn.com/')?v.demoUrl:(await loadPreview(v.speakerId,v.category)).audioUrl;
     if(current!==ticket.current){release(audioUrl);return;}
     audio.src=audioUrl;await audio.play();
   }catch(reason){
     if(current===ticket.current){stop();setNotice(reason instanceof Error&&reason.message.includes('频繁')?'试听请求频繁，请稍后重试。':'此音色暂时无法试听，请稍后重试。');}
   }finally{if(current===ticket.current)setWaiting(false);}
 }
 return <div className="ca-library-backdrop">
  <div role="dialog" aria-modal="true" aria-label={chosen?'共用音色配音':'共用音色'} ref={dialog} tabIndex={-1} className="ca-shared-voices" onKeyDown={event=>{
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(chosen)dialog.current?.querySelector<HTMLButtonElement>('.ca-voice header button')?.click();else back();
    }
    if(event.key!=='Tab')return;
    const list=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],audio[controls]')).filter(n=>n.offsetParent!==null);
    if(event.shiftKey&&(document.activeElement===list[0]||document.activeElement===dialog.current)){event.preventDefault();list.at(-1)?.focus();}
    else if(!event.shiftKey&&document.activeElement===list.at(-1)){event.preventDefault();list[0]?.focus();}
  }}>
   {chosen?<div className="ca-vl-studio">
    {notice&&<div className="ca-vl-message" role="status">{notice}</div>}
    <VoiceSynthesisStudio initialVoiceId={chosen.voiceId} onBack={back} onNotice={setNotice} onUseAudio={asset=>{
       if(readBrowserWorkbenchIdentity()?.userId!==owner?.userId){setNotice('登录账号已变化，请重新打开素材库。');return;}
       const issue=onUse(asset);if(issue)setNotice(issue);
    }}/>
   </div>:<>
    <div className="ca-vl-top"><button type="button" onClick={back} aria-label="返回添加声音"><ArrowLeft size={18}/></button>
     <h2>共用音色</h2><span>{voices.length} 款 · {languages.length} 种语言</span>
     <label><Search size={16}/><input type="search" aria-label="搜索音色" placeholder="搜索音色名、风格或用途" value={filters.keyword} onChange={e=>update({keyword:e.target.value})}/></label>
    </div>
    <div className="ca-vl-controls">
     <div className="ca-vl-tabs">{([['all','全部音色'],['jimeng','即梦同款 '+presets.length],...(flagship.length?[['tts3','特色音色 '+flagship.length] as const]:[]),['starred','我的收藏']] as const).map(([key,label])=>
       <button type="button" key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);update({onlyReady:key!=='starred'&&key!=='tts3'});}}>{label}</button>)}</div>
     {([['gender','性别',voiceGenders],['age','年龄',voiceAges],['language','语种',languages],['use','用途',voiceUses]] as const).map(([k,label,options])=>
      <select key={k} aria-label={label} value={filters[k]} onChange={e=>update({[k]:e.target.value})}>
       <option value="">全部{label}</option>{options.map(item=><option key={item}>{item}</option>)}
      </select>)}
     <button type="button" className="ca-vl-ready" aria-pressed={filters.onlyReady} onClick={()=>update({onlyReady:!filters.onlyReady})}>{filters.onlyReady&&<Check size={13}/>}可合成 {count}</button>
     <button type="button" onClick={()=>update({...emptyVoiceFilters,onlyReady:tab==='all'||tab==='jimeng'})}>重置</button>
    </div>
    <audio ref={player} preload="none" onLoadedMetadata={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d))setDuration(d);}}
     onTimeUpdate={e=>setElapsed(e.currentTarget.currentTime||0)} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
     onEnded={()=>setPlaying(false)}/>
    {(notice||favoriteError)&&<div className="ca-vl-message" role="status">{notice||favoriteError}</div>}
    <div className="ca-vl-list" ref={cards}>
     {loading?<p role="status">正在读取音色…</p>:error?<p role="alert">{error}<button type="button" onClick={()=>{setLoading(true);setRevision(n=>n+1);}}>重新读取</button></p>:
      !visible.length?<p>{favoriteTab&&!voices.some(v=>favorites.has(v.speakerId))?'还没有收藏这里的音色':'没有符合条件的音色'}<button type="button" onClick={()=>{setTab('all');update(emptyVoiceFilters);}}>查看全部</button></p>:
      visible.map(v=>{
       const star=favorites.has(v.speakerId),current=active===v.voiceId,ready=voiceAvailable(v),age=voiceAge(v);
       const lang=voiceLanguage(v),gender=voiceGender(v);
       const plain=v.description.endsWith(' · '+v.category);
       const attributes=[gender,age==='未标注'?'':age,lang].filter(Boolean).join(' · ');
       const summary=plain?attributes:v.description||v.tags?.join(' · ')||v.category||lang;
       const category=v.category==='热门推荐'?'推荐':v.category;
       const label=ready?'制作参考音':v.available&&v.priceConfigured?'仅报价':'暂不可用';
       const shortName=referenceVoiceName(v.name);
       const displayName=duplicateNames.has(shortName)?shortName+(v.modelId===TTS3_MODEL?' · 特色':' · 常用'):shortName;
       return <article key={v.voiceId} data-playing={current&&playing}>
        <button type="button" className="ca-vl-play" aria-label={(current&&playing?'暂停试听 ':'试听 ')+displayName} disabled={current&&waiting} onClick={()=>void audition(v)}>
          <VoiceRecord speaker={v.speakerId} playing={current&&playing}>
           {current&&waiting?<LoaderCircle size={14} className="ca-spin"/>:current&&playing?<Pause size={12} fill="currentColor"/>:<Play size={12} fill="currentColor" style={{marginLeft:1}}/>}
          </VoiceRecord>
        </button>
        <div className="ca-vl-title">
         <h3 title={displayName}>{displayName}</h3>
         <button type="button" aria-pressed={star} aria-label={(star?'取消收藏 ':'收藏 ')+displayName} onClick={()=>{if(favoriteTab&&current)stop();void toggleFavorite(v);}}><Heart size={17} fill={star?'currentColor':'none'}/></button>
        </div>
        {current&&duration>0?<div className="ca-vl-progress"><input type="range" aria-label={'试听进度 '+displayName} min={0} max={duration} step={0.01} value={Math.min(elapsed,duration)} onChange={e=>{const t=Number(e.target.value);if(player.current)player.current.currentTime=t;setElapsed(t);}}/><span>{clock(elapsed)} / {clock(duration)}</span></div>:
         <p title={summary}>{summary}</p>}
        <div className="ca-vl-bottom"><span title={plain?category:[attributes,category].filter(Boolean).join(' · ')}>{plain?category:[attributes,category].filter(Boolean).join(' · ')}</span>
          <button type="button" disabled={!v.available||!v.priceConfigured} data-ready={ready} data-voice-choice={v.voiceId} aria-label={label+' '+displayName}
           onClick={()=>{position.current=cards.current?.scrollTop||0;lastChoice.current=v.voiceId;stop();setNotice('');setChosen(v);}}>{label}</button>
        </div>
       </article>;
      })}
    </div>
    <div className="ca-vl-footer"><span>当前 {visible.length} 款</span><span>试听用于选音色。制作参考音单独计费，视频由所选视频模型生成。</span></div>
   </>}
  </div>
 </div>;
}
