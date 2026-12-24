'use client';
import {useEffect,useState} from 'react';
import {frameGuide,SAMPLE_SIZE,type FrameGuide} from '../../shared/product-frame-guide';

type LocalImage={id:string;url:string;type:string};
export function useProductFrame(image?:LocalImage){
  const [sample,setSample]=useState<{key:string;frame?:FrameGuide}>();
  const url=image?.url||'';
  const key=image?image.id+'|'+url:'';
  useEffect(()=>{
    if(!key)return;
    const img=new Image();
    let active=true;
    function finish(frame?:FrameGuide){
      if(!active)return;
      active=false;
      clearTimeout(timeout);
      img.onload=img.onerror=null;
      setSample({key,frame});
    }
    const timeout=setTimeout(()=>finish(),1500);
    img.onerror=()=>finish();
    img.onload=()=>{
      try{
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=SAMPLE_SIZE;
        const ctx=canvas.getContext('2d');
        if(!ctx)return finish();
        ctx.drawImage(img,0,0,SAMPLE_SIZE,SAMPLE_SIZE);
        finish(frameGuide(ctx.getImageData(0,0,SAMPLE_SIZE,SAMPLE_SIZE).data,img.naturalWidth/img.naturalHeight));
      }catch{finish();}
    };
    // Never contact a third-party host to obtain a composition hint.
    if(url.startsWith('blob:'+location.origin+'/')||/^\/api\/commerce\/assets\/[\w-]+$/.test(url))img.src=url;
    else finish();
    return ()=>{active=false;clearTimeout(timeout);img.onload=img.onerror=null;};
  },[key,url]);
  return {frame:key&&sample?.key===key?sample.frame:undefined,pending:!!key&&key!==sample?.key};
}
