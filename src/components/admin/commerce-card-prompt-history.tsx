'use client';

import {useEffect, useState} from 'react';
import {formatPromptTime, promptWindow} from '@/commerce/shared/card-prompt-history';

type Row=Record<string,unknown>;
export function useCardPromptHistory(token:string,key:string,bound?:Row){
  const [versions,setVersions]=useState<Row[]>([]);
  const [selectedId,select]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [revision,reload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError('');setLoading(true);
    const path='/api/admin/commerce/prompts?kind=card-history&key='+encodeURIComponent(key);
    void fetch(path,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw Error('暂时无法读取提示词历史。');
        const {versions:rows}=await response.json();
        if(!Array.isArray(rows))throw Error();
        if(controller.signal.aborted)return;
        setVersions(promptWindow(rows,key));
      }).catch(()=>{if(!controller.signal.aborted)setError('未能读取历史，已保留当前内容。');})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[token,key,revision]);
  const selected=versions.find(row=>row.id===selectedId)||versions[0]||bound;
  return {versions,selected,loading,error,select,retry:()=>reload(x=>x+1)};
}

export function PromptVersionSelect({history,active,disabled,pick}:{
  history:ReturnType<typeof useCardPromptHistory>;active?:Row;disabled:boolean;pick:(row:Row)=>void;
}){
  const {versions,loading,selected,error,retry}=history;
  if(error)return <p role="status" className="text-sm">{error} <button type="button" onClick={retry} className="text-[var(--primary)]">重新读取</button></p>;
  if(!loading&&!versions.length)return <p className="text-xs text-muted-foreground">保存后将建立第一个提示词版本。</p>;
  return <div className="flex flex-wrap items-center gap-3 text-sm">
    <label className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">提示词版本
      <select className="h-9 max-w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-2"
        aria-label="提示词版本" disabled={disabled||loading} value={String(selected?.id||'')}
        onChange={event=>{const row=versions.find(v=>v.id===event.target.value);if(row)pick(row);}}>
        {loading&&<option value={String(selected?.id||'')}>正在读取…</option>}
        {!loading&&versions.map((row,i)=><option key={String(row.id)} value={String(row.id)}>
          V{String(row.version)}　{formatPromptTime(row.created_at)}{!i?' · 最新':''}{active?.id===row.id?' · 使用中':''}
        </option>)}
      </select>
    </label>
    {!!active&&active.id!==selected?.id&&<span className="text-xs text-[var(--muted-foreground)]">当前使用 V{String(active.version)}</span>}
    <span className="ml-auto text-xs text-[var(--muted-foreground)]">最近 30 条</span>
  </div>;
}
