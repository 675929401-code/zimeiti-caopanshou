'use client';

import {createContext, useContext} from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type ModelTools={items:{id:string;label:string}[];open:(id:string)=>void};
export const CommerceModelTools=createContext<ModelTools|null>(null);

const primary = ['卡片中心','首页配置','案例管理','任务与账务'];
const groups = [
  {name:'创作资料', items:['角色与绑定','提示词与知识']},
  {name:'服务管理', items:['模型路由','模型可用性','运行概览']},
  {name:'验收与发布', items:['卡片验收','发布与回滚']},
];
const labels:Record<string,string>={'功能卡片':'字段与素材','角色与绑定':'创作角色','提示词与知识':'公共指令与知识库','模型路由':'工具模型设置','模型可用性':'模型状态','运行概览':'服务运行状态','发布与回滚':'配置历史与发布'};
export const panels:Record<string,string> = {
  cards:'卡片中心',home:'首页配置',cases:'案例管理',jobs:'任务与账务',roles:'角色与绑定','scene-prompts':'卡片中心',
  prompts:'提示词与知识',fields:'功能卡片',directors:'卡片中心',routes:'模型路由',models:'模型可用性',
  overview:'运行概览',tests:'卡片验收',releases:'发布与回滚',
};

export function CommerceNavigation({tab,visible,go,reload,busy,canLeave}:{
  canLeave:()=>boolean;tab:string;visible:string[];go:(tab:string)=>void;reload:()=>void;busy:boolean;
}){
  const videoModels=useContext(CommerceModelTools);
  const tools = groups.map(group=>({...group,items:group.items.filter(t=>visible.includes(t))})).filter(g=>g.items.length);
  const advanced=!primary.includes(tab);
  return <nav aria-label="带货管理分区" className="ca-admin-nav">
    {primary.filter(t=>visible.includes(t)).map(name=>
      <button type="button" key={name} aria-pressed={tab===name} onClick={()=>go(name)}>{name}</button>)}
    {tools.length>0&&<DropdownMenu modal={false}>
      <DropdownMenuTrigger aria-label="管理工具" aria-pressed={advanced} className="inline-flex items-center gap-1">
        管理工具{advanced?' · '+(labels[tab]||tab):''}<ChevronDown size={14} aria-hidden/>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {tools.map((group,i)=><div key={group.name}>
          {i>0&&<DropdownMenuSeparator/>}<DropdownMenuLabel className="text-xs text-muted-foreground">{group.name}</DropdownMenuLabel>
          {group.items.map(t=><DropdownMenuItem key={t} onSelect={()=>go(t)} aria-current={tab===t?'page':undefined}>{labels[t]||t}</DropdownMenuItem>)}
        </div>)}
        {!!videoModels?.items.length&&<>
          <DropdownMenuSeparator/><DropdownMenuLabel className="text-xs text-muted-foreground">视频制作模型</DropdownMenuLabel>
          {videoModels.items.map(item=><DropdownMenuItem key={item.id} disabled={busy} onSelect={()=>{if(canLeave())videoModels.open(item.id);}}>{item.label}</DropdownMenuItem>)}
        </>}
      </DropdownMenuContent>
    </DropdownMenu>}
    {tab!=='卡片中心'&&<button type="button" className="ml-auto" aria-label="重新读取" title="重新读取" disabled={busy} onClick={reload}><RefreshCw size={15}/></button>}
  </nav>;
}

type Row=Record<string,unknown>;
export function ReleaseIssues({validation,versions}:{validation:Row;versions:Row[]}){
  if(validation.ok===true)return <>通过</>;
  if(!Array.isArray(validation.issues)||!validation.issues.length)return <>待校验</>;
  const names=new Map(versions.map(v=>[String(v.id),String((v.display as Row)?.name||'未命名卡片')]));
  const grouped=new Map<string,Set<string>>();
  for(const raw of validation.issues){
    const issue=String(raw),id=issue.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i)?.[0];
    const name=id&&names.get(id)||'其他配置';
    const reasons=grouped.get(name)||new Set<string>();
    reasons.add(issue.includes('真实 canary')?(issue.includes('改稿')?'待验收改稿':'待验收标准创作'):
      issue.includes('管理员测试')?'需运行卡片测试':issue.replace(/^(编导)?卡片版本 [\w-]+ /,'').replace(id||'','').slice(0,86));
    grouped.set(name,reasons);
  }
  return <details className="py-2 text-xs leading-5">
    <summary className="cursor-pointer">{validation.issues.length} 项待处理 · {Array.from(grouped.values())[0].values().next().value}</summary>
    <ul className="my-2 max-h-60 overflow-y-auto">{Array.from(grouped,([name,reasons])=>
      <li key={name} className="py-1"><b>{name}</b>　{[...reasons].join('、')}</li>)}</ul>
    <details><summary className="cursor-pointer">技术明细</summary><p className="max-h-48 overflow-auto break-all">{validation.issues.join('；')}</p></details>
  </details>;
}
