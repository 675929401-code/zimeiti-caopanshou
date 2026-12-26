'use client';
import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {ExpertMarket} from './expert-market';
import {SkillMarket, SkillGlyph} from './skill-market';
import type {MarketNavigation} from './skill-market-navigation';
import './skill-market.css';
import {api} from '@/commerce/components/commerce-agent/runtime-ui';
import {isVideoProductionSkill} from '@/commerce/shared/member-video-production';
import {isMemberDocumentSkill} from '@/commerce/shared/member-documents';
import {isMemberChatSkill} from '@/commerce/shared/member-chat-skills';
import {isSocialVideoSkill} from '@/commerce/shared/social-video';
import {commerceSkills,type MemberSkill,type SkillLibrary} from './member-skills';

export function SkillDirectory({apply,startCreation,draft,navigation,saved,composeExpert}:{navigation:MarketNavigation;composeExpert:(request:string)=>void;saved:()=>void;apply:(skill:MemberSkill)=>void;startCreation:()=>void;draft:{id:string;text:string}|null}){
  const [library,setLibrary]=useState<SkillLibrary|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
  const [selected,select]=useState(draft?'create':'');
  const [name,setName]=useState(''),[instruction,setInstruction]=useState(draft?.text||''),[busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const pending=useRef(false),requestId=useRef(draft?.id||''),close=useRef<HTMLButtonElement>(null),opener=useRef<HTMLElement|null>(null);
  useEffect(()=>{let live=true;setError('');
    api<SkillLibrary>('/api/commerce/studio/skills').then(data=>{if(live)setLibrary(data);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[attempt]);
  useEffect(()=>{if(!selected||!dialog.current)return;const el=dialog.current;el.showModal();close.current?.focus();return ()=>el.close();},[selected]);
  const skills=[...(library?.custom||[]),...commerceSkills],skill=skills.find(item=>item.id===selected);
  const installed=(id:string)=>library?.installed.includes(id)===true;
  const creating=selected==='create';
  function launch(item:MemberSkill){
    if(!library||pending.current||!installed(item.id))return;
    pending.current=true;setBusy(true);setError('');
    void api<SkillLibrary>('/api/commerce/studio/skills',{action:'open',id:item.id,requestId:crypto.randomUUID()})
      .then(next=>{if(active.current){setLibrary(next);select('');apply(item);}})
      .catch(e=>setError(e.message)).finally(()=>{pending.current=false;setBusy(false);});
  }
  function open(id:string,trigger:HTMLElement){opener.current=trigger;select(id);}
  function dismiss(){
    if(pending.current)return;
    select('');setError('');
    if(draft)navigation.closeEntry();
    else requestAnimationFrame(()=>opener.current?.focus());
  }
  async function change(action:'create'|'install'|'uninstall',target?:MemberSkill){
    if(pending.current||!library)return;
    const id=creating?requestId.current:(target||skill)?.id;if(!id)return;
    setBusy(true);pending.current=true;setError('');
    try{const next=await api<SkillLibrary>('/api/commerce/studio/skills',{action,id,...(creating?{name,instruction}:{})});
      setLibrary(next);if(creating){saved();select(id);setName('');setInstruction('');}
    }catch(e){setError((e as Error).message);}finally{setBusy(false);pending.current=false;}
  }
  return <section className="cs-market-page" aria-label="技能广场">
    {navigation.tab==='experts'||navigation.tab==='installed-experts'?
      <ExpertMarket navigation={navigation} library={library} update={setLibrary} apply={apply} compose={composeExpert}/>:
    <SkillMarket navigation={navigation} library={library} busy={busy} create={startCreation} open={open} install={item=>void change('install',item)} apply={launch}/>}
    {error&&!selected&&<p role="alert">{error} {!library&&<button onClick={()=>retry(v=>v+1)}>重新读取</button>}</p>}
    {(creating||skill)&&<div className="cs-directory-content">
      {(creating||skill)&&<dialog ref={dialog} className={'cs-directory-drawer cs-skill-drawer'+(creating?'':' cs-market-detail')} onCancel={e=>{e.preventDefault();dismiss();}} onClick={e=>{if(e.target===dialog.current){const box=dialog.current.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dismiss();}}} aria-label={(creating?'创建技能':skill?.name+'详情')}><header>{creating&&<h2>创建技能</h2>}<button ref={close} disabled={busy} aria-label="关闭详情" onClick={dismiss}><X size={16}/></button></header>
      {error&&<p role="alert">{error} {!library&&<button onClick={()=>retry(v=>v+1)}>重新读取</button>}</p>}
      {creating?<form onSubmit={e=>{e.preventDefault();void change('create');}}><label>技能名称<input required maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label><label>创作指令<textarea required maxLength={4000} rows={8} value={instruction} onChange={e=>setInstruction(e.target.value)}/></label><button className="cs-market-dark" disabled={!library||busy||!name.trim()||!instruction.trim()}>保存并安装</button></form>:skill&&<><div className="cs-market-detail-head"><SkillGlyph item={skill}/><div><h2>{skill.name}</h2><div className="cs-market-actions">{installed(skill.id)?<><button disabled={busy} onClick={()=>launch(skill)}>打开工具</button><button disabled={busy} onClick={()=>void change('uninstall')}>卸载</button></>:<button disabled={!library||busy} onClick={()=>void change('install')}>安装</button>}</div></div></div>
        <p className="cs-market-description">{skill.instruction||skill.detail||skill.description}{skill.id==='reverse-video'&&' 上传参考片，核对镜头证据，替换商品后生成脚本。'}{skill.id==='detail-set'&&' 上传商品参考图，确认品牌、卖点和目标平台，检查逐屏画面、文字与素材分配。保存后可以再次打开，单独修改其中一屏，并将整套方案用于后续生成。'}{!['video-dub','video-voiceover','audio-separation','speech-correction','voice-localize','subtitle-translate','tiktok-download'].includes(skill.id)&&!isSocialVideoSkill(skill.id)&&skill.id!=='remotion'&&skill.id!=='captions'&&!isMemberDocumentSkill(skill.id)&&!isMemberChatSkill(skill.id)&&!isVideoProductionSkill(skill.id)&&skill.id!=='wechat-editor'&&skill.id!=='slides'&&skill.id!=='pdf-tools'&&skill.id!=='markdown-docx'&&skill.id!=='video-frame'&&skill.id!=='demux'&&!skill.route&&!skill.instruction&&<span className="cs-skill-availability"> 本站尚未接入此技能的执行功能。</span>}</p>
        {installed(skill.id)&&<p className="cs-market-version">{skill.referenceVersion?'已安装版本 '+skill.referenceVersion:'已安装'}</p>}
        <dl className="cs-market-metrics">{[['版本',skill.referenceVersion?'v'+skill.referenceVersion:skill.instruction?'自建':'内置'],['安装量',library?.stats?.[skill.id]?.installs??'—'],['使用次数',library?.stats?.[skill.id]?.opens??'—'],['开发者信息',skill.instruction?'本人':'自媒体操盘手']].map(([label,value])=><div key={label}><dt>{label}</dt><dd title={label==='使用次数'?skill.instruction?'本人从技能广场打开的次数':'本站从技能广场打开此技能的累计次数':label==='安装量'?skill.instruction?'本人是否已安装该技能':'本站当前已安装该技能的账户数':undefined}>{value}</dd></div>)}</dl></>}</dialog>}
    </div>}</section>;
}
