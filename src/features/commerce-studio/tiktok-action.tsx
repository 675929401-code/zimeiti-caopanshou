'use client';
import {useRef,useState} from 'react';
import {api,type Runtime,type UIAsset} from '@/commerce/components/commerce-agent/runtime-ui';

export function TikTokAction({runtime,text,setText}:{runtime:Runtime;text:string;setText:(s:string)=>void}){
 const [busy,wait]=useState(false),[rights,approve]=useState(false),[error,fail]=useState(''),[result,setResult]=useState<UIAsset>();
 const lock=useRef(false);
 async function get(file?:File){
  if(lock.current||!rights)return;
  lock.current=true;wait(true);fail('');setResult(undefined);
  try{
    const asset=file?await runtime.upload(file):(await api<{asset:UIAsset}>('/api/commerce/studio/social-video',{
       action:'import-tiktok',source:text.trim(),authorized:true})).asset;
    setResult(asset);await runtime.refresh();
  }catch(e){fail((e as Error).message);}
  finally{lock.current=false;wait(false);}
 }
 return <section className="cs-agent-sound" aria-label="TikTok 视频导入">
   <textarea aria-label="TikTok 作品链接" disabled={busy} rows={2} maxLength={6500} value={text}
     placeholder="粘贴 TikTok 公开视频的分享链接、短链或下载链接"
     onChange={e=>{setText(e.target.value);setResult(undefined);fail('');approve(false);}}/>
   <label><input type="checkbox" checked={rights} disabled={busy} onChange={e=>approve(e.target.checked)}/> 我有权下载并使用这条视频</label>
   <div className="cs-sound-line"><button type="button" disabled={!rights||busy||!text.trim()} onClick={()=>void get()}>读取并保存原片</button>
    <label>上传原片<input aria-label="上传 TikTok 原片" type="file" accept="video/mp4,video/quicktime" disabled={!rights||busy}
     onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void get(f);}}/></label></div>
   {busy&&<p role="status">正在校验视频…</p>}{error&&<p role="alert">{error}</p>}
   {result&&<><video style={{maxHeight:200,width:'100%'}} aria-label="导入视频" src={result.url} controls/>
    <div className="cs-sound-line"><span>已存入带货素材库</span><a href={result.url+'?download=1'} download>下载视频</a>
      <a href={'/commerce/toolbox/video-editor?assetId='+encodeURIComponent(result.id)}>进入剪辑台</a></div></>}
 </section>;
}
