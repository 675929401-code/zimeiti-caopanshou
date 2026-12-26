'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import {X} from 'lucide-react';
import {parseVideoTokenMaxCharge} from '@/lib/video-model-capabilities';

/** Display only measured seconds returned in the server quote. */
export function videoSecondsLabel(quote:{sourceBillingSeconds?:number;outputBillingSeconds?:number;inputVideoPriceFactor?:number},trimmed=false){
  const source=quote.sourceBillingSeconds,output=quote.outputBillingSeconds;
  if(!source||!output||!Number.isFinite(source)||!Number.isFinite(output)||source<=0||output<=0)return '';
  if(quote.inputVideoPriceFactor===0.6)
    return (trimmed?'已截取原片 ':'原片 ')+source+' 秒（按成片每秒单价的 60% 计费）+ 输出 '+output+' 秒';
  return (trimmed?'已截取原片按 ':'原片按 ')+source+' 秒计费 + 输出 '+output+' 秒，合计计费 '+Number((source+output).toFixed(3))+' 秒';
}

type Check =
  | {kind:'budget';model:string;rate:number;duration:number;resolution:string;withVideo:boolean}
  | {kind:'audio-transfer';count:number}
  | {kind:'replace'};
type Decision = {accepted:true;maxChargeYuan?:number} | null;

// The editor asks for a limit before requesting a quote. Only the separate,
// server-priced confirmation can authorize an order.
export function useVideoPreflight(){
  const [step,setStep]=useState<Check|null>(null);
  const [raw,setRaw]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const pending=useRef<((decision:Decision)=>void)|null>(null);
  const ask=useCallback((request:Check)=>new Promise<Decision>(resolve=>{
    if(pending.current){resolve(null);return;}
    pending.current=resolve;
    setRaw('');
    setStep(request);
  }),[]);
  const settle=useCallback((decision:Decision)=>{
    const resolve=pending.current;
    pending.current=null;
    if(resolve){setStep(null);resolve(decision);}
  },[]);
  useEffect(()=>()=>{pending.current?.(null);pending.current=null;},[]);
  useEffect(()=>{
    if(!step)return;
    const el=dialog.current;
    if(!el){settle(null);return;}
    if(!el.open)el.showModal();
    input.current?.focus();
  },[step,settle]);
  const budget=step?.kind==='budget';
  const maxChargeYuan=parseVideoTokenMaxCharge(raw.trim());
  const invalid=budget&&maxChargeYuan===undefined;
  const audio=step?.kind==='audio-transfer';
  const title=budget?'设置扣款上限':audio?'带入参考音频':'打开编导原稿';
  const modal=step?<dialog className="ca-media-confirm ca-video-preflight" ref={dialog} aria-label={title}
    onCancel={event=>{event.preventDefault();settle(null);}}>
    <form onSubmit={event=>{
      event.preventDefault();
      if(!invalid)settle(budget?{accepted:true,maxChargeYuan}:{accepted:true});
    }}>
      <header><strong>{title}</strong><button type="button" aria-label="关闭" onClick={()=>settle(null)}><X size={17}/></button></header>
      {step.kind==='budget'?<>
        <div className="ca-quote-model">{step.model} · {step.resolution} · {step.duration} 秒</div>
        <p>{step.withVideo?'含参考视频':'不含参考视频'}，每百万 Token ¥{step.rate}。生成后按实际用量结算，结算后释放剩余预留金额。</p>
        <p>若实际费用超出上限，成片会暂停交付，原单和预留金额将保留核对，不会自动追加扣费。请勿重复生成。</p>
        <label className="ca-budget-row">最高扣款金额（元）
          <input inputMode="decimal" autoComplete="off" ref={input} value={raw} placeholder="输入金额"
            aria-invalid={!!raw&&invalid} aria-describedby="ca-budget-hint" onChange={e=>setRaw(e.target.value)}/>
        </label>
        <p id="ca-budget-hint" role="status">{raw&&invalid?'请填写大于 0 的金额，最多保留两位小数。':maxChargeYuan&&step.rate>0&&Number.isSafeInteger(Math.floor(maxChargeYuan*1_000_000/step.rate))?`按此费率约可覆盖 ${Math.floor(maxChargeYuan*1_000_000/step.rate).toLocaleString('zh-CN')} Token，实际用量以本次生成为准。`:'下一步核对报价和素材，确认生成后才会预留金额。'}</p>
      </>:audio?<p>将相连的 {step.count} 份音频作为声音参考带到视频制作。你可以在制作页核对素材，本次操作不会生成视频或扣费。</p>:<p>这会用原脚本和对应的参考素材替换当前视频编辑内容。取消可保留当前编辑。</p>}
      <footer><button type="button" onClick={()=>settle(null)}>取消</button>
        <button type="submit" disabled={invalid}>{budget?'核对报价':audio?'转到视频制作':'打开原稿'}</button></footer>
    </form>
  </dialog>:null;
  return {ask,modal};
}
