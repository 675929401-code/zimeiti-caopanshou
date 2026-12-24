'use client';
import {useEffect,useRef,useState} from 'react';
import {beatRoles,copyCueLabels} from '../../shared/reference-copy';
import {AssetPicker} from './asset-picker';
import {ReferenceAudioDraft} from './reference-audio-draft';
import {api,type Runtime} from './runtime-ui';
import type {AssistSession} from '../../server/prompt-assist';
const seconds = (time: number) => Number(time.toFixed(2));

function ReportDownload({id,revision,hasAnalysis,disabled,unsaved}:{
 id:string;revision:number;hasAnalysis:boolean;disabled:boolean;unsaved:boolean;
}){
 const [result,setResult]=useState<{name:string;url:string}>();
 const [busy,setBusy]=useState(false),[error,fail]=useState('');
 const lock=useRef(false);
 async function create(){
  if(unsaved||disabled||lock.current)return;
  lock.current=true;setBusy(true);fail('');
  try{
   const r=await api<{asset:{name:string;url:string}}>('/api/commerce/prompt-assist',{action:'export-report',id,revision});
   setResult(r.asset);
  }catch(e){fail((e as Error).message);}
  finally{lock.current=false;setBusy(false);}
 }
 return <div>
  <div className="ca-reference-actions">
   {result&&!unsaved?<a href={result.url+'?download=1'} download={result.name}>下载 Word 报告</a>:
     <button type="button" disabled={busy||disabled||unsaved} onClick={()=>void create()}>{busy?'正在整理画面…':hasAnalysis?'导出拆解报告':'导出画面报告'}</button>}
  </div>
  <small className="ca-assist-muted" role="status">{unsaved?'请先保存当前步骤再导出。':result?'报告已存入资产库，可在文档里重新下载。':
    hasAnalysis?'免费导出已保存的镜头拆解、原文与画面，无需再次生成。':'免费导出带时间点的原片截图、转场提示和已核对的原文。语义拆解需另行确认费用。'}</small>
  {error&&<p role="alert">{error}</p>}
 </div>;
}

