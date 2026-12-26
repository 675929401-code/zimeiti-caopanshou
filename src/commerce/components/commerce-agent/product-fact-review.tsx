'use client';
import {useEffect,useRef,useState} from 'react';
import {Check,FileSearch,Mic,ScanText} from 'lucide-react';
import {
  collectFacts,composeFactBrief,conflicting,factLocation,fieldNames,
  type Decision,type FactRef,type FactSheet,type Field,type ProductRead,type Reading
} from '@/commerce/shared/product-facts';
import s from './product-fact-review.module.css';

type FileRef=FactRef&{name:string;blob?:Blob};
type Props={
  owner:string;files:FileRef[];initial:FactSheet;changed:boolean;
  save:(value:FactSheet,apply:boolean)=>void;
};
export function ProductFactReview({owner,files,initial,changed,save}:Props){
  const [sheet,setSheet]=useState(initial);
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();},[]);
  const groups=collectFacts(sheet);
  const pending=Array.from(groups.keys()).filter(field=>!sheet.choices[field]).length;
  const conflicts=Array.from(groups.values()).filter(conflicting).length;
  function update(value:FactSheet){
    const next={...value,lastWritten:sheet.applied??sheet.lastWritten,applied:undefined};
    setError('');setSheet(next);save(next,false);
  }
  function decide(field:Field,choice:Decision){update({...sheet,choices:{...sheet.choices,[field]:choice}});}
  async function read(file:FileRef){
    if(request.current)return;
    const controller=new AbortController();request.current=controller;setBusy(file.id);setError('');
    try{
      const form=new FormData();
      if(file.serverId)form.set('assetId',file.serverId);
      else if(file.blob)form.set('file',file.blob,'material');
      else throw Error('原素材已失效，请重新添加');
      const response=await fetch('/api/commerce/studio/product-evidence',{method:'POST',headers:{'x-commerce-owner-key':owner},
        body:form,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(290000)]),cache:'no-store'});
      const result=await response.json() as ProductRead&{error?:string};
      if(!response.ok||!Array.isArray(result.lines))throw Error(result.error||'暂时无法读取，请稍后重试');
      if(controller.signal.aborted)return;
      const manual=sheet.reads[file.id]?.lines.filter(line=>line.kind==='manual')||[];
      update({...sheet,choices:{},reads:{...sheet.reads,[file.id]:{...result,lines:[...result.lines,...manual]}}});
    }catch(e){
      if(!controller.signal.aborted)setError(e instanceof Error?e.message:'读取未完成，请重试');
    }finally{request.current=null;if(!controller.signal.aborted)setBusy('');}
  }
  function groupRepeatedFrames(options:Reading[],choice?:Decision){
    const map=new Map<string,{row:Reading;times:number[]}>();
    for(const row of options){
      const ref=row.source>0?sheet.refs[row.source-1]:undefined;
      const origin=ref?sheet.reads[ref.id].lines[row.line]:undefined;
      if(origin?.kind!=='frame'){map.set(row.key,{row,times:[]});continue;}
      // Only fold duplicate readings within the same video, never across
      // files or between audio and the on-screen text.
      const key=JSON.stringify([row.source,row.raw,row.value,row.condition]);
      const group=map.get(key)||{row,times:[]};
      if(choice?.kind==='use'&&row.key===choice.key)group.row=row;
      if(origin.start!==undefined&&!group.times.includes(origin.start))group.times.push(origin.start);
      map.set(key,group);
    }
    return [...map.values()];
  }
  function sourceLabel(row:Reading,times:number[]){
    if(!row.source)return '你的要求';
    if(row.source===-1)return '商家补充';
    const ref=sheet.refs[row.source-1],item=sheet.reads[ref.id].lines[row.line];
    if(times.length>1)return '素材 '+row.source+' · 视频画面 '+times.join('、')+' 秒 · 各帧位置见原文';
    return '素材 '+row.source+' · '+factLocation(item);
  }
  function confirm(){
    try{const applied=composeFactBrief(sheet);save({...sheet,applied,lastWritten:applied},true);}
    catch(e){setError((e as Error).message);}
  }
  let preview='';
  if(!pending)try{preview=composeFactBrief(sheet);}catch{/* Show the specific issue when applying. */}
  return <section data-testid="product-review" className={s.root}>
    <p>核对后只把选定的资料写进创作要求。参考视频中的卖点和价格需要你确认。</p>
    {changed&&<div className={s.warn} role="status">要求或素材已变化，原选择已失效。请重新核对。</div>}
    <details className={s.original}><summary>查看原始要求</summary><p>{sheet.original||'尚未填写创作要求'}</p></details>
    <fieldset disabled={!!busy}>
      {sheet.refs.length>0&&<div className={s.sources}>
        <h3>核对来源</h3>
        <p>由本站临时读取所选文件。视频只取样画面并转写音轨。单份不超过 48 MB，音视频不超过两分钟。</p>
        {sheet.refs.map((ref,index)=>{
          const file=files.find(m=>m.id===ref.id),result=sheet.reads[ref.id],audio=ref.type.startsWith('audio/'),video=ref.type.startsWith('video/');
          const manual=result?.lines.find(l=>l.kind==='manual')?.text||'';
          const label=audio?'转写录音':video?'读取画面和语音':'读取图片文字';
          return <div className={s.source} key={ref.id}>
            <div className={s.row}>
              {audio?<Mic size={16}/>:video?<FileSearch size={16}/>:<ScanText size={16}/>}
              <span className={s.filename} title={file?.name}>素材 {index+1} · {file?.name||'留在原对话中'}</span>
              {file&&<button type="button" aria-label={label+' '+(index+1)} onClick={()=>void read(file)}>
                {busy===ref.id?'读取中…':result?.sha256?'重新读取':label}</button>}
            </div>
            {result?.warnings.map((note,i)=><p className={s.warn} key={i}>{note}</p>)}
            {result?.lines.length?<details><summary>查看原文 · {result.lines.length} 条</summary>
              {result.lines.map((line,i)=><p key={i}><small>{factLocation(line)}</small><br/>{line.text}</p>)}</details>:null}
            {file&&<details><summary>补录这份素材里的文字</summary>
              <input aria-label={'补录素材 '+(index+1)} maxLength={300} placeholder="例如，包装标注净含量 250 克" value={manual} onChange={e=>{
                const lines=result?.lines.filter(l=>l.kind!=='manual')||[];
                if(e.target.value)lines.push({kind:'manual',text:e.target.value});
                update({...sheet,choices:{},reads:{...sheet.reads,[ref.id]:{sha256:result?.sha256||'',warnings:result?.warnings||[],lines}}});
              }}/></details>}
          </div>;
        })}
      </div>}
      <label className={s.add}>补充商品资料
        <input aria-label="补充商品资料" value={sheet.notes||''} maxLength={600} placeholder="例如，售价 99 元，容量 500 毫升" onChange={e=>update({...sheet,notes:e.target.value,choices:{}})}/>
      </label>
      <div className={s.row}><h3>待核对的资料</h3><span>{groups.size} 项{conflicts?' · '+conflicts+' 项有不同说法':''}</span></div>
      {!groups.size&&<p>暂未找到可核对的参数。可以读取素材、补充带单位的原文，或明确不写具体参数。</p>}
      {[...groups].map(([field,options])=>{
        const d=sheet.choices[field];
        return <section className={s.group} key={field} data-fact={field} aria-label={fieldNames[field]}>
          <div className={s.row}><strong>{fieldNames[field]}</strong>
            {conflicting(options)&&<b>有不同说法</b>}
            <span>{d?.kind==='omit'?'本次不写':d?'已选择':'待确认'}</span></div>
          {groupRepeatedFrames(options,d).map(({row,times},index)=><label key={row.key} className={s.option}>
            <input type="radio" name={'choice-'+field} aria-label={fieldNames[field]+' '+row.value+' 来源 '+(index+1)}
              checked={d?.kind==='use'&&d.key===row.key} onChange={()=>decide(field,{kind:'use',key:row.key})}/>
            <span><strong>{row.value}</strong>{row.condition?' · '+row.condition:''}
              <small>{sourceLabel(row,times)}</small><q>{row.raw}</q></span>
          </label>)}
          <div className={s.actions}>
            <button type="button" aria-pressed={d?.kind==='correct'} onClick={()=>decide(field,{kind:'correct',value:'',condition:''})}>手动修正</button>
            <button type="button" aria-pressed={d?.kind==='omit'} onClick={()=>decide(field,{kind:'omit'})}>本次不写</button>
          </div>
          {d?.kind==='correct'&&<div className={s.row}>
            <input aria-label={'修正'+fieldNames[field]} value={d.value} maxLength={60} placeholder={'填写'+fieldNames[field]+'及单位'} onChange={e=>decide(field,{...d,value:e.target.value})}/>
            <input aria-label={fieldNames[field]+'适用条件'} value={d.condition} maxLength={60} placeholder="适用条件，例如仅会员" onChange={e=>decide(field,{...d,condition:e.target.value})}/>
          </div>}
        </section>;
      })}
      {preview&&<details className={s.preview} open><summary>写入创作要求的内容</summary><p>{preview}</p></details>}
    </fieldset>
    <footer className={s.footer}>
      <span role="status">{busy?'正在读取，关闭可停止等待':pending?'还有 '+pending+' 项待核对':'只更新草稿，不提交生成'}</span>
      <button type="button" disabled={!!pending||!!busy} onClick={confirm}><Check size={15}/>确认并写入</button>
    </footer>
    {error&&<p className={s.warn} role="alert">{error}</p>}
  </section>;
}
