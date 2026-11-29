"use client";

import { useState } from "react";
import { safeLocalStorageGet } from "@/lib/utils";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const labels:Record<string,string>={direct:"访客直连",proxy:"可信代理",loopback:"本机预览",unverified:"地址未核验"};

export function LoginAddressCell({id,masked,source,canReveal,unlocked,onUnlock}:{
  id:string;masked:string;source:string|null;canReveal:boolean;unlocked:boolean;onUnlock:()=>void;
}) {
  const [open,setOpen]=useState(false),[reason,setReason]=useState(""),[address,setAddress]=useState("");
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  function close(){setOpen(false);setReason("");setAddress("");setError("");}
  async function reveal(){
    setBusy(true);setError("");
    try {
      const token=safeLocalStorageGet(STORAGE_KEYS.AUTH_TOKEN);
      const response=await fetch("/api/admin/login-logs",{method:"POST",cache:"no-store",
        headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
        body:JSON.stringify({id,reason:reason.trim()})});
      if(response.status===428){close();onUnlock();return;}
      const result=await response.json();
      if(!response.ok)throw Error(result.error || "读取失败");
      setAddress(result.address);setReason("");
    } catch(e){setError(e instanceof Error?e.message:"读取失败");}
    finally{setBusy(false);}
  }
  return <div className="space-y-1">
    <div className="font-mono">{address || masked || "—"}</div>
    <div className="text-xs text-[var(--muted-foreground)]">{source ? labels[source] : "历史记录"}</div>
    {canReveal && masked && source!=="unverified" && !open &&
      <button type="button" className="text-xs text-[var(--primary)]" onClick={()=>{if(!unlocked){onUnlock();return;}setOpen(true);}}>查看完整 IP</button>}
    {open && unlocked && <form className="space-y-1" onSubmit={e=>{e.preventDefault();void reveal();}}>
      {!address && <><label className="block text-xs">查看原因<input className="block rounded border px-2 py-1" value={reason} maxLength={240}
        placeholder="至少 8 个字" onChange={e=>setReason(e.target.value)} autoFocus/></label>
        <button type="submit" className="mr-3 text-xs text-[var(--primary)]" disabled={busy || reason.trim().length<8}>确认查看</button></>}
      <button type="button" className="text-xs" onClick={close} disabled={busy}>收起</button>
      {error && <p className="text-xs" role="alert">{error}</p>}
    </form>}
  </div>;
}
