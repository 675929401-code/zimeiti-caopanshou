'use client';
import {useEffect,useState} from 'react';
import {Clapperboard,FileText,Scissors} from 'lucide-react';
import {checkRouteModel,creationTools,type CreationGoal,type RouteCatalog,type creationIntake} from '../../shared/creation-routing';
import s from './creation-route.module.css';

// Only probe the in-memory file or the signed-in user's same-site asset.
// No upload or provider request is needed to establish the source geometry.
export async function originalFrame(item:{url:string;blob?:Blob}){
  const objectUrl=item.blob?URL.createObjectURL(item.blob):'';
  const player=document.createElement('video');
  try{
    const src=new URL(objectUrl||item.url,location.href);
    if(src.origin!==location.origin||(src.protocol!=='blob:'&&!src.pathname.startsWith('/api/commerce/assets/')))throw Error('请重新选择本机原片后核对画幅。');
    return await new Promise<{width:number;height:number;duration:number}>((resolve,reject)=>{
      const fail=()=>{clearTimeout(timer);reject(Error('暂时无法核对原片画幅。请重新选择可播放的视频后再混剪。'));};
      const timer=setTimeout(fail,9000);
      player.onloadedmetadata=()=>{
        clearTimeout(timer);
        const {videoWidth:width,videoHeight:height,duration}=player;
        if(!width||!height||!Number.isFinite(duration)||duration<=0)return fail();
        resolve({width,height,duration});
      };
      player.onerror=fail;player.muted=true;player.preload='metadata';player.src=src.href;
    });
  }finally{
    player.onloadedmetadata=null;player.onerror=null;player.removeAttribute('src');player.load();
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  }
}

type Intake=ReturnType<typeof creationIntake>;
type Checked={key:string;catalog?:RouteCatalog;error?:string};
export function useReferenceRoute(owner:string,url:string,selected:string){
  // Use a separate preview. Looking at a new request must never change the
  // selected deployment or the model picker for an existing editor draft.
  const [checked,setChecked]=useState<Checked>();
  const [retry,setRetry]=useState(0);
  const key=JSON.stringify([owner,url,retry]);
  useEffect(()=>{
    if(!url)return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch(url,{cache:'no-store',headers:{'x-commerce-owner-key':owner},
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
        if(!response.ok)throw Error([401,403].includes(response.status)?'当前账号没有制作权限或登录已变化，请重新进入工作区。':'暂时无法核实制作能力，请重试。');
        const catalog:RouteCatalog=await response.json();
        if(!Array.isArray(catalog.models))throw Error('工具目录暂不可用，请重试。');
        if(!controller.signal.aborted)setChecked({key,catalog});
      }catch(reason){
        if(!controller.signal.aborted)setChecked({key,error:reason instanceof Error&&reason.message.startsWith('当前账号')?reason.message:'暂时无法核实制作能力，请重试。'});
      }
    },160);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[url,key,owner]);
  const result=url&&checked?.key===key?checked:undefined;
  const catalog=result?.catalog;
  const choice=catalog?checkRouteModel(catalog,selected):undefined;
  return {pending:!!url&&!result,error:result?.error||'',catalog,choice,retry:()=>setRetry(v=>v+1)};
}

type Props={
  route:Intake;prompt:string;disabled:boolean;blocked:string;modelText:string;
  release?:number;revision?:number;retry?:()=>void;choose:(goal:CreationGoal)=>void;go:()=>void;
};
export function CreationRouteBar({route,prompt,disabled,blocked,modelText,release,revision,retry,choose,go}:Props){
  const {goal,tool,counts}=route;
  const [switching,setSwitching]=useState(false);
  const menu=goal==='clarify'||goal==='unknown'||switching;
  const edit=goal==='edit'||goal==='mix',draft=goal==='reference';
  const Icon=edit?Scissors:draft?Clapperboard:FileText;
  if(goal==='auto')return null;
  return <div className={s.route} data-testid="creation-route" data-goal={goal} data-release={release}
    data-revision={revision||tool?.version} data-operation={tool?.operation}>
    {tool&&<div className={s.head}>
      <Icon size={15} aria-hidden/><strong>{tool.name}</strong>
      <span>{tool.cost}</span>
      <button type="button" disabled={disabled} aria-expanded={switching} onClick={()=>setSwitching(v=>!v)}>换用途</button>
    </div>}
    {(goal==='script'||goal==='video')&&<div className={s.note}>{tool?.output}</div>}
    {menu&&<div role="group" aria-label="选择交付内容" className={s.menu}>
      {creationTools.filter(item=>!item.skillId||item.path&&item.version).map(item=>
        <button key={item.goal} type="button" disabled={disabled} title={item.input+' · '+item.output}
          onClick={()=>{setSwitching(false);choose(item.goal);}}>@{item.command}</button>)}
    </div>}
    {prompt.trim()!=='@'&&(blocked||modelText||draft||edit)&&<div className={s.detail} role="status">
      <span className={blocked?s.issue:undefined}>{blocked||modelText||tool?.output}</span>
      {retry&&<button type="button" onClick={retry} disabled={disabled}>重新核对</button>}
      {tool&&(edit||draft)&&!blocked&&<button className={s.primary} type="button" disabled={disabled} onClick={go}>
        {tool.action}
      </button>}
    </div>}
    {tool&&edit&&!blocked&&<div className={s.note}>{counts.videos} 条原片{counts.readOnly?'，只读截图留在对话中':''}。只保存剪辑草稿，核对后再导出。</div>}
  </div>;
}
