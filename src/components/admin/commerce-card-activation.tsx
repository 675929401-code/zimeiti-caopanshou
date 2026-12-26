'use client';

import {useRef, useState} from 'react';
import {directorCardPath} from '@/features/commerce-studio/scene-storyboards';
import type {CommerceReleaseManifest} from '@/commerce/shared/configuration-types';

type Row=Record<string,unknown>;
type Preview={previewSha256:string;current:{releaseId:string};candidate:{releaseId:string;releaseVersion:number};
  diff:{changed:boolean;cards:Delta;prompts:Delta;routes:Delta;knowledge:Delta;defaultModels:{changed:boolean}[]}};
type Delta={added:string[];removed:string[]};
type Model={id:string;displayName:string;configHash?:string;directorProfile?:string|null;available:boolean;directorTokenReady?:boolean;directorReady?:boolean;directorReason?:string};
type Props={
  onChecking:(value:boolean)=>void;cardKey:string;name:string;director:boolean;enabled:boolean;busy:boolean;dirty:boolean;
  current:Row|null;revision:number;active?:Row;version:Row;prompt?:Row;route?:Row;liveRoute?:Row;
  models:Model[];call:<T>(path:string,body?:unknown)=>Promise<T>;
  run:(action:()=>Promise<unknown>,notice:string)=>Promise<void>;
};
const primary='rounded-lg bg-[var(--primary)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const isDraft=(row?:Row)=>!!row&&['draft','pending_validation','validated'].includes(String(row.status));

