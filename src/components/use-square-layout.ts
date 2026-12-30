"use client";

import { useEffect, useRef, useState } from "react";
import type { SquareLayout } from "@/lib/square-agent-catalog";

export const squareLayoutEvent = "square:published";
export function notifySquareDirectory() {
  try {localStorage.setItem(squareLayoutEvent,"cards-"+Date.now())} catch { /* periodic check */ }
}
export function notifySquareLayout(revision:number) {
  window.dispatchEvent(new Event(squareLayoutEvent));
  try { localStorage.setItem(squareLayoutEvent,String(revision)); } catch { /* focus and polling remain available */ }
}

export function useSquareLayout(enabled:boolean,token:string|null|undefined,identity:string,scope:string,onCards:()=>void) {
  const callback=useRef(onCards);
  useEffect(()=>{callback.current=onCards},[onCards]);
  const [current,setCurrent]=useState<{identity:string;layout?:SquareLayout}>();
  useEffect(()=>{
    if(!enabled)return;
    let revision:number|undefined;
    let stamp:string|undefined;
    let request:AbortController|undefined;
    const refresh=async(force=false)=>{
      if(document.hidden&&!force)return;
      if(request && !force)return;
      request?.abort();
      const controller=new AbortController();
      request=controller;
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]);
      try {
        const response=await fetch("/api/square-layout?watch=1"+(revision===undefined || force ? "" : "&known="+revision+"&stamp="+(stamp??"")),{
          cache:"no-store",signal,headers:token?{Authorization:"Bearer "+token}:{},
        });
        if(!response.ok || response.status===204)return;
        const body=await response.json();
        if(signal.aborted || controller!==request || !Number.isSafeInteger(body.revision))return;
        const changed=!!stamp&&!!body.stamp&&body.stamp!==stamp;
        revision=body.revision;
        stamp=body.stamp;
        if(changed)callback.current();
        setCurrent({identity,layout:body.layout??undefined});
      }catch { /* Network failures never clear a displayed, authorized layout. */ }
      finally {if(request===controller)request=undefined}
    };
    const check=()=>void refresh();
    const force=()=>void refresh(true);
    const changed=(e:StorageEvent)=>{if(e.key===squareLayoutEvent){
      if(e.newValue?.startsWith("cards-")){stamp=undefined;callback.current()}
      force();
    }};
    force();
    window.addEventListener("storage",changed);
    window.addEventListener(squareLayoutEvent,force);
    window.addEventListener("focus",check);
    window.addEventListener("online",force);
    document.addEventListener("visibilitychange",check);
    const interval=window.setInterval(check,5000);
    return ()=>{
      request?.abort();window.clearInterval(interval);
      window.removeEventListener("storage",changed);
      window.removeEventListener(squareLayoutEvent,force);
      window.removeEventListener("focus",check);
      window.removeEventListener("online",force);
      document.removeEventListener("visibilitychange",check);
    };
  },[enabled,identity,token,scope]);
  return enabled && current?.identity===identity ? current.layout : undefined;
}
