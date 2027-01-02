'use client';
import {useState} from 'react';
import type {ManagementSummary} from '@/lib/business-management-summary';
import s from './workspace.module.css';

type Person = ManagementSummary['people'][number];
type Entry = ManagementSummary['details'][number];
type Scope = keyof ManagementSummary['scopes'];
const precise = (n:number|null) => n===null ? '待核实' : n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8});
const dateText = (value:string|null) => value ? new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '待核实';
const role = (r:Entry) => r.scope==='members'?'会员计费':r.scope?'内部使用':'身份待核';
const PAGE_SIZE=20;

function EntryDetails({row}:{row:Entry}) {
 return <details className={s.itemDetails}>
  <summary>查看计费原单</summary>
  <dl>
   <div><dt>计费编号</dt><dd>{row.id??'编号待核'}</dd></div>
   <div><dt>任务编号</dt><dd>{row.taskId??'未关联任务'}</dd></div>
   <div><dt>模型编号</dt><dd>{row.modelId??'模型待核'}</dd></div>
   <div><dt>当时身份</dt><dd>{role(row)}{row.exempt?' · 免计费':''}</dd></div>
   <div><dt>积分扣减</dt><dd>{precise(row.credits)} 积分</dd></div>
   <div><dt>现金扣减</dt><dd>{precise(row.cash)} 元</dd></div>
   <div><dt>原笔计费</dt><dd>{precise(row.sale)} 元</dd></div>
   <div><dt>原笔成本</dt><dd>{precise(row.cost)} 元</dd></div>
  </dl>
  <p className={s.help}>按原笔计费记录核对。交付、渠道结算和退款归属需凭原任务另核。</p>
 </details>;
}

export function BillingLedger({data,scope,scopeLabel,selected,clearPerson,toPeople}:{
 data:ManagementSummary;scope:Scope;scopeLabel:string;selected:Person|undefined;
 clearPerson:()=>void;toPeople:()=>void;
}) {
 const [service,setService]=useState('');
 const [keyword,setKeyword]=useState('');
 const [page,setPage]=useState(0);
 const source=data.details.filter(r=>selected?r.memberId===selected.id:r.scope===scope);
 const term=keyword.toLowerCase().trim();
 const filtered=source.filter(r=>(!service||service===r.service)&&(!term||[r.name,r.taskId,r.id,r.modelId].some(v=>v?.toLowerCase().includes(term))));
 const start=page*PAGE_SIZE;
 function selectService(value:string){setService(value);setPage(0)}
 function reset(){setKeyword('');selectService('')}
 const groups=data.servicesByScope[scope];
 return <>
  {!selected&&<section className={s.paper}><h2>{scopeLabel} · 服务使用与成本</h2>
   <p className={s.help}>按消费发生时的身份统计。选中服务后，下方显示对应计费原单。</p>
   {groups.length?<div className={s.tableScroll}><table>
    <thead><tr><th>业务服务</th><th>计费记录</th><th>使用人数</th><th>计费金额（元）</th><th>记录成本（元）</th><th>成本待核</th></tr></thead>
    <tbody>{groups.map(v=><tr key={v.name}>
     <td><button className={s.filterLink} aria-pressed={service===v.name} onClick={()=>{setKeyword('');selectService(v.name)}}>{v.name} ↓</button></td>
     <td>{v.rows}</td><td>{v.people}</td><td>{precise(v.sales)}</td><td>{precise(v.knownCost)}</td><td>{v.missingCostRows} 条</td>
    </tr>)}</tbody>
   </table></div>:<p className={s.empty}>该期间与使用者范围没有计费记录，可调整日期或范围。</p>}
  </section>}
  <section className={s.paper}>
   <div className={s.sectionHead}><h2>{selected?selected.name+' · 个人消费明细':'逐笔计费与扣减'}</h2>
    <div className={s.drillActions}>
     {selected&&<button onClick={clearPerson}>查看范围汇总</button>}
     <button onClick={toPeople}>{selected?'返回此人账户':'查看会员与余额'}</button>
    </div>
   </div>
   {selected&&<p className={s.help}>按此账号核对全部历史身份，本期 {source.length} 条。每条保留消费时的身份，内部使用不计入会员毛利。</p>}
   <div className={s.lineFilters}>
    <label>业务服务<select value={service} onChange={e=>selectService(e.target.value)}>
     <option value="">全部服务</option>{[...new Set(source.map(r=>r.service))].map(value=><option key={value}>{value}</option>)}
    </select></label>
    <input type="search" aria-label="搜索计费原单" placeholder="姓名、计费号、任务号或模型编号" value={keyword} maxLength={150} onChange={e=>{setKeyword(e.target.value);setPage(0)}}/>
    {(keyword||service)&&<button onClick={reset}>清除筛选</button>}
    <span role="status">匹配 {filtered.length} 条</span>
   </div>
   {filtered.length>0?<div className={s.tableScroll}><table className={s.billTable}>
    <thead><tr><th>计费日期</th><th>使用者 / 身份</th><th>业务服务</th><th>扣减积分</th><th>扣减现金（元）</th><th>计费（元）</th><th>成本（元）</th><th>原始凭据</th></tr></thead>
    <tbody>{filtered.slice(start,start+PAGE_SIZE).map((r,i)=><tr key={[r.id,start,i,keyword,service].join(':')}>
     <td>{dateText(r.createdAt)}</td><td>{r.name}<small>{role(r)}</small></td><td>{r.service}</td><td>{precise(r.credits)}</td>
     <td>{precise(r.cash)}</td><td>{precise(r.sale)}</td><td>{precise(r.cost)}</td><td><EntryDetails row={r}/></td>
    </tr>)}</tbody>
   </table></div>:<p className={s.empty}>{source.length?'当前条件没有匹配记录，请清除筛选。':'所选范围暂无计费记录，可调整日期。'}</p>}
   {filtered.length>PAGE_SIZE&&<div className={s.turnPage}><button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.ceil(filtered.length/PAGE_SIZE)}</span><button disabled={start+PAGE_SIZE>=filtered.length} onClick={()=>setPage(page+1)}>下一页</button></div>}
   <details className={s.details}><summary>计费与实际交付的区别</summary><p>一笔扣费不能单独证明任务成功交付。完整使用次数、项目与智能体归属需要任务事件补充。</p></details>
  </section>
 </>;
}

export function OrderDetail({order:o}:{order:ManagementSummary['orders'][number]}){
 return <details className={s.itemDetails}>
  <summary>查看订单原单</summary>
  <dl>
   <div><dt>网站订单编号</dt><dd>{o.id}</dd></div>
   <div><dt>商户订单号</dt><dd>{o.orderNo??'待核实'}</dd></div>
   <div><dt>创建时间</dt><dd>{dateText(o.createdAt)}</dd></div>
   <div><dt>支付时间</dt><dd>{o.paidAt?dateText(o.paidAt):'无支付日期'}</dd></div>
   {o.isRefunded&&<><div><dt>退款时间</dt><dd>{dateText(o.refundedAt)}</dd></div><div><dt>渠道退款</dt><dd>{precise(o.refund)} 元</dd></div></>}
   <div><dt>订单状态</dt><dd>{o.status}</dd></div><div><dt>账务核对</dt><dd>{o.settlement}</dd></div>
  </dl>
 </details>;
}
