"use client";
import {useEffect,useState} from "react";

export function PartnerLoginRedirect(){
  useEffect(()=>{
    const enter=async()=>{if(window.location.pathname==="/partner" || new URLSearchParams(window.location.search).has("redirect"))return;
      try{const r=await fetch("/api/partner?mode=entry",{cache:"no-store"});if(r.ok && (await r.json()).enabled)window.location.assign("/partner");}catch{}};
    window.addEventListener("auth-state-changed",enter,true);
    return()=>window.removeEventListener("auth-state-changed",enter,true);
  },[]);return null;
}
export function PartnerMenuLink({id}:{id?:string}){
  const [enabled,set]=useState(false);
  useEffect(()=>{if(!id){set(false);return;}const c=new AbortController();const check=()=>{fetch("/api/partner?mode=entry",{cache:"no-store",signal:c.signal}).then(async r=>{const b=r.ok && await r.json();if(!c.signal.aborted)set(!!b?.enabled);}).catch(()=>{});};
    check();window.addEventListener("focus",check);return()=>{c.abort();window.removeEventListener("focus",check);};},[id]);
  return enabled?<a className="block px-2 py-1.5 text-sm" href="/partner">代理工作台</a>:null;
}
