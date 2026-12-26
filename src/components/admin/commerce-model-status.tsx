'use client';

import {useState} from 'react';
import {commerceDateTime} from './commerce-job-trace-panel';

const names={agent:'对话',image:'图片',video:'视频'};
type Model={
  id:string;displayName:string;kind:keyof typeof names;publicPrice:number;costPrice:number|null;
  billingUnit:string;available:boolean;explicitlyFree:boolean;directorTokenReady?:boolean;
  settledRunAt?:number|null;verifiedAt?:string|number|null;
};
function rate(model:Model,price:number|null){
  if(model.billingUnit==='token'||model.directorTokenReady)return '按用量';
  if(price==null||!Number.isFinite(price))return '未配';
  return '¥'+price.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8})+(model.billingUnit==='output_second'?'/秒':'/次');
}
const field='rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm';
export function CommerceModelStatus({models}:{models:Model[]}){
  const [kind,setKind]=useState(''),[query,setQuery]=useState('');
  const rows=models.filter(m=>(!kind||kind===m.kind)&&m.displayName.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="min-w-0 rounded-2xl border border-[var(--border)] bg-white p-5">
    <h3 className="font-semibold">模型验收状态</h3>
    <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">目录状态只表示是否开放。结算取近 30 天最近 300 个已交付普通任务，专项验收按当前配置核对。</p>
    <div className="my-3 flex flex-wrap items-center gap-2">
      <input type="search" aria-label="搜索验收模型" placeholder="搜索模型名称" className={field+' min-w-0 flex-1'} value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="模型类型" className={field} value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">全部类型</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select><span className="text-xs text-[var(--muted-foreground)]">{rows.length} 个</span>
    </div>
    <div className="max-h-[560px] overflow-auto">
      <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-[#f6f8fb]"><tr>
        <th>模型</th><th>基础售价</th><th>基础成本</th><th>目录状态</th><th>普通任务结算</th><th>带货专项验收</th>
      </tr></thead>
      <tbody>{rows.map(m=><tr key={m.kind+':'+m.id} className="border-t border-[var(--border)]">
        <td className="py-2">{m.displayName}<small className="block text-[var(--muted-foreground)]">{names[m.kind]}</small></td>
        <td>{m.publicPrice===0&&m.explicitlyFree?'免费':m.publicPrice===0&&!m.directorTokenReady&&m.billingUnit!=='token'?'待核价':rate(m,m.publicPrice)}</td>
        <td>{rate(m,m.costPrice)}</td><td>{m.available?'已开放':'暂停'}</td>
        <td>{m.settledRunAt?commerceDateTime(m.settledRunAt):'暂无观测'}</td>
        <td>{m.verifiedAt?commerceDateTime(m.verifiedAt):'暂无回执'}</td>
      </tr>)}</tbody></table>
      {!rows.length&&<p className="py-5 text-sm">没有符合条件的模型。</p>}
    </div>
  </section>;
}
