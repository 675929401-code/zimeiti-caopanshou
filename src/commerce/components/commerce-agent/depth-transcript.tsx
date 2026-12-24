'use client';
import {useEffect,useRef,useState} from 'react';
import {parseSubtitles} from '../../shared/member-captions';
import {api} from './runtime-ui';

const endpoint='/api/commerce/studio/captions';

type Props = {assetId:string;disabled?:boolean} & (
  {type:'source';hasText:boolean;onUse:(text:string)=>void} |
  {type:'result';script:string}
);

// Recognition is an editable suggestion. The saved take and the receipt stay immutable.
export function transcriptText(srt:string) {
  return parseSubtitles(srt).map(row=>row.text).join('\n');
}

export function DepthTranscript(props:Props) {
  const [ready,setReady]=useState(false);
  const [text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [expanded,setExpanded]=useState(false);
  const active=useRef(false),lock=useRef(false);
  useEffect(()=>{
    let live=true;
    active.current=true;
    void api<{recognitionReady:boolean}>(endpoint).then(r=>{
      if(live)setReady(r.recognitionReady===true);
    }).catch(()=>{ /* Keep manual editing and download available. */ });
    return ()=>{live=false;active.current=false;};
  },[]);
  async function recognize() {
    if(lock.current||!ready||props.disabled)return;
    if(text){setExpanded(!expanded);return;}
    lock.current=true;setBusy(true);setError('');
    try{
      const data=await api<{srt:string}>(endpoint,{action:'recognize',assetId:props.assetId,language:'auto',highlight:''});
      if(active.current){setText(transcriptText(data.srt));setExpanded(true);}
    }catch(e){if(active.current)setError(e instanceof Error?e.message:'未识别到可读语音，请手动核对。');}
    finally{lock.current=false;if(active.current)setBusy(false);}
  }
  const source=props.type==='source';
  if(!ready)return null;
  return <section className="ca-depth-transcript" aria-label={source?'原片语音识别':'成片台词核对'}>
    <button type="button" disabled={props.disabled||busy} onClick={()=>void recognize()} aria-expanded={expanded}>
      {busy?'正在识别语音…':expanded?'收起识别稿':source?'识别原片口播':'核对成片口播'}
    </button>
    {error&&<small role="alert">{error}</small>}
    {expanded&&text&&<div>
      {props.type==='result'&&<><b>生成时的终稿</b><p>{props.script}</p></>}
      <b>{source?'整段原片识别稿':'成片识别稿'}</b>
      <p>{text}</p>
      <small>识别可能有误，请播放视频核对用词和停顿。</small>
      {props.type==='source'&&(text.length>2000?<small>识别稿超过 2000 字，请复制需要的段落。</small>:
        <button type="button" disabled={props.disabled} onClick={()=>{props.onUse(text);setExpanded(false);}}>
          {props.hasText?'替换原文并清空改写稿':'填入改写原文'}
        </button>)}
    </div>}
  </section>;
}
