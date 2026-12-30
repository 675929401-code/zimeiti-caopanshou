"use client";
import {useEffect,useRef,useState} from 'react';
import {screenReading} from '@/lib/business-ip/creator-ocr';
import {CreatorChart} from './creator-chart';
import {sheetText} from '@/lib/business-ip/creator-sheet';
import {ScanText,Sheet} from 'lucide-react';
import {reviewNumbers} from '@/lib/business-ip/creator-metrics';

type OcrWorker={recognize:(file:File)=>Promise<{data:{text:string;confidence:number}}>;terminate:()=>Promise<void>};
type OCR={createWorker:(name:string,mode:number,options:Record<string,unknown>)=>Promise<OcrWorker>};
let loading:Promise<OCR>|null=null;
function loadReader(){
 if(!loading)loading=new Promise<OCR>((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/creator-ocr/tesseract.min.js';
  script.onload=()=>{const api=(window as Window&{Tesseract?:OCR}).Tesseract;if(api)resolve(api);else reject()};
  script.onerror=()=>reject();
  document.head.appendChild(script);
 }).catch(()=>{loading=null;throw Error('识别组件未能加载，请粘贴文字。')});
 return loading;
}

export function CreatorReader({value,onAdd,limit=12000}:{value:string;onAdd:(text:string)=>void;limit?:number}){
 const input=useRef<HTMLInputElement>(null);
 const [status,setStatus]=useState('');
 const [reading,setReading]=useState(false);
 const [pending,setPending]=useState('');
 const [photos,setPhotos]=useState<File[]>([]);
 const [source,setSource]=useState<string|null>(null);
 const [table,setTable]=useState(false);
 const [busy,setBusy]=useState(false);
 const csv=useRef<HTMLInputElement>(null);
 function preview(text:string){
  try{
   const result=sheetText(text);
   setPending(result.text);setTable(true);setSource(null);
   setStatus('已按行分成 '+result.count+' 条记录，跳过 '+result.skipped+' 列。请核对单位和统计范围，补全缺少的秒或百分号。');
  }catch(e){setStatus(e instanceof Error?e.message:'表格读取失败，请重新复制。')}
 }
 async function importCSV(file:File){
  if(file.size>1024*1024){setStatus('文件超过 1 MB，请复制需要分析的几行。');return}
  setBusy(true);
  try{
   const bytes=await file.arrayBuffer();
   let text='';
   try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
   catch{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes)}
   preview(text);
  }catch{setStatus('文件无法读取，请从 Excel 或 WPS 复制表头和数据行。')}
  finally{setBusy(false)}
 }
 const job=useRef(0);
 const numbers=useRef<OcrWorker|null>(null);
 const worker=useRef<OcrWorker|null>(null);
 useEffect(()=>()=>{job.current++;void worker.current?.terminate();worker.current=null;void numbers.current?.terminate();numbers.current=null},[]);
 const rows=reviewNumbers(value);
 async function read(files:File[]){
  if(!files.length||reading)return;
  if(files.length>4||files.some(f=>f.size>8*1024*1024||!/^image\/(png|jpeg|webp)$/.test(f.type))){
   setStatus('每次最多 4 张 PNG、JPG 或 WebP，每张不超过 8 MB。也可以直接贴文字。');return;
  }
  setReading(true);setPhotos(files);
  setStatus('正在本机加载识别工具…');
  const n=++job.current;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const current=()=>n===job.current;
  const root=location.origin+'/creator-ocr';
  const work=async()=>{
   const api=await loadReader();
   if(!current())return;
   const create=(name:string)=>api.createWorker(name,1,{workerBlobURL:false,workerPath:root+'/worker.min.js',corePath:root+'/tesseract-core-lstm.wasm.js',langPath:root,cacheMethod:'none',gzip:true,errorHandler:()=>{}});
   const reader=await create('chi_sim+eng');
   if(!current()){await reader.terminate();return}
   worker.current=reader;
   let warnings=0;
   for(const [i,file] of files.entries()){
    if(!current())return;
    setStatus('本机识别中 · '+(i+1)+' / '+files.length);
    try{
     const img=await createImageBitmap(file);
     const tooLarge=img.width*img.height>16000000;img.close();if(tooLarge)throw Error();
     const {data}=await reader.recognize(file);
     if(!current())return;
     let digits='';
     if(/播放量完播率/.test(data.text.replace(/\s/g,''))){
       setStatus('正在核对两列数字 · '+(i+1)+' / '+files.length);
       if(!numbers.current){
        const numeric=await create('eng');
        if(!current()){await numeric.terminate();return}
        numbers.current=numeric;
       }
       digits=(await numbers.current.recognize(file)).data.text;
     }
     if(!current())return;
     const {text,review}=screenReading(data.text,digits);
     if(!text)throw Error();
     if(data.confidence<80||review)warnings++;
     setPending(p=>[p,'截图'+(i+1)+'：'+text].filter(Boolean).join('\n\n'));
    }catch{if(current()){warnings++;setPending(p=>p+'\n截图'+(i+1)+'：未能读清，可手填或删除这一行。')}}
   }
   if(current())setStatus(warnings?'部分内容不清楚，请对照原图改好数字、单位和时间。':'请核对数字和单位，补上每张图的作品名和统计时间。');
  };
  try{await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(reject,Math.min(180000,45000*files.length+15000))})])}
  catch{if(current()){setStatus('本机未能完成识别，可对照截图手填或标注曲线。');setPending(p=>p||'截图1：')}}
  finally{clearTimeout(timer);if(current()){job.current++;void worker.current?.terminate();worker.current=null;void numbers.current?.terminate();numbers.current=null;setReading(false)}}
 }
 return <section className="space-y-2 text-sm leading-6">
  <div className="flex flex-wrap items-center gap-2">
   <input type="file" ref={input} hidden multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{void read(Array.from(e.target.files||[]));e.target.value=''}}/>
   <button className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[var(--primary)]" type="button" disabled={reading||!!photos.length||source!==null||table} onClick={()=>input.current?.click()}><ScanText size={16}/>读取数据截图</button>
   <button className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[var(--primary)]" type="button" aria-expanded={source!==null} disabled={busy||reading||!!photos.length||table} onClick={()=>{setStatus('');setSource(source===null?'':null)}}><Sheet size={16}/>粘贴表格 / 导入 CSV</button>
   <span className="text-[var(--text-secondary)]">电脑、手机截图均可。请先遮住隐私，图片与表格仅在本机读取。</span>
  </div>
  {source!==null&&<div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
   <p>在 Excel 或 WPS 复制表头和数据，按 Ctrl+V 粘贴。每次最多 25 行，请分开导入账号和单条作品数据。</p>
   <textarea aria-label="粘贴表格" rows={3} className="w-full rounded-lg border border-[var(--border)] p-2" placeholder="作品标题　统计时间　播放量　完播率" value={source} onChange={e=>setSource(e.target.value)} disabled={busy}/>
   <input ref={csv} type="file" accept=".csv,text/csv" hidden onChange={e=>{const file=e.target.files?.[0];if(file)void importCSV(file);e.target.value=''}}/>
   <div className="flex gap-4"><button type="button" className="text-[var(--primary)] disabled:opacity-50" disabled={!source.trim()||busy} onClick={()=>preview(source)}>预览表格</button>
   <button type="button" disabled={busy} onClick={()=>csv.current?.click()}>选择 CSV 文件</button><button type="button" disabled={busy} onClick={()=>{setSource(null);setStatus('')}}>取消</button></div>
  </div>}
  <p role="status" className="text-[var(--text-secondary)]">{status}</p>
  {(!!photos.length||table)&&!reading&&<div className="space-y-2">
   {!!photos.length&&<CreatorChart files={photos} append={line=>setPending(text=>text+'\n'+line)}/>}
   <textarea aria-label={table?'核对表格文字':'核对截图文字'} rows={5} value={pending} onChange={e=>setPending(e.target.value)} className="w-full rounded-lg border border-[var(--border)] p-3"/>
   <p>仅把核对过的文字加入草稿。不同时间的累计值分开保留。</p>
   <div className="flex gap-4"><button type="button" className="text-[var(--primary)]" disabled={!pending.trim()||value.length+pending.length+1>limit} onClick={()=>{onAdd([value,pending.trim()].filter(Boolean).join('\n'));setPending('');setPhotos([]);setTable(false);setStatus('已加入。请检查下方数据，再发送。')}}>确认加入</button>
   <button type="button" onClick={()=>{setPending('');setPhotos([]);setTable(false);setStatus('')}}>{table?'舍弃表格':'舍弃识别结果'}</button></div>
   {value.length+pending.length+1>limit&&<p>文字过长，请删去无关内容。</p>}
  </div>}
  {rows.length>0&&<div className="rounded-xl bg-[var(--muted)] p-3"><b>数字核对</b> · 每千播和观看占比为本机换算{rows.map((r,i)=><p key={i}>{r}</p>)}</div>}
 </section>
}
