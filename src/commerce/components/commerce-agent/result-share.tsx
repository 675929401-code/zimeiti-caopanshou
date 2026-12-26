'use client';
import {useEffect,useRef,useState} from 'react';
import {Share2} from 'lucide-react';
import './result-share.css';

const formats:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/mp4':'m4a'};
const maxBytes=64*1024*1024;

// Sharing an authenticated asset URL would expose an unusable link. The recipient
// gets only the selected file. Preparing and opening the system sheet are separate
// gestures so a slow download cannot consume the browser's activation window.
export function ResultShare({id}:{id:string}){
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef<AbortController|null>(null);
  const [file,setFile]=useState<File|null>(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
  const url='/api/commerce/assets/'+encodeURIComponent(id);
  function reset(){pending.current?.abort();pending.current=null;setFile(null);setNote('');setBusy(false);}
  useEffect(()=>()=>pending.current?.abort(),[id]);
  async function prepare(){
    reset();dialog.current?.showModal();
    if(!navigator.share||!navigator.canShare){setNote('当前浏览器不支持系统分享，请下载原文件后发送。');return;}
    const op=new AbortController();pending.current=op;setBusy(true);
    try{
      const res=await fetch(url,{signal:op.signal,cache:'no-store',redirect:'error'});
      if(!res.ok)throw Error('原文件无法读取，请刷新后重试。');
      const ext=formats[(res.headers.get('content-type')||'').split(';')[0].toLowerCase().trim()];
      const size=Number(res.headers.get('content-length'));
      if(!ext||!size||size>maxBytes){await res.body?.cancel();throw Error('该文件适合下载后发送。');}
      const blob=await res.blob();
      if(op.signal.aborted)return;
      if(blob.size!==size)throw Error('文件不完整，请重新读取。');
      const asset=new File([blob],'带货作品.'+ext,{type:blob.type});
      if(!navigator.canShare({files:[asset]}))throw Error('系统不支持分享此格式，请下载后发送。');
      setFile(asset);
    }catch(error){if(!op.signal.aborted)setNote(error instanceof TypeError?'准备文件失败，请下载后发送。':(error as Error).message);}
    finally{if(!op.signal.aborted)setBusy(false);}
  }
  async function share(){
    if(!file||busy)return;
    setBusy(true);
    try{await navigator.share({files:[file]});dialog.current?.close();}
    catch(e){setNote((e as Error).name==='AbortError'?'已取消分享。':'系统未能分享，请下载后发送。');}
    finally{setBusy(false);}
  }
  return <><button type="button" className="ca-share-result" onClick={()=>void prepare()}><Share2 size={14}/>分享作品</button>
    <dialog className="ca-file-delivery" ref={dialog} aria-label="分享作品" onClose={reset}>
      <strong>分享作品</strong>
      <p>仅发送这份成品，不包含提示词、参考素材和账号信息。</p>
      <p role="status">{busy?'正在准备文件…':note||file?.name}</p>
      <footer><button type="button" onClick={()=>dialog.current?.close()}>关闭</button>
      <a href={url+'?download=1'} download>下载原文件</a>
      {file&&<button type="button" disabled={busy} onClick={()=>void share()}>打开系统分享</button>}</footer>
    </dialog></>;
}