export function CardActivation({onChecking,cardKey,name,director,enabled,busy,dirty,current,revision,active,version,prompt,route,liveRoute,models,call,run}:Props){
  const cardChange=version.id!==active?.id&&isDraft(version);
  const routeChange=route?.id!==liveRoute?.id&&isDraft(route);
  const [withCard,setCard]=useState(cardChange);
  const [withRoute,setRoute]=useState(routeChange&&(!liveRoute||!cardChange));
  const [checking,setChecking]=useState(false);
  const [preview,setPreview]=useState<Preview>();
  const [error,setError]=useState('');
  const lock=useRef(false);
  if(!cardChange&&!routeChange)return null;
  const card=withCard?version:active,chosen=withRoute?route:liveRoute;
  const model=models.find(m=>m.id===chosen?.primary_model_id);
  const manifest=current?.manifest as CommerceReleaseManifest|undefined;
  const reason=!director?'图片和其他类型的卡片需通过管理工具中的卡片验收与发布检查。':
    !enabled?'仅本机已解锁的超级管理员可试用。正式发布请进入管理工具。':
    cardKey==='default-director'?'通用编导会影响多个场景，请在管理工具中核对。':
    !withCard&&!withRoute?'请选择本次试用的草稿。':
    !manifest||!card||!chosen?'请先保存本卡的独立提示词和对话模型。':
    (card.display as Row)?.visibility!=='members'?'当前草稿未设为会员可见。请在管理工具中审核可见范围。':
    !card.prompt_version_id||withCard&&!prompt?'请先保存并绑定本卡提示词。':
    !model?.available||!model.configHash||!model.directorTokenReady||!model.directorReady?
    (model?.directorReason||'请选择已接通并核价的主站对话模型。'):
    (chosen.fallback_model_ids as unknown[])?.length?'此路由包含候补模型，请在管理工具中验收。':'';
  const blocked=busy||dirty||checking;
  async function inspect(){
    if(lock.current||blocked||reason||!manifest||!card||!chosen)return;
    lock.current=true;onChecking(true);setChecking(true);setError('');
    try{
      if(withCard){
        const check=await call<{result:{ok:boolean;issues:string[]}}>('/api/admin/commerce/cards',{action:'contract-test',versionId:card.id,fillEmpty:true});
        if(!check.result.ok)throw Error(check.result.issues.join('、')||'输入与素材检查未通过');
      }
      const versions={cardVersionIds:withCard?[String(card.id)]:[],operationRouteIds:withRoute?[String(chosen.id)]:[],
        promptVersionIds:withCard&&!manifest.promptVersionIds.includes(String(card.prompt_version_id))?[String(card.prompt_version_id)]:[]};
      const candidate=await call<{release:Row}>('/api/admin/commerce/releases',{action:'scoped-draft',baseReleaseId:current?.releaseId,versions});
      const {preview:p}=await call<{preview:Preview}>('/api/admin/commerce/releases?previewReleaseId='+candidate.release.id);
      if(p.candidate.releaseId!==candidate.release.id||!withinScope(p,current?.releaseId,versions))throw Error('变化范围不符，已停止。请刷新后核对。');
      setPreview(p);
    }catch(e){setError((e as Error).message);}
    finally{lock.current=false;onChecking(false);setChecking(false);}
  }
  return <aside className="mx-6 mb-4 rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3 text-sm" aria-label="本卡生效范围">
    <div className="flex flex-wrap items-center gap-4">
      <b>待生效</b>
      {cardChange&&<label className="flex items-center gap-1"><input type="checkbox" checked={withCard} disabled={!enabled||blocked||!!preview||!active} onChange={e=>{setCard(e.target.checked);setError('');}}/>{String((version.display as Row)?.name||name)}{prompt&&prompt.id!==active?.prompt_version_id?' · 含提示词':' · 展示资料'}</label>}
      {routeChange&&<label className="flex items-center gap-1"><input type="checkbox" checked={withRoute} disabled={!enabled||blocked||!!preview||!liveRoute} onChange={e=>{setRoute(e.target.checked);setError('');}}/>模型 · {models.find(m=>m.id===route?.primary_model_id)?.displayName||'待核对'}</label>}
    </div>
    {reason||dirty?<p className="mt-2 text-xs">{dirty?'请先保存或撤销正在编辑的内容。':reason}</p>:
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <p className="min-w-0 flex-1 text-xs leading-5">
        仅影响本机「{name}」，使用 {model?.displayName}，按 Token 计费。{preview?'确认后本机会员即可使用。':'核对时不会发送消息。'}
      </p>
      {preview?<><button type="button" disabled={blocked} onClick={()=>{setPreview(undefined);setError('');}}>取消</button>
        <button type="button" className={primary} disabled={blocked} onClick={()=>void run(async()=>{
          setPreview(undefined);
          return call('/api/admin/commerce/releases',{action:'activate-local-card',cardKey,cardVersionId:card?.id,routeId:chosen?.id,
            modelId:model?.id,modelHash:model?.configHash,directoryRevision:revision,releaseId:preview.candidate.releaseId,previewSha256:preview.previewSha256});
        },'已在本机生效。')}>确认本机生效</button></>:
        <button className={primary} type="button" disabled={blocked} onClick={()=>void inspect()}>{checking?'核对中…':'核对更改'}</button>}
    </div>}
    {error&&<p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
  </aside>;
}

export function DirectorLink({cardKey}:{cardKey:string}){
  return <a href={'/commerce'+directorCardPath(cardKey)} target="_blank" rel="noopener noreferrer" className="ml-3 text-xs text-[var(--primary)] hover:underline">前台查看 ↗</a>;
}

// Both the history picker and the draft workflow use the same scoped release and server gates.
export async function confirmCardPrompt({call,cardKey,cardId,promptId,route,model,revision,current}:{
  call:Props['call'];cardKey:string;cardId:string;promptId:string;route:Row;model:Model;revision:number;current:Row;
}){
  const manifest=current.manifest as CommerceReleaseManifest;
  const {result}=await call<{result:{ok:boolean;issues:string[]}}>('/api/admin/commerce/cards',
    {action:'contract-test',versionId:cardId,fillEmpty:true});
  if(!result.ok)throw Error(result.issues.join('、')||'输入与素材检查未通过');
  const versions={cardVersionIds:[cardId],operationRouteIds:[],promptVersionIds:manifest.promptVersionIds.includes(promptId)?[]:[promptId]};
  const {release}=await call<{release:Row}>('/api/admin/commerce/releases',{action:'scoped-draft',baseReleaseId:current.releaseId,versions});
  const {preview}=await call<{preview:Preview}>('/api/admin/commerce/releases?previewReleaseId='+release.id);
  if(preview.candidate.releaseId!==release.id||!withinScope(preview,current.releaseId,versions)){
    throw Error('修改范围发生变化，请刷新后重新核对。');
  }
  return call<{release:Row}>('/api/admin/commerce/releases',{action:'activate-local-card',cardKey,cardVersionId:cardId,
    routeId:route.id,modelId:model.id,modelHash:model.configHash,directoryRevision:revision,
    releaseId:preview.candidate.releaseId,previewSha256:preview.previewSha256});
}

function withinScope(p:Preview,baseId:unknown,versions:{cardVersionIds:string[];promptVersionIds:string[];operationRouteIds:string[]}){
  const d=p.diff;
  const exact=(delta:Delta,expected:string[])=>delta.added.length===expected.length&&
    delta.added.every(id=>expected.includes(id))&&delta.removed.length<=expected.length;
  return p.current?.releaseId===baseId&&d.changed&&exact(d.cards,versions.cardVersionIds)&&exact(d.prompts,versions.promptVersionIds)&&
    exact(d.routes,versions.operationRouteIds)&&exact(d.knowledge,[])&&!d.defaultModels.some(x=>x.changed);
}
