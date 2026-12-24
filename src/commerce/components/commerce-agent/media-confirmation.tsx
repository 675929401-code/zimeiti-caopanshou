'use client';
import {useCommerceQuoteCash,QuoteCashNotice} from './commerce-wallet';
import {useCallback,useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';

export type TransferReview={segments?:number[];duration?:number;rows:{id:string;label:string;destination:string;type:string;name:string}[]};
type Details={quoteId:string;amount:number;title:string;model:string;billing:string;notice:string;expiresAt:number;review?:TransferReview};
export function useMediaConfirmation(){
  const [details,setDetails]=useState<Details|null>(null);
  const pending=useRef<((ok:boolean)=>void)|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const approve=useCallback((value:Details)=>new Promise<boolean>(resolve=>{
    if(pending.current){resolve(false);return;}
    pending.current=resolve;setDetails(value);
  }),[]);
  const settle=useCallback((ok:boolean)=>{
    const finish=pending.current;
    pending.current=null;
    setDetails(null);finish?.(ok);
  },[]);
  useEffect(()=>()=>{pending.current?.(false);pending.current=null;},[]);
  useEffect(()=>{
    if(!details)return;
    const el=dialog.current;
    if(!el){settle(false);return;}
    el.returnValue='';
    if(!el.open)el.showModal();
    const timer=setTimeout(()=>el.close('expired'),Math.max(0,details.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[details,settle]);
  const quoteCash=useCommerceQuoteCash(details?.quoteId,details?.amount);
  const review=details?.review;
  const confirmation=details?<dialog ref={dialog} aria-label={'确认'+details.title} className="ca-media-confirm" onClose={e=>settle(e.currentTarget.returnValue==='accept')}>
    <div>
      <header><strong>确认{details.title}</strong><button type="button" onClick={()=>dialog.current?.close()} aria-label="关闭确认框"><X size={17}/></button></header>
      <div className="ca-quote-model">{details.model}{review?.duration?' · '+review.duration+' 秒':''}</div>
      {review?.segments&&review.segments.length>1&&<p>自动续接 {review.segments.length} 段（{review.segments.join(' + ')} 秒），合成为一条视频。</p>}
      {review&&review.rows.length>0&&<><div className="ca-ref-caption">素材与模型接收顺序</div>
        <ol>{review.rows.map((r,i)=><li key={i}>
          {r.type.startsWith('image/')?<img src={'/api/commerce/assets/'+encodeURIComponent(r.id)} alt={r.label}/>:<span>{r.type.startsWith('audio/')?'音频':'视频'}</span>}
          <b>{r.label}</b><span title={r.name}>{r.name}</span><strong>→ {r.destination}</strong>
        </li>)}</ol>
        {review.rows.some(r=>r.type.startsWith('audio/'))&&<p>音频作为声音参考，具体音色和对白取决于模型。</p>}
      </>}
      <p className="ca-quote-bill">{details.billing}</p>
      <QuoteCashNotice state={quoteCash}/>
      {details.notice&&<p>{details.notice.trim()}</p>}
      <footer><button type="button" onClick={()=>dialog.current?.close()}>取消</button><button type="button" disabled={quoteCash.blocked} onClick={()=>dialog.current?.close(details.expiresAt>Date.now()?'accept':'expired')}>开始生成</button></footer>
    </div>
  </dialog>:null;
  return {approve,confirmation};
}
