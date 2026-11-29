"use client";
import {useEffect,useState} from "react";
import {USER_THEME_OPTIONS} from "@/lib/themes";

type Policy={revision:number;invite_required:boolean;theme:string|null};
type Props={site:string;partner?:string;token?:string;portal?:boolean;onUnlock?:()=>void};
export function ProgramPanel({site,partner,token,portal=false,onUnlock}:Props) {
  const [saved,setSaved]=useState<Policy>(),[draft,setDraft]=useState<Policy>();
  const [notice,setNotice]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [link,setLink]=useState(""),[reload,setReload]=useState(0);
  const api=portal?"/api/partner":"/api/admin/white-label/program";
  useEffect(()=>{
    const ctrl=new AbortController();
    setSaved(undefined);setDraft(undefined);setLink("");setNotice("");setError("");
    const q=new URLSearchParams({mode:"program",site,...(portal && partner?{partner}:{})});
    fetch(api+"?"+q,{signal:ctrl.signal,cache:"no-store",headers:token?{Authorization:"Bearer "+token}:{}})
      .then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error);if(!ctrl.signal.aborted){setSaved(b.policy);setDraft(b.policy);}})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});
    return ()=>ctrl.abort();
  },[api,site,partner,portal,token,reload]);
  async function submit(action:"save"|"invitation") {
    if(!draft)return;
    setBusy(true);setError("");setNotice("");
    try{
      const body=action==="save"?{action,site,revision:draft.revision,required:draft.invite_required,theme:draft.theme}:{site,action};
      const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
      const b=await r.json();if(r.status===428)onUnlock?.();if(!r.ok)throw Error(b.error);
      if(action==="invitation"){setLink(b.link);return;}
      const next={...draft,revision:b.revision};setSaved(next);setDraft(next);setNotice("设置已保存。");
    }catch(e){setError(e instanceof Error?e.message:"保存失败");}finally{setBusy(false);}
  }
  return <section className="wlc-card"><h2>注册与主题</h2>
    {error && <p role="alert">{error} <button onClick={()=>setReload(v=>v+1)}>重新读取</button></p>}{notice && <p role="status">{notice}</p>}
    {!draft ? !error && <p>读取设置中…</p> : <form className="wlc-form" onSubmit={e=>{e.preventDefault();void submit("save");}}>
      <label>注册条件<select value={draft.invite_required?"required":"open"} onChange={e=>setDraft({...draft,invite_required:e.target.value==="required"})}><option value="required">必须填写邀请码</option><option value="open">开放注册，邀请码选填</option></select></label>
      <label>学员默认主题<select value={draft.theme || ""} onChange={e=>setDraft({...draft,theme:e.target.value || null})}><option value="">跟随平台</option>{USER_THEME_OPTIONS.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <button className="wl-action wl-primary" disabled={busy || JSON.stringify(saved)===JSON.stringify(draft)}>保存设置</button>
    </form>}
    {portal && draft && <div className="wlc-filters"><button className="wl-action" disabled={busy} onClick={()=>void submit("invitation")}>生成本站一次性邀请链接</button>{link && <input readOnly aria-label="本站邀请链接" value={link} onFocus={e=>e.target.select()}/>}</div>}
  </section>;
}
