"use client";
import {useState,useEffect} from 'react';
import {measureCurve,describeCurve,type Dot} from '@/lib/business-ip/creator-curve';

export function CreatorChart({files,append}:{files:File[];append:(s:string)=>void}){
 const [page,setPage]=useState(0),[src,setSrc]=useState('');
 const [points,setPoints]=useState<Dot[]>([]),[chart,setChart]=useState(false);
 const [duration,setDuration]=useState(''),[ceiling,setCeiling]=useState('100'),[floor,setFloor]=useState('0');
 const [quote,setQuote]=useState('');
 useEffect(()=>{
  const f=files[page];if(!f)return;
  const url=URL.createObjectURL(f);setSrc(url);return ()=>URL.revokeObjectURL(url);
 },[files,page]);
 const data=duration&&ceiling&&floor?measureCurve(points,Number(duration),Number(ceiling),Number(floor)):[];
 const label=points.length===0?'先点坐标区左下角（0 秒）':points.length===1?'再点坐标区右上角':'沿同一条曲线点选想核对的位置';
 return <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
 <div className="flex flex-wrap items-center gap-3">
 {files.map((_,i)=><button type="button" key={i} aria-pressed={page===i} className={page===i?'font-semibold text-[var(--primary)]':''} onClick={()=>{setPage(i);setPoints([]);setQuote('');setDuration('');setCeiling('100');setFloor('0')}}>原图 {i+1}</button>)}
 <button type="button" className="ml-auto text-[var(--primary)]" aria-expanded={chart} onClick={()=>setChart(!chart)}>{chart?'收起曲线':'读留存曲线'}</button></div>
 {chart&&<><p>只读从 0 秒开始、刻度均匀的留存曲线。横轴末秒填所选右端刻度，看不清坐标请换图。</p><div className="grid grid-cols-3 gap-2">
 {([['横轴末秒',duration,setDuration],['纵轴最低 %',floor,setFloor],['纵轴最高 %',ceiling,setCeiling]] as const).map(([name,x,update])=><label key={name}>{name}<input type="number" min="0" className="w-full rounded border p-1" value={x} onChange={e=>update(e.target.value)}/></label>)}</div><strong className="text-[var(--primary)]">{label}</strong></>}
 {src&&<div className={'overflow-auto rounded-lg bg-[var(--muted)] '+(chart?'max-h-[44vh]':'max-h-44')}><div style={{position:'relative',width:chart?'100%':'min(100%, 360px)',margin:'auto'}}>
 <img alt={'本机截图 '+(page+1)} draggable={false} src={src} style={{display:'block',width:'100%',cursor:chart?'crosshair':'default'}} onClick={e=>{if(!chart||points.length>=22)return;const r=e.currentTarget.getBoundingClientRect();setPoints(p=>[...p,{x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}])}}/>
 {chart&&points.map((p,i)=><span aria-hidden key={i} style={{position:'absolute',pointerEvents:'none',left:p.x*100+'%',top:p.y*100+'%',transform:'translate(-50%,-50%)',width:12,height:12,borderRadius:'50%',border:'2px solid white',background:i<2?'#245AEA':'#c62d4b',boxShadow:'0 0 0 1px #213354'}}/>)}</div></div>}
 {chart&&<><div className="flex gap-4"><button type="button" onClick={()=>setPoints(points.slice(0,-1))} disabled={!points.length}>撤销一点</button><button type="button" onClick={()=>setPoints([])}>重新标点</button></div>
 {points.length>=3&&!data.length&&<p role="alert">请检查坐标方向、数值范围和标点是否落在坐标区内。</p>}
 {!!data.length&&<><p>{describeCurve(data)}</p><input value={quote} maxLength={400} placeholder="对应口播或画面（选填）" className="w-full rounded border p-2" onChange={e=>setQuote(e.target.value)}/>
 <button type="button" className="text-[var(--primary)]" onClick={()=>{append('截图'+(page+1)+' '+describeCurve(data)+(quote.trim()?' 对应口播或画面：'+quote.trim():''));setPoints([]);setQuote('');setChart(false)}}>将估读结果写入核对区</button></>}</>}
 </div>
}
