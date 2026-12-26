'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';

export const remixMethods=[
 ['深度复刻','参考动作轮廓，替换人物、商品或背景','remix-modes/depth.png','/toolbox/depth-video-clone'],
 ['分镜复刻','参考原片分镜与节奏，用你的素材重新演绎','remix-modes/shots.png','/toolbox/depth-video-clone?mode=shots'],
 ['元素替换','精准替换原视频中的元素','remix-modes/elements.png','/toolbox/depth-video-clone?mode=elements'],
 ['超越复刻','拆透爆款底层逻辑，原创再造超越爆款','remix-modes/depth.png','/toolbox/depth-video-clone?mode=original'],
] as const;
const methods=remixMethods;
const keySteps=[
 ['.ca-depth-extra','说明要保留的动作','深度复刻参考整体动作。若要按原片的时间举起、放下商品，请选“分镜复刻”，核对并应用动作时间表。只换脸、保留服装可选“元素替换”。','深度复刻'],
 ['[data-remix-analysis]','应用动作时间表','点“逐镜拆解”，核对拿起、展示和放回商品的时间，再点“应用动作时间表”。已有拆解可直接查看。新拆解先报价，应用时间表免费。','分镜复刻'],
 ['.ca-remix-targets','逐张指定替换对象','添加图片后点“指定对象”，写清原片中的人或物。人物可选只换脸、只换服装或整个人物，背景要另放环境图。','元素替换'],
 ['[data-remix-analysis]','确认超越脚本','先分析原片或复用已有拆解。可手写方案，或单独询价生成脚本。检查开头、演示动作和结尾后确认。换图或改时长需重新核对。','超越复刻'],
] as const;
export const remixLessons=keySteps.map(step=>[
 ['.ca-depth-source','添加参考视频','按上传区的时长要求选择原片。只使用从开头截取的所选时长，想用中间一段请先剪辑。','动作与镜头参考'],
 ['.ca-depth-slots','按用途放入素材','商品、人物和背景分别放在对应位置。参考声音只提供音色，不能用它指定台词。','素材分工'],
 step,
 ['.ca-depth-spoken','决定人物说什么','点“口播”。有定稿就选“使用我的稿”，需要改写可选“AI改写”，核对并确认终稿。选用口播时请开启生成声音。','台词与声音'],
 ['.ca-depth-settings','确认规格与费用','选模型、时长和分辨率，准备原视频。点击“立即生成视频”先核对报价，确认支付才提交。','生成与计费'],
] as const);
export function RemixMethods({go,elements,remixMethod,ownerKey,showOnEntry}:{go:(path:string)=>void;elements:boolean;remixMethod?:'shots'|'original';ownerKey:string;showOnEntry:boolean}){
 const [open,setOpen]=useState(showOnEntry),[step,setStep]=useState(-1),[box,setBox]=useState<DOMRect|null>(null);
 const root=useRef<HTMLDivElement>(null),next=useRef<HTMLButtonElement>(null),help=useRef<HTMLButtonElement>(null);
 const lessons=remixLessons[elements?2:remixMethod==='shots'?1:remixMethod==='original'?3:0];
 const key=ownerKey+':remix-guide-v1';
 function chooseMethod(index:number){
   setOpen(false);
   if(index!==active){go(methods[index][3]);return;}
   if(!elements){try{if(!localStorage.getItem(key))setStep(0);}catch{}}
 }
 function finish(){try{localStorage.setItem(key,'1');}catch{}setStep(-1);root.current?.querySelector<HTMLButtonElement>('.cs-remix-trigger')?.focus({preventScroll:true});}
 useEffect(()=>{
   if(step<0)return;
   const editor=root.current?.closest('.ca-depth-editor');
   const target=editor?.querySelector(lessons[step][0])||editor?.querySelector('.ca-depth-slots');
   if(!target)return;
   const viewport=target.closest('.ca-depth-input');
   const sticky=viewport?.querySelector('.ca-depth-count');
   if(viewport)viewport.scrollTop+=target.getBoundingClientRect().top-viewport.getBoundingClientRect().top-(sticky?.clientHeight||0)-10;
   else target.scrollIntoView({block:'nearest'});
   const measure=()=>{
     const rect=target.getBoundingClientRect(),clip=viewport?.getBoundingClientRect();
     const top=Math.max(0,rect.top,clip?.top||0,sticky?.getBoundingClientRect().bottom||0);
     const bottom=Math.min(window.innerHeight,rect.bottom,clip?.bottom??window.innerHeight);
     setBox(new DOMRect(rect.x,top,rect.width,Math.max(0,bottom-top)));
   };measure();
   const observer=new ResizeObserver(measure);observer.observe(target);
   window.addEventListener('resize',measure);document.addEventListener('scroll',measure,true);
   next.current?.focus({preventScroll:true});
   return()=>{observer.disconnect();window.removeEventListener('resize',measure);document.removeEventListener('scroll',measure,true);};
 },[step,lessons]);
 const guideVisible=step>=0&&!!box;
 useEffect(()=>{if(guideVisible)next.current?.focus({preventScroll:true});},[step,guideVisible]);
 useEffect(()=>{if(open)root.current?.querySelector<HTMLButtonElement>('.cs-remix-choices button[aria-pressed=true]')?.focus({preventScroll:true});},[open]);
 useEffect(()=>{if(!open)return;const close=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node))setOpen(false);};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[open]);
 const active=elements?2:remixMethod==='shots'?1:remixMethod==='original'?3:0;
 return <div className="cs-remix-methods" ref={root} onKeyDown={e=>{if(e.key==='Escape'&&open){e.stopPropagation();setOpen(false);root.current?.querySelector<HTMLButtonElement>('.cs-remix-trigger')?.focus({preventScroll:true});}}}><button type="button" className="cs-remix-trigger" aria-label="选择复刻方式" aria-expanded={open} onClick={()=>setOpen(!open)}><img src={'/commerce/'+methods[active][2]} alt=""/><span><b>{methods[active][0]}</b><small>{methods[active][1]}</small></span><span aria-hidden="true">⌄</span></button><div className="cs-remix-menu" role="dialog" aria-label="选择复刻方式" hidden={!open}><header><strong>选择复刻方式</strong><small>延续精彩，演绎不同</small><button type="button" ref={help} onClick={()=>{setOpen(false);setStep(0);}}>使用教程</button></header>
 <div className="cs-remix-choices">{methods.map(([name,description,img],i)=><button type="button" key={name} aria-pressed={active===i} aria-label={name} onClick={()=>chooseMethod(i)}><img src={'/commerce/'+img} alt=""/><span><b>{name}</b><small>{description}</small></span></button>)}</div></div>
 {step>=0&&box&&createPortal(<div className="cs-remix-tour" onKeyDown={e=>{if(e.key==='Escape')finish();if(e.key==='Tab'){e.preventDefault();const items=e.currentTarget.querySelectorAll('button');(document.activeElement===items[0]?items[1]:items[0])?.focus();}}}>
 <div className="cs-remix-highlight" style={{top:box.top-3,left:box.left-3,width:box.width+6,height:box.height+6}}/>
 <section role="dialog" aria-modal="true" aria-label="复刻使用教程" style={{left:Math.max(8,Math.min(window.innerWidth-348,box.right+20)),top:Math.max(8,Math.min(window.innerHeight-274,box.top)),maxHeight:'calc(100vh - 16px)',overflowY:'auto'}}>
 <header><strong>{lessons[step][1]}</strong><button onClick={finish}>跳过</button></header><p>{lessons[step][2]}</p><small>{lessons[step][3]}</small><footer><span>{step+1} / {lessons.length}</span><button ref={next} onClick={()=>step===lessons.length-1?finish():setStep(step+1)}>{step===lessons.length-1?'完成':'下一步'}</button></footer></section></div>,document.body)}</div>;
}
