'use client';

import {useEffect,useRef,useState} from 'react';

async function wavFile(blob:Blob){
  const rate=24000;
  const decoder=new OfflineAudioContext(1,1,rate);
  const audio=await decoder.decodeAudioData(await blob.arrayBuffer());
  if(audio.duration<0.5)throw Error('录音过短，请至少录制半秒。');
  const samples=audio.getChannelData(0);
  const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);
  function text(start:number,value:string){
    for(let i=0;i<value.length;i++)view.setUint8(start+i,value.charCodeAt(i));
  }
  text(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);text(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,'data');view.setUint32(40,buffer.byteLength-44,true);
  samples.forEach((sample,i)=>view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sample))*32767),true));
  return new File([buffer],'带货口播.wav',{type:'audio/wav'});
}

export function CommerceRecorder({disabled,onUse,className}:{disabled:boolean;onUse:(file:File)=>void;className:string}){
  const modal=useRef<HTMLDialogElement>(null);
  const current=useRef<MediaRecorder|null>(null);
  const sequence=useRef(0);
  const [stage,setStage]=useState<'idle'|'opening'|'recording'|'preparing'|'preview'>('idle');
  const [preview,setPreview]=useState<{url:string;file:File}|null>(null);
  const [error,setError]=useState('');
  const [elapsed,setElapsed]=useState(0);
  function release(){
    sequence.current++;
    const recorder=current.current;
    current.current=null;
    if(recorder&&recorder.state!=='inactive')recorder.stop();
    recorder?.stream.getTracks().forEach(track=>track.stop());
  }
  function reset(){
    release();setPreview(null);setStage('idle');setElapsed(0);setError('');
  }
  function closeRecording(){
    reset();
    modal.current?.close();
  }
  useEffect(()=>()=>release(),[]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  useEffect(()=>{
    if(stage!=='recording')return;
    const start=Date.now();
    const timer=setInterval(()=>{
      const seconds=Math.floor((Date.now()-start)/1000);
      setElapsed(seconds);
      if(seconds>=300&&current.current?.state==='recording')current.current.stop();
    },250);
    return()=>clearInterval(timer);
  },[stage]);
  async function begin(){
    reset();
    if(!modal.current?.open)modal.current?.showModal();
    const id=sequence.current;
    setStage('opening');
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
      if(id!==sequence.current){stream.getTracks().forEach(track=>track.stop());return;}
      const recorder=new MediaRecorder(stream),chunks:Blob[]=[];
      current.current=recorder;
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      recorder.onerror=()=>{if(id===sequence.current){reset();setError('录音中断，请重新录制。');}};
      recorder.onstop=async()=>{
        recorder.stream.getTracks().forEach(track=>track.stop());
        if(id!==sequence.current)return;
        setStage('preparing');
        try{
          const file=await wavFile(new Blob(chunks,{type:recorder.mimeType}));
          if(id!==sequence.current)return;
          setPreview({file,url:URL.createObjectURL(file)});setStage('preview');
        }catch(e){
          if(id===sequence.current){setStage('idle');setError((e as Error).message.includes('过短')?'录音过短，请重新录制。':'无法读取录音，请重录或上传现成音频。');}
        }
      };
      recorder.start(1000);setStage('recording');
    }catch{
      stream?.getTracks().forEach(track=>track.stop());
      if(id===sequence.current){setError('无法使用麦克风，请检查浏览器权限或上传音频文件。');setStage('idle');}
    }
  }
  return <>
    <button className={className} type="button" disabled={disabled} onClick={()=>void begin()}>直接录音</button>
    <dialog ref={modal} onCancel={reset} onClose={()=>{if(!modal.current?.open)reset();}} aria-label="录制口播" style={{margin:'auto',border:0,borderRadius:16,padding:24,maxWidth:'92vw',width:380,color:'var(--foreground, #192437)'}}>
      <strong>录制口播</strong>
      <p role="status">{stage==='opening'?'正在连接麦克风…':stage==='recording'?'已录制 '+elapsed+' 秒，最长 5 分钟':stage==='preparing'?'正在准备试听…':preview?'试听后可将这段录音用作配音。':error}</p>
      {preview&&<audio controls src={preview.url} aria-label="试听录音" style={{width:'100%'}}/>}
      <div style={{display:'flex',gap:12,alignItems:'center',marginTop:16,flexWrap:'wrap'}}>
        <button type="button" onClick={closeRecording}>取消</button>
        {stage==='recording'&&<button type="button" className={className} onClick={()=>{if(current.current?.state==='recording')current.current.stop();}}>停止录音</button>}
        {(stage==='idle'||stage==='preview')&&<button type="button" onClick={()=>void begin()}>重新录制</button>}
        {preview&&<button type="button" disabled={disabled} className={className} onClick={()=>{closeRecording();onUse(preview.file);}}>使用录音</button>}
      </div>
    </dialog>
  </>;
}
