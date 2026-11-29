"use client";
import {useEffect,useState} from "react";
export function WhiteLabelSignupLink({url}:{url:string}){
  const [link,set]=useState(url);
  useEffect(()=>{const code=new URLSearchParams(window.location.search).get("invite");if(code && /^[A-Z0-9]{8}$/i.test(code)){
    const next=new URL(url);next.searchParams.set("invite",code.toUpperCase());set(next.toString());
  }else set(url);},[url]);
  return <a className="wl-public-cta" href={link} rel="noreferrer">注册成为学员</a>;
}
