'use client';

import {useEffect,useState} from 'react';
import {offsetDashboardDate,shanghaiToday,validDashboardRange} from '@/lib/operating-dashboard';
import {Pager} from '@/components/white-label-members';

const labels={earned:'充值返点',refund:'退款冲回',settled:'已付结算'} as const;
type Entry={id:number;kind:keyof typeof labels;reference:string;occurred_at:string;principal:number;rate_bps:number|null;amount:number;profile_id:string|null};
type Statement={version:number;rateBps:number;balance:number|null;earned:number;refunded:number;settled:number;total:number;rows:Entry[]};
type Props={partner:string;site?:string;siteNames:Record<string,string>;token?:string;portal?:boolean;canWrite?:boolean;onUnlock?:()=>void};
const yuan=(value:number)=>value.toLocaleString('zh-CN',{style:'currency',currency:'CNY'});
const clock=(value:string)=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const percentage=(bps:number)=>String(bps/100)+'%';

export function RebateStatement({partner,site,siteNames,token,portal=false,canWrite=false,onUnlock}:Props) {
  const [start,setStart]=useState(()=>offsetDashboardDate(shanghaiToday(),-29)),[end,setEnd]=useState(shanghaiToday);
  const [page,setPage]=useState(1),[revision,refresh]=useState(0);
  const [result,setResult]=useState<{key:string;data?:Statement;error?:string}>();
  const [percent,setPercent]=useState(''),[amount,setAmount]=useState(''),[receipt,setReceipt]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const api=portal?'/api/partner':'/api/admin/white-label/rebates';
  const key=JSON.stringify([partner,site,start,end,page,revision,portal,token]);
  const data=result?.key===key?result.data:undefined;
  useEffect(()=>{
    if(!partner || !validDashboardRange(start,end))return;
    const ctrl=new AbortController(),q=new URLSearchParams({partner,mode:'rebates',start,end,page:String(page)});
    if(site)q.set('site',site);
    fetch(api+'?'+q,{signal:ctrl.signal,cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}})
      .then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error || '读取失败');if(!ctrl.signal.aborted){setResult({key,data:b});setPercent(String(b.rateBps/100));}})
      .catch(e=>{if(!ctrl.signal.aborted)setResult({key,error:e.message});});
    return ()=>ctrl.abort();
  },[partner,site,start,end,page,revision,api,token,key]);
  async function submit(action:'rate'|'settle') {
    if(!data || busy)return;
    const bps=Math.round(Number(percent)*100);
    if(action==='rate' && (!/^\d{1,3}(?:\.\d{1,2})?$/.test(percent) || bps>10000)){setMessage('请输入 0 到 100 之间的百分比，最多两位小数。');return;}
    if(action==='settle' && !window.confirm('确认已实际支付 '+yuan(Number(amount))+'，并按此流水登记结算？'))return;
    setBusy(true);setMessage('');
    try {
      const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify(action==='rate'?{action,partner,version:data.version,rateBps:bps}:{action,partner,amount,receipt})});
      const b=await r.json();if(r.status===428)onUnlock?.();if(!r.ok)throw Error(b.error || '保存失败');
      setMessage(action==='rate'?'新比例已生效。':'已登记付款流水。');setAmount('');setReceipt('');setPage(1);refresh(n=>n+1);
    }catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  if(!partner)return <section className="wlc-card"><h2>充值返点</h2><p>选择一个代理商，查看返点比例和结算账单。</p></section>;
  return <section className="wlc-card"><div className="wlc-listhead"><div><h2>充值返点</h2><p>按该代理名下会员的实际充值入账。退款按原单比例冲回。</p></div>
    <button className="wl-action" onClick={()=>refresh(n=>n+1)}>刷新账单</button></div>
    <div className="wlc-scope"><label>开始日期<input type="date" value={start} max={end} onChange={e=>{setStart(e.target.value);setPage(1);}}/></label>
    <label>结束日期<input type="date" value={end} min={start} max={shanghaiToday()} onChange={e=>{setEnd(e.target.value);setPage(1);}}/></label></div>
    {message && <p role="status">{message}</p>}
    {!validDashboardRange(start,end)?<p role="alert">请选择截至今天、最多 366 天的日期范围。</p>:result?.key===key && result.error?<p role="alert">{result.error}</p>:!data?<p>正在读取账单…</p>:<>
    <dl className="wlc-rebate-totals">{[['当前比例',percentage(data.rateBps)],['期间返点',yuan(data.earned)],['退款冲回',yuan(data.refunded)],
      ...(!site?[['期间已付',yuan(data.settled)],['累计待结算',yuan(data.balance ?? 0)]]:[])].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {canWrite && !portal && !site && <details className="wlc-rebate-edit"><summary>设置比例与登记结算</summary>
      <form className="wlc-form" onSubmit={e=>{e.preventDefault();void submit('rate');}}><label>新充值返点比例（%）<input required type="number" value={percent} min="0" max="100" step="0.01" onChange={e=>setPercent(e.target.value)}/></label>
        <button className="wl-action" disabled={busy || Number(percent)*100===data.rateBps}>保存比例</button></form>
      <p>保存后对新到账订单生效。设为 0 可暂停新返点。</p>
      <form className="wlc-form" onSubmit={e=>{e.preventDefault();void submit('settle');}}><label>已打款金额（元）<input required type="number" min="0.01" max={Math.max(0,data.balance ?? 0)} step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <label>付款流水号<input required minLength={4} maxLength={100} value={receipt} onChange={e=>setReceipt(e.target.value)}/></label><button disabled={busy || (data.balance ?? 0)<=0} className="wl-action">登记已打款</button></form></details>}
    <div className="wlc-table"><table><thead><tr>{['北京时间','站点','类型','订单 / 流水','原金额','比例','返点变动'].map(v=><th key={v}>{v}</th>)}</tr></thead>
    <tbody>{data.rows.map(r=><tr key={r.id}><td>{clock(r.occurred_at)}</td><td>{r.profile_id?siteNames[r.profile_id] || '贴牌站点':'代理结算'}</td><td>{labels[r.kind]}</td><td>{r.reference}</td><td>{yuan(r.principal)}</td><td>{r.rate_bps===null?'—':percentage(r.rate_bps)}</td><td>{yuan(r.amount)}</td></tr>)}</tbody></table></div>
    {!data.rows.length && <p>所选期间暂无返点流水。</p>}<Pager page={page} total={data.total} size={10} change={setPage}/></>}
  </section>;
}
