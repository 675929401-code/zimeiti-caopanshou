'use client';

import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,BookOpenText,X} from 'lucide-react';
import {caseGoal,caseModes,composeCase,isScriptOutline,type CaseGoal,type CaseMode} from './case-brief';
import './case-composer.css';

type Props=CaseGoal&{
 value:string;hasProduct:boolean;disabled?:boolean;onApply:(value:string)=>boolean|void;
 onVideo?:()=>void;
};
export function CaseComposer(props:Props){
 const visual=props.kind==='image'||props.kind==='detail';
 const [shown,setShown]=useState(false);
 const [mode,setMode]=useState<CaseMode>(visual?'layout':'adapt');
 const [source,changeSource]=useState('');
 const [extra,changeExtra]=useState('');
 const [business,changeBusiness]=useState('');
 const [initial,setInitial]=useState('');
 const trigger=useRef<HTMLButtonElement>(null);
 const options:CaseMode[]=visual?['layout','facts']:['adapt','story','copy'];
 const output=composeCase(props,{mode,source,direction:extra,business,hasProduct:props.hasProduct});
 const label=props.kind==='detail'?'商详策划':visual?'参考案例':'套用案例';
 const changed=initial!==props.value;
 function open(){
   if(changed){
     const outline=!visual&&isScriptOutline(props.value);
     changeSource(outline?props.value:'');
     changeBusiness(outline?'':props.value);
     if(outline)setMode('story');
     changeExtra('');
   }
   setInitial(props.value);
   setShown(true);
 }
 function close(){setShown(false);requestAnimationFrame(()=>trigger.current?.focus());}
 function apply(){
   if(changed||output.error||props.disabled)return;
   if(props.onApply(output.text)===false)return;
   setInitial(output.text);close();
 }
 return <>
   <button type="button" ref={trigger} aria-haspopup="dialog" className="cb-trigger" disabled={props.disabled} onClick={open}>
     <BookOpenText size={15} aria-hidden/>{label}
   </button>
   {shown&&createPortal(<dialog ref={node=>{if(node&&!node.open)node.showModal();}} className="cb-dialog" aria-label={props.name+' · '+label}
     onCancel={event=>{event.preventDefault();close();}} onClick={event=>{if(event.target===event.currentTarget)close();}}>
     <div className="cb-inner">
      <header><h2>{props.name}</h2>
        <button className="cb-close" type="button" aria-label="关闭案例" onClick={close}><X size={19}/></button>
      </header>
      <div className="cb-scroll">
       <div className="cb-options" role="group" aria-label="参考方式">{options.map(id=>
        <button key={id} type="button" aria-pressed={mode===id} onClick={()=>setMode(id)}>{caseModes[id].title}</button>)}</div>
       <label>{visual?'商品与画面要求':'行业、商品或创作要求'}{(mode!=='adapt'||props.hasProduct)&&<em>选填</em>}
        <textarea rows={2} maxLength={output.limit} value={business} onChange={event=>changeBusiness(event.target.value)}
          placeholder={visual?'例如，展示通勤外套的翻领和袖口':'例如，帮顾客挑选适合通勤的外套'}/></label>
       <label>{caseModes[mode].label}{mode==='facts'&&(business.trim()||props.hasProduct)&&<em>选填</em>}
        <textarea rows={4} value={source} maxLength={output.limit} onChange={event=>changeSource(event.target.value)} placeholder={caseModes[mode].hint}/></label>
       <label>保留或修改 <em>选填</em>
         <input value={extra} maxLength={1500} placeholder={visual?'保留包装原字，背景换成浴室台面':'例如，保留反转结局，改成店内对话'} onChange={event=>changeExtra(event.target.value)}/></label>
       <section className="cb-direction">
        <details><summary>{visual?'查看画面要求':'查看编排方式'}</summary><p>{caseGoal(props)}</p></details>
        {props.onVideo&&<button type="button" onClick={()=>{close();props.onVideo?.();}}>拆解参考视频 <ArrowRight size={13}/></button>}
       </section>
      </div>
      <footer>
       <small role="status">{changed?'创作内容已更新，请关闭后重新打开。':output.error||'填入后可编辑，不会自动生成或扣费。'}</small>
       <button className="cb-use" type="button" onClick={apply} disabled={!!output.error||changed||props.disabled}>
          {visual?'填入创作要求':'填入编导对话'}
       </button>
      </footer>
     </div>
   </dialog>,document.body)}
 </>;
}
