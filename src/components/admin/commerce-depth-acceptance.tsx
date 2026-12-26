'use client';

import {useRef, useState} from 'react';
import {depthAcceptanceDuration} from '@/commerce/server/depth-video-clone-schema';

type FileOption={id:string;type:string;name:string};
type Option={id:string;displayName:string;memberPrice?:string;capabilities?:Record<string,unknown>};
export type DepthTestInput={
 kind:'video';modelId:string;duration:string;aspectRatio:string;resolution:string;
 generateAudio:true;maxChargeYuan:string;referenceAssetIds:string;scenario:'depth';
};
type Props={
 token:string;
 models:{id:string;kind:string;available:boolean;billingUnit:string;sourceVideoProfile?:string|null}[];
 busy:boolean;
 submit:(input:DepthTestInput)=>Promise<void>;
};

const slots=[
 ['video','原视频','video/mp4,video/quicktime'],
 ['image','替换图','image/png,image/jpeg,image/webp'],
 ['audio','参考音频','audio/mpeg,audio/wav,audio/x-wav,audio/mp4'],
] as const;
const field='w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm';

async function request<T>(url:string,token:string,body?:FormData):Promise<T>{
 const res=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},body,
   cache:'no-store',redirect:'error',signal:AbortSignal.timeout(body?120000:20000)});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data)throw Error(data?.error||'读取失败，请刷新后再试。');
 return data;
}

export function CommerceDepthAcceptance({token,models,busy,submit}:Props){
 const [choices,setChoices]=useState<Option[]>([]);
 const [modelId,pickModel]=useState('');
 const [assets,setAssets]=useState<FileOption[]>([]);
 const [ids,select]=useState<Record<string,string>>({});
 const [limit,changeLimit]=useState('');
 const [working,mark]=useState(false),lock=useRef(false);
 const [message,explain]=useState('');
 const model=models.find(m=>m.id===modelId&&m.kind==='video'&&m.available&&m.sourceVideoProfile);
 const duration=depthAcceptanceDuration(choices.find(choice=>choice.id===modelId)?.capabilities??{});
 const disabled=working||busy;
 async function act(action:()=>Promise<void>){
   if(lock.current||busy)return;
   lock.current=true;mark(true);explain('');
   try{await action();}catch(error){explain(error instanceof Error?error.message:'读取失败，请重试。');}
   finally{mark(false);lock.current=false;}
 }
 async function checkAccess(){
   const access=await request<{stepUp?:{status?:string}}>('/api/admin/access-control/self',token);
   if(access.stepUp?.status!=='ready')throw Error('请先在后台顶部完成管理员解锁，再继续验收。');
 }
 async function read(){
   await request('/api/commerce/session',token);
   const [catalog,library]=await Promise.all([
     request<{models:Option[];defaultCompatibleModelId?:string}>('/api/commerce/models?kind=video&operationId=depth-video-clone.generate&sourceVideos=1&referenceImages=1&referenceAudios=1&generateAudioToggle=1',token),
     request<{assets:FileOption[]}>('/api/commerce/assets',token)
   ]);
   const options=catalog.models.filter(p=>models.some(m=>m.id===p.id&&m.kind==='video'&&m.available&&m.sourceVideoProfile));
   setAssets(library.assets);setChoices(options);
   const next=options.find(p=>p.id===catalog.defaultCompatibleModelId)||options[0];
   pickModel(next?.id||'');select({});changeLimit('');
   if(!next)throw Error('当前目录没有能同时接收视频、图片和音频的模型。');
 }
 async function upload(kind:string,file:File){
   if(!file.type.startsWith(kind+'/'))throw Error('请选择与素材位置对应的文件。');
   if(file.size>150*1024*1024)throw Error('文件超过 150 MB。');
   await checkAccess();
   const form=new FormData();form.set('file',file);
   const {asset}=await request<{asset:FileOption}>('/api/commerce/assets',token,form);
   if(!asset?.type.startsWith(kind+'/'))throw Error('上传的素材类型不符。');
   setAssets(list=>[asset,...list.filter(a=>a.id!==asset.id)]);
   select(current=>({...current,[kind]:asset.id}));
 }
 const valid=!!model&&duration!==null&&slots.every(([type])=>assets.some(a=>a.id===ids[type]&&a.type.startsWith(type+'/')));
 async function quote(){
   if(!valid||!model||duration===null)return;
   await checkAccess();
   await submit({scenario:'depth',kind:'video',modelId,duration:String(duration),aspectRatio:'9:16',resolution:'720p',
     generateAudio:true,maxChargeYuan:limit,referenceAssetIds:slots.map(([type])=>ids[type]).join(',')});
 }
 return <details className="my-4 rounded-xl border border-[var(--border)] p-3 text-sm">
   <summary className="cursor-pointer font-semibold">深度复刻联合验收</summary>
   <div className="mt-3 grid gap-3">
     <p className="text-xs text-[var(--muted-foreground)]">这里包含待验收渠道。会员可选范围请用上方核对工具。请使用有权提供的素材，竖屏 9∶16 · 720p · 生成声音。确认报价后才会生成。</p>
     <button type="button" className={field} disabled={disabled} onClick={()=>void act(read)}>{choices.length?'重新读取目录与素材':'选择模型和素材'}</button>
     {!!choices.length&&<>
       <label>复刻模型<select className={field} disabled={disabled} value={modelId} onChange={e=>{pickModel(e.target.value);changeLimit('');}}>
         {choices.map(m=><option key={m.id} value={m.id}>{m.displayName} {m.memberPrice}</option>)}
       </select></label>
       {duration===null
         ? <p role="alert">当前模型没有可用的竖屏 720p 原生时长，请更换模型或重新读取目录。</p>
         : <p role="status">按模型最短时长生成 {duration} 秒，请选择至少 {duration} 秒的原视频。</p>}
       {slots.map(([kind,label,accept])=><div key={kind} className="flex min-w-0 items-end gap-2">
         <label className="min-w-0 flex-1">{label}<select className={field} disabled={disabled} value={ids[kind]||''}
           onChange={e=>{const id=e.target.value;select(v=>({...v,[kind]:id}));}}>
           <option value="">从带货素材库选择</option>
           {assets.filter(a=>a.type.startsWith(kind+'/')).map(a=><option value={a.id} key={a.id}>{a.name}</option>)}
         </select></label>
         <label className="relative cursor-pointer rounded-lg border border-[var(--border)] px-3 py-1.5 focus-within:outline">上传
           <input type="file" aria-label={'上传'+label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" disabled={disabled} accept={accept}
             onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void act(()=>upload(kind,file));}}/>
         </label>
       </div>)}
       {model?.billingUnit==='token'&&<label>本次最高扣款（元）<input className={field} inputMode="decimal" value={limit} disabled={disabled} onChange={e=>changeLimit(e.target.value)}/></label>}
       <button type="button" disabled={disabled||!valid} className="rounded-lg bg-[var(--primary)] p-2 text-white disabled:opacity-50" onClick={()=>void act(quote)}>查看联合验收报价</button>
     </>}
     {message&&<p role="alert" className="text-amber-700">{message}</p>}
   </div>
 </details>;
}
