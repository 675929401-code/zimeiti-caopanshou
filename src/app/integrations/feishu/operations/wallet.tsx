'use client';
import { useEffect, useState } from 'react';
import { BUSINESS_DATA_SCHEMA, BUSINESS_DATA_STANDARD } from '@/lib/business-data-standard';
import type { historicalBillingEvidence } from '@/lib/business-billing-evidence';
import s from './workspace.module.css';

type Cursor={before:string;creditOffset:number;cashOffset:number};
type Movement={
 id:string|number;category:'credits'|'cash';signedAmount:number;balanceAfter:number|null;
 createdAt:string|null;flow:string;billingEvidence:ReturnType<typeof historicalBillingEvidence>;
};
type Records={transactions:Movement[];next:Cursor|null};
const format=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8}):'待核实';
const time=(t:string|null)=>t&&Number.isFinite(Date.parse(t))?new Date(t).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'}):'日期待核';
const label=(v:string)=>Object.hasOwn(BUSINESS_DATA_STANDARD.flows,v)?BUSINESS_DATA_STANDARD.flows[v as keyof typeof BUSINESS_DATA_STANDARD.flows]:'用途待核';
const size=20;
function PriceProof({item}:{item:Movement}){
 const proof=item.billingEvidence;
 const isUse=item.flow==='consumption';
 const status=proof.status==='recorded_snapshot'?'查看当时价格':proof.status==='missing_snapshot'?'快照缺失':'快照不完整';
 return <details className={s.itemDetails}>
  <summary>{isUse?status:'查看流水编号'}</summary>
  <dl>
   <div><dt>钱包流水编号</dt><dd>{item.id}</dd></div>
   {proof.walletOperation&&<div><dt>钱包操作号</dt><dd>{proof.walletOperation}</dd></div>}
   {isUse&&<>
    <div><dt>智能体 / 模型</dt><dd>{proof.agentName||'待核实'} / {proof.modelName||'待核实'}</dd></div>
    <div><dt>原笔计费 / 调用成本（元）</dt><dd>{format(proof.recordedSaleRmb)} / {format(proof.recordedCostRmb)}</dd></div>
    {proof.quantity.total_tokens!=null&&<div><dt>原始用量（Token）</dt><dd>{proof.quantity.total_tokens}</dd></div>}
    <div><dt>原始计价依据</dt><dd>{proof.description}</dd></div>
   </>}
  </dl>
 </details>;
}

export function WalletHistory({token,userId}:{token:string;userId:string}){
 const [path,setPath]=useState<Cursor[]>([]);
 const [rows,setRows]=useState<Records|null>(null);
 const [error,setError]=useState('');
 const cursor=path.at(-1);
 useEffect(()=>{
  if(!cursor)return;
  const controller=new AbortController();
  async function load(){
   if(!cursor)return;
   const query=new URLSearchParams({dataset:'wallet',userId,pageSize:String(size),before:cursor.before,creditOffset:String(cursor.creditOffset),cashOffset:String(cursor.cashOffset)});
   const response=await fetch('/api/admin/business-data?'+query,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error(response.status===403||response.status===401?'权限或验证已变化，请重新核验账户。':'钱包暂时读取失败，请重新读取。');
   const body=await response.json(), result:Records=body.data?.data;
   const invalid='原始流水尚未核实，本页不显示推算值。';
   if(body.schemaVersion!==BUSINESS_DATA_SCHEMA||body.dataset!=='wallet'||body.writePerformed!==false||!Array.isArray(result?.transactions)||result.transactions.length>size||
    !result.transactions.every(r=>r?.billingEvidence?.schemaVersion==='historical_billing_evidence.v1'&&['credits','cash'].includes(r.category)))throw Error(invalid);
   const next=result.next;
   if(next!==null&&(!next||next.before!==cursor.before||![next.creditOffset,next.cashOffset].every(Number.isSafeInteger)||
    next.cashOffset<cursor.cashOffset||next.creditOffset<cursor.creditOffset||!result.transactions.length||
    next.creditOffset+next.cashOffset!==cursor.creditOffset+cursor.cashOffset+result.transactions.length))throw Error(invalid);
   if(!controller.signal.aborted)setRows(result);
  }
  load().catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error&&/^(权限|钱包|原始)/.test(e.message)?e.message:'读取中断，请重试。');});
  return ()=>controller.abort();
 },[token,userId,cursor]);
 function go(target:Cursor[]){setError('');setRows(null);setPath(target)}
 function open(){go([{before:new Date().toISOString(),creditOffset:0,cashOffset:0}])}
 return <section className={s.wallet}>
  <div className={s.drillActions}>{cursor?<><button onClick={()=>go([])}>收起钱包流水</button><button onClick={open}>重新读取流水</button></>:<button onClick={open}>查看钱包流水与历史价格</button>}</div>
  {cursor&&<>
   <h3>个人钱包 · 全部历史</h3>
   <p className={s.help}>截至 {time(cursor.before)}，独立于上方日期筛选。按实际变动分列积分与现金，退款单列。双钱包扣款可能对应同一次使用，不能按行累加计费或成本。</p>
   {error?<p role="alert">{error}</p>:!rows?<p role="status">正在核对钱包流水…</p>:!rows.transactions.length?<p className={s.empty}>此账户没有钱包流水。</p>:<>
    <div className={s.tableScroll}><table className={s.walletTable}>
     <thead><tr><th>变动时间</th><th>用途</th><th>钱包</th><th>本次变动</th><th>变动后余额</th><th>历史凭据</th></tr></thead>
     <tbody>{rows.transactions.map(item=><tr key={item.category+':'+item.id}>
      <td>{time(item.createdAt)}</td><td>{label(item.flow)}</td><td>{item.category==='cash'?'平台现金（元）':'积分'}</td>
      <td>{format(item.signedAmount)}</td><td>{format(item.balanceAfter)}</td><td><PriceProof item={item}/></td>
     </tr>)}</tbody>
    </table></div>
    <div className={s.turnPage}><button disabled={path.length===1} onClick={()=>go(path.slice(0,-1))}>上一页流水</button><span>第 {path.length} 页</span><button disabled={!rows.next} onClick={()=>rows.next&&go([...path,rows.next])}>下一页流水</button></div>
   </>}
  </>}
 </section>;
}
