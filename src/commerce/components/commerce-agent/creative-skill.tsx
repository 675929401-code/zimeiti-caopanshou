'use client';

import {useState} from 'react';
import {Loader2, ArrowUpRight} from 'lucide-react';
import type {MemberSkill} from '@/features/commerce-studio/member-skills';
import './creative-skill.css';

export type LogoBrief = {brand:string;industry:string;palette:string;wordmark:boolean};
type CreativeChoice=LogoBrief|'shots'|'original'|'depth'|'elements';
export type OpenCreativeSkill = (skill:MemberSkill, choice?:CreativeChoice)=>Promise<void>;

export function CreativeSkillAction({skill,open,primary}:{skill:MemberSkill;open:OpenCreativeSkill;primary?:React.Ref<HTMLButtonElement>}){
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [brief,setBrief]=useState<LogoBrief>({brand:'',industry:'',palette:'',wordmark:false});
  async function start(choice?:CreativeChoice){
    if(working)return;
    setError('');setWorking(true);
    try{await open(skill,choice);}
    catch(e){setError(e instanceof Error?e.message:'请重新打开制作工作区');}
    finally{setWorking(false);}
  }
  return <div className="cs-create-skill" aria-busy={working}>
    {skill.id==='video-mix'&&<small>带入最多 3 条视频和 1 条配乐，在工作区核对剪辑要求和片段。免费合成，成片保存在资产库。</small>}
    {skill.id==='content-clips'&&<small>带入一条视频，按时间切片后分别下载或合并导出。处理免费，成片保存在资产库。</small>}
    {skill.id==='brand-logo'&&<div className="cs-logo-brief" onChangeCapture={()=>setError('')}>
      <input disabled={working} aria-label="品牌名称" placeholder="品牌名称" maxLength={80} value={brief.brand} onChange={e=>setBrief({...brief,brand:e.target.value})}/>
      <input disabled={working} aria-label="品牌行业" placeholder="行业或产品" maxLength={80} value={brief.industry} onChange={e=>setBrief({...brief,industry:e.target.value})}/>
      <input disabled={working} aria-label="品牌配色" placeholder="偏好颜色" maxLength={80} value={brief.palette} onChange={e=>setBrief({...brief,palette:e.target.value})}/>
      <label><input type="checkbox" disabled={working} checked={brief.wordmark} onChange={e=>setBrief({...brief,wordmark:e.target.checked})}/>加入品牌文字</label>
    </div>}
    {skill.id==='viral-breakdown'&&<small>添加一条参考视频，核对口播后拆解。在同一份结果中选择原片复刻或超越二创。</small>}
    {skill.id==='replicate-video'?<>
      <button ref={primary} type="button" disabled={working} onClick={()=>void start('shots')}>分镜复刻</button>
      <button type="button" disabled={working} onClick={()=>void start('original')}>超越复刻</button>
      <button type="button" disabled={working} onClick={()=>void start('depth')}>深度复刻</button>
      <button type="button" disabled={working} onClick={()=>void start('elements')}>元素替换</button>
      <small>四种方式都可带入一条原片和一条参考音。图片按商品图带入，人物和背景请在工作区添加。超越复刻先确认重构方案，原片分析和视频生成分别报价。</small>
    </>:<button ref={primary} type="button" disabled={working} onClick={()=>void start(skill.id==='brand-logo'?brief:undefined)}>
      {skill.id==='brand-logo'?'进入图片设计':skill.id==='viral-breakdown'?'拆解参考视频':'进入制作工作区'}<ArrowUpRight size={14}/>
    </button>}
    {working&&<Loader2 size={15} aria-label="正在准备"/>}
    {error&&<small role="alert">{error}</small>}
  </div>;
}
