'use client';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowUpRight,Blocks,FileText,Image as Picture,Link2,Mic2,Plus,Search,UserRoundCog,X} from 'lucide-react';
import {api} from '@/commerce/components/commerce-agent/runtime-ui';
import {commerceSkills,expertCatalog,type MemberExpert,type MemberSkill,type SkillLibrary} from './member-skills';
import {matchesSkill,type MarketNavigation} from './skill-market-navigation';
import './expert-market.css';

type Props={
  library:SkillLibrary|null;
  update:(next:SkillLibrary)=>void;
  navigation:MarketNavigation;
  apply:(skill:MemberSkill)=>void;
  compose:(request:string)=>void;
};

export function ExpertMarket({library,update,navigation,apply,compose}:Props){
  const [query,search]=useState(''),[kind,filter]=useState('全部');
  const [selected,select]=useState<MemberExpert|null>(null);
  const [draft,setDraft]=useState<MemberExpert|null>(null);
  const [needle,find]=useState(''),[category,choose]=useState('全部');
  const [busy,setBusy]=useState(false),[error,report]=useState('');
  const dialog=useRef<HTMLDialogElement>(null),pending=useRef(false);
  const installed=library?.experts?.installed??[];
  const onlyInstalled=navigation.tab==='installed-experts';
  const experts=[...(library?.experts?.custom??[]),...expertCatalog];
  const visible=experts.filter(item=>(!onlyInstalled||installed.includes(item.id))&&
    (kind==='全部'||kind===(item.custom?'行业专家':'功能专家'))&&
    [item.name,item.description,...item.skills.map(id=>commerceSkills.find(s=>s.id===id)?.name)].join(' ').includes(query.trim()));
  const showing=!!(selected||draft);
  useEffect(()=>{
    const node=dialog.current;
    if(!node||!showing)return;
    node.showModal();
    return ()=>node.close();
  },[showing]);
  function close(){
    if(pending.current)return;
    dialog.current?.close();
    select(null);setDraft(null);report('');find('');choose('全部');
  }
  async function save(item:MemberExpert,action:'create-expert'|'install-expert'|'uninstall-expert'){
    if(!library||pending.current)return;
    pending.current=true;setBusy(true);report('');
    try{
      const result=await api<SkillLibrary>('/api/commerce/studio/skills',{...item,action});
      update(result);
      if(action==='create-expert'){select(item);setDraft(null);find('');choose('全部');}
    }catch(e){report((e as Error).message);}
    finally{setBusy(false);pending.current=false;}
  }
  const installedHere=!!selected&&installed.includes(selected.id);
  function open(item:MemberExpert){select(item);report('');}
  const create=()=>setDraft({id:'custom-'+crypto.randomUUID(),name:'',description:'',custom:true,skills:[]});
  return <div className="cs-market-layout"><div className="cs-market-main cs-experts">
    <header className="cs-market-bar">
      {onlyInstalled?<button aria-label="返回专家商店" onClick={()=>navigation.changeTab('experts')}><ArrowLeft size={16}/>已安装</button>:<h1 className="sr-only">专家商店</h1>}
      <nav aria-label={onlyInstalled?'已安装':'专家·技能·连接器'}>
        <button aria-pressed="true" onClick={()=>{search('');filter('全部');}}><UserRoundCog size={16}/>{onlyInstalled?'专家（'+installed.length+'）':'专家'}</button>
        <button onClick={()=>navigation.changeTab(onlyInstalled?'installed':'market')}><Blocks size={16}/>{onlyInstalled?'技能（'+(library?.installed.length||0)+'）':'技能'}</button>
        {!onlyInstalled&&<button onClick={()=>navigation.changeTab('connectors')}><Link2 size={16}/>连接器</button>}
      </nav>
      <label className="cs-market-search"><Search size={16}/><input type="search" aria-label="搜索专家" placeholder={onlyInstalled?'搜索已安装的专家':'搜索专家'} value={query} onChange={e=>search(e.target.value)}/></label>
      {!onlyInstalled&&<><button onClick={()=>navigation.changeTab('installed-experts')}>已安装（{installed.length}）</button>
        <button className="cs-market-dark" disabled={!library||busy} onClick={create}><Plus size={15}/>创建专家</button></>}
    </header>
    <div className="cs-market-scroll">
      {!onlyInstalled&&<nav className="cs-market-categories" aria-label="专家分类">{['全部','功能专家','行业专家'].map(c=><button key={c} aria-pressed={kind===c} onClick={()=>filter(c)}>{c}</button>)}</nav>}
      {!library?<p role="status">正在读取专家…</p>:!visible.length?<div className="cs-expert-empty" role="status">
        {query?'没有匹配的专家。':onlyInstalled?'你还没有安装专家。':'还没有此分类的专家。'}
        {onlyInstalled?<button onClick={()=>navigation.changeTab('experts')}>去专家商店</button>:<button onClick={create}>创建专家</button>}
      </div>:<section aria-label={onlyInstalled?'已安装专家':'专家商店'} className="cs-market-grid">{visible.map(item=>
        <article key={item.id} className="cs-market-card">
          <button className={'cs-market-glyph '+(item.id==='expert-dubbing'?'tone-3':item.id==='expert-document'?'tone-1':'tone-2')} onClick={()=>open(item)} aria-label={'查看 '+item.name+' 技能'}>
            {item.custom?<UserRoundCog size={23}/>:item.id==='expert-dubbing'?<Mic2 size={23}/>:item.id==='expert-document'?<FileText size={23}/>:<Picture size={23}/>}
          </button>
          <button className="cs-market-info" aria-label={'查看 '+item.name+' 详情'} onClick={()=>open(item)}>
            <strong>{item.name}</strong><small>{item.description||item.skills.map(id=>commerceSkills.find(s=>s.id===id)?.name).join('、')}</small>
            <span>{item.custom?'自建':'内置'} · {item.skills.length} 项技能</span>
          </button>
          <button className="cs-market-action" disabled={busy} aria-label={(installed.includes(item.id)?'打开 ':'安装 ')+item.name}
            title={installed.includes(item.id)?'打开':'安装'}
            onClick={()=>installed.includes(item.id)?open(item):void save(item,'install-expert')}>{installed.includes(item.id)?<ArrowUpRight size={18}/>:<Plus size={18}/>} </button>
        </article>)}</section>}
      {!showing&&error&&<p role="alert">{error}</p>}
    </div>
    {showing&&<dialog ref={dialog} aria-label={draft?'创建专家':selected?.name} className="cs-expert-dialog"
      onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
      <div>
        <header><h2>{draft?'创建专家':selected?.name}</h2><button disabled={busy} onClick={close} aria-label="关闭"><X size={18}/></button></header>
        {error&&<p role="alert">{error}</p>}
        {selected&&<>
          <p>{selected.description}</p>
          <h3>{installedHere?'选择本次使用的技能':'包含的技能'}</h3>
          <div className="cs-expert-list">{selected.skills.map(id=>{
            const skill=commerceSkills.find(s=>s.id===id);
            return skill&&<button key={id} disabled={busy||!installedHere} onClick={()=>apply({...skill,expertId:selected.id})}>
              <b>{skill.name}</b><small>{skill.description}</small>
            </button>;
          })}</div>
          <footer><button disabled={busy} onClick={()=>void save(selected,installedHere?'uninstall-expert':'install-expert')}>{installedHere?'卸载':'安装'}</button></footer>
        </>}
        {draft&&<>
          <label>专家名称<input maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} placeholder="例如，同城餐饮推广"/></label>
          <label>业务领域或使用范围（选填）<input maxLength={500} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
          <h3>选择技能（{draft.skills.length}/32）</h3>
          <input type="search" aria-label="搜索技能" placeholder="搜索技能" value={needle} onChange={e=>find(e.target.value)}/>
          <nav className="cs-market-categories" aria-label="技能分类">{['全部',...new Set(commerceSkills.map(s=>s.category||'其他'))].map(c=>
            <button key={c} aria-pressed={category===c} onClick={()=>choose(c)}>{c}</button>)}</nav>
          <div className="cs-expert-list">{commerceSkills.filter(s=>(category==='全部'||category===(s.category||'其他'))&&matchesSkill(s,needle)).map(skill=>{
            const checked=draft.skills.includes(skill.id);
            return <label key={skill.id}><input type="checkbox" checked={checked} disabled={busy||!checked&&draft.skills.length>=32}
              onChange={()=>setDraft({...draft,skills:checked?draft.skills.filter(id=>id!==skill.id):[...draft.skills,skill.id]})}/>
              <span><b>{skill.name}</b><small>{skill.description}</small></span></label>;
          })}</div>
          <footer>
            <button disabled={busy||!draft.skills.length} onClick={()=>compose([
              '请结合这些技能设计一位专家',draft.name,draft.description,
              draft.skills.map(id=>commerceSkills.find(s=>s.id===id)?.name).join('、')
            ].filter(Boolean).join('\n'))}>带到对话中完善</button>
            <button disabled={busy||!draft.name.trim()||!draft.skills.length} onClick={()=>void save(draft,'create-expert')}>保存并安装</button>
          </footer>
        </>}
      </div>
    </dialog>}
  </div></div>;
}