export function ReferenceVideoPanel({runtime,session,disabled,copy,onCopy,onSelect,onRemove,onPrepare,onBreakdown}:{runtime:Runtime;session:Omit<AssistSession,'owner'>;disabled:boolean;copy:string;onCopy:(text:string)=>void;onSelect:(id:string)=>void;onRemove:()=>void;onPrepare:()=>void;onBreakdown:()=>void}){
 const [picker,setPicker]=useState(()=>typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('pickSource')==='1'),[playing,setPlaying]=useState(false),[expanded,setExpanded]=useState(false),[remove,setRemove]=useState(false),overlay=useRef<HTMLDivElement>(null);const source=session.referenceVideo,preparation=session.preparation,evidence=preparation?.evidence;
 const transitionScan=evidence?.transitionScan;
 const transitionWindows=transitionScan?.status==='complete'?transitionScan.windows:undefined;
 const transitionUnavailable=(transitionScan?.status??session.breakdown?.transitionScan)==='unavailable';
 useEffect(()=>{if(!playing&&!expanded&&!remove)return;const previous=document.activeElement as HTMLElement;overlay.current?.focus();return()=>previous?.focus();},[playing,expanded,remove]);
 useEffect(()=>{setPlaying(false);setExpanded(false);setRemove(false);},[source?.assetId]);
 const closeOverlay=(e:React.KeyboardEvent,close:()=>void)=>{if(e.key==='Escape'){e.stopPropagation();close();}};
 return <section className="ca-reference-panel" aria-label="参考视频生成脚本"><div className="ca-reference-columns"><div><header><strong>参考视频</strong>{source&&<button disabled={disabled} onClick={()=>setRemove(true)}>移除</button>}</header>{source?<><button className="ca-reference-video" onClick={()=>setPlaying(true)}><video src={'/api/commerce/assets/'+source.assetId} muted preload="metadata"/><span>播放参考视频</span></button><p>{source.fileName}</p><button disabled={disabled} onClick={()=>setPicker(true)}>更换参考视频</button></>:<button className="ca-reference-upload" disabled={disabled} onClick={()=>setPicker(true)}>选择或上传参考视频</button>}<p className="ca-assist-muted">可从素材库选原片，或上传视频文件。建议 30 秒以内，最长 60 秒。读取会选取代表画面，确认拆解费用后才分析。</p></div><div><header><strong>{source?'分析结果':'上传指引'}</strong>{session.breakdown&&<button onClick={()=>setExpanded(true)}>放大分析</button>}</header>{!source?<ul><li>画面清晰，便于识别商品和字幕。</li><li>保留完整开场、展示与结尾。</li><li>迁移镜头和节奏，商品事实使用你已确认的素材。</li></ul>:session.breakdown?<div className="ca-reference-analysis"><ol aria-label="校准后的镜头时间轴">{session.breakdown.shots.map((shot,i)=><li key={i}><strong>{seconds(shot.start)}–{seconds(shot.end)} 秒</strong> · {shot.action}</li>)}</ol><p>参考 {seconds(session.breakdown.sourceDurationSeconds)} 秒 → 新脚本 {session.videoSettings.duration} 秒</p></div>:preparation?.status==='failed'?<p role="alert">{preparation.error}</p>:preparation?.status==='queued'||preparation?.status==='running'?<p role="status">正在本地读取视频、提取画面和音轨信息…</p>:evidence?<p>已读取 {seconds(evidence.durationSeconds)} 秒视频及 {evidence.frames.length} 张参考画面，可以查看拆解费用。</p>:<p>先读取视频，再确认拆解费用。</p>}
 {(evidence||session.breakdown)&&<div className="ca-assist-muted" role="status" aria-label="转场检测">
  {transitionUnavailable?<p>转场检测暂不可用，剪接方式请结合原片核对。</p>:transitionWindows===undefined?
   <p>该项目未保留转场检测明细，可播放原片核对。</p>:transitionWindows.length===0?
   <p>转场检测完成，未发现疑似叠化。</p>:<>
    <p>检测到 {transitionWindows.length} 处疑似叠化，请对照原片核对。</p>
    <ul>{transitionWindows.map(({start,end},index)=><li key={index}>{seconds(start)}–{seconds(end)} 秒</li>)}</ul>
   </>}
 </div>}
 {evidence?.hasAudioTrack&&source&&<ReferenceAudioDraft key={evidence.id} projectId={session.id} assetId={source.assetId} duration={evidence.durationSeconds} disabled={disabled} hasCopy={!!copy.trim()} onCopy={onCopy}/>}
 {evidence&&<label>已核对的原文（可选）<textarea aria-label="已核对的原文" rows={4} maxLength={6000} disabled={disabled} value={copy} onChange={e=>onCopy(e.target.value)} placeholder={'0-3 | 口播 | 填写这一段的实际台词\n3-5 | 字幕 | 填写画面上的文字'}/><small>每行填写起止秒数、口播、字幕、配乐或音效，以及对应文字或声音说明。留空时只分析画面。</small></label>}
 {session.breakdown?.semantics&&<section aria-label="语义拆解"><h3>语义拆解</h3>{session.breakdown.semantics.length===0?<p>目前的原文和画面不足以支持分段判断。</p>:session.breakdown.semantics.map((beat,i)=>{const shot=session.breakdown!.shots[beat.shotIndex];return <article key={i}><strong>{seconds(shot.start)}–{seconds(shot.end)} 秒 · {beatRoles[beat.role]}</strong><p>{beat.explanation}</p>{session.breakdown!.confirmedCues?.filter(cue=>beat.cueIds.includes(cue.id)).map(cue=><blockquote key={cue.id}>{copyCueLabels[cue.source]} · {cue.text}</blockquote>)}{beat.frameIds.length>0&&<small>画面依据 · {shot.action}</small>}</article>;})}</section>}
 {evidence&&<p className="ca-reference-audio">{evidence.hasAudioTrack?'视频有音轨，已核对的条目可作为拆解依据。':'已探测到视频没有音轨。'}{evidence.blackTail?' 末尾检测到黑色画面，原片未裁切。':''}</p>}
 {source&&<div className="ca-reference-actions">{preparation?.status!=='succeeded'&&<button disabled={disabled} onClick={onPrepare}>{preparation?.status==='failed'?'重新读取视频':'读取视频'}</button>}<button disabled={disabled||preparation?.status!=='succeeded'} onClick={onBreakdown}>{session.breakdown?'重新拆解参考视频':'查看参考视频拆解费用'}</button></div>}</div></div>
 {source&&evidence&&preparation?.status==='succeeded'&&<ReportDownload key={session.id+':'+session.revision} id={session.id} revision={session.revision}
   disabled={disabled} unsaved={copy.trim()!==(session.confirmedCopy||'').trim()} hasAnalysis={!!session.breakdown}/>}
 {picker&&<AssetPicker runtime={runtime} slot={{id:'creative-reference-video',label:'参考视频',min:1,max:1,kinds:['video']}} existing={[]} onSelect={items=>{if(items[0])onSelect(items[0].id);setPicker(false);}} onClose={()=>setPicker(false)}/>}
 {playing&&source&&<div ref={overlay} className="ca-reference-overlay" role="dialog" aria-modal="true" aria-label="播放参考视频" tabIndex={-1} onKeyDown={e=>closeOverlay(e,()=>setPlaying(false))}><div><button onClick={()=>setPlaying(false)}>关闭播放</button><video key={source.assetId} src={'/api/commerce/assets/'+source.assetId} controls autoPlay/></div></div>}
 {expanded&&session.breakdown&&<div ref={overlay} className="ca-reference-overlay" role="dialog" aria-modal="true" aria-label="参考视频分析结果" tabIndex={-1} onKeyDown={e=>closeOverlay(e,()=>setExpanded(false))}><div><button onClick={()=>setExpanded(false)}>关闭分析</button>{session.breakdown.shots.map((s,i)=><article key={i}><h3>{seconds(s.start)}–{seconds(s.end)} 秒</h3><p>{s.action}</p><p>可见字幕：{s.visualText||'未读到明确字幕'}</p><p>{s.camera} {s.transition}</p></article>)}<p>{session.breakdown.confirmedCues?.some(cue=>cue.source!=='subtitle')?'请结合已核对的声音条目查看镜头。':'语音与配乐尚未核对。'}</p>{session.breakdown.uncertainties.map((u,i)=><p key={i}>{u}</p>)}</div></div>}
 {remove&&<div ref={overlay} className="ca-reference-overlay" role="alertdialog" aria-modal="true" aria-label="移除参考视频" tabIndex={-1} onKeyDown={e=>closeOverlay(e,()=>setRemove(false))}><div><h3>确定移除视频？</h3><p>商品分析和手写补充保留；当前拆解和脚本会失效，历史任务仍保留。</p><button onClick={()=>setRemove(false)}>取消</button><button disabled={disabled} onClick={()=>{onRemove();setRemove(false);}}>确定移除</button></div></div>}
 </section>;
}
