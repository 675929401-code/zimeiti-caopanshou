'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {UserRoundCog,Blocks, ChevronRight, FolderUp, Inbox, Link2, Search, Upload} from 'lucide-react';
import './composer-add-menu.css';
import {AnchoredPanel} from '@/commerce/components/commerce-agent/reference-ui';
import {expertCatalog,commerceSkills,type MemberSkill,type SkillLibrary} from './member-skills';

import {matchesService,matchesSkill,services} from './skill-market-navigation';

type Branch='experts'|'skills'|'connectors'|'';
type Props={
  directSkills?:boolean;close:()=>void;upload:()=>void;assets:()=>void;manage:(tab?:'installed-experts')=>void;
  loadLibrary:()=>Promise<SkillLibrary>;pick:(skill:MemberSkill)=>void;connector:(name:string)=>void;
};

export function ComposerAddMenu({directSkills=false,close,upload,assets,manage,loadLibrary,pick,connector}:Props){
  const [branch,setBranch]=useState<Branch>(directSkills?'skills':''),[query,search]=useState('');
  const [expert,focusExpert]=useState('');
  const [library,setLibrary]=useState<SkillLibrary|null>(null),[issue,report]=useState(''),[attempt,retry]=useState(0);
  const panel=useRef<HTMLDivElement>(null),child=useRef<HTMLDivElement>(null);
  const load=useRef(loadLibrary);load.current=loadLibrary;
  useEffect(()=>{
    if((branch!=='skills'&&branch!=='experts')||library)return;
    let live=true;report('');
    load.current().then(data=>{if(live)setLibrary(data)}).catch(e=>{if(live)report(e instanceof Error?e.message:'技能读取失败')});
    return ()=>{live=false};
  },[branch,library,attempt]);
  function reveal(next:Branch){if(next!==branch){setBranch(next);focusExpert('');search('')}}
  function choose(action:()=>void){close();action()}
  const skills=library?[...library.custom,...commerceSkills].filter(s=>library.installed.includes(s.id)):[];
  const experts=[...(library?.experts?.custom??[]),...expertCatalog].filter(x=>library?.experts?.installed.includes(x.id));
  const currentExpert=experts.find(x=>x.id===expert);
  const visibleExperts=experts.filter(item=>[item.name,item.description,...item.skills.map(id=>commerceSkills.find(s=>s.id===id)?.name)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const results=skills.filter(s=>matchesSkill(s,query));
  const choices=services.filter(service=>matchesService(service,query));
  useLayoutEffect(()=>{
    const anchor=panel.current,sub=child.current;if(!anchor)return;
    const root=anchor.parentElement!;
    function place(){
      if(!anchor)return;
      const trigger=root.parentElement?.querySelector('[data-popover-trigger]')?.getBoundingClientRect();
      if(trigger){
        const below=trigger.top<root.offsetHeight+10&&trigger.bottom+root.offsetHeight<innerHeight-6;
        root.style.top=below?'calc(100% + 3px)':'auto';
        root.style.bottom=below?'auto':'calc(100% + 3px)';
      }
      if(!sub)return;
      const rect=root.getBoundingClientRect();
      const bottom=rect.bottom-(branch==='skills'?45:9);
      const active=anchor.querySelector('button[aria-expanded="true"]')?.getBoundingClientRect();
      const preferred=branch==='experts'&&active?active.top+active.height/2-sub.offsetHeight/2:bottom-sub.offsetHeight;
      const top=Math.max(8,Math.min(innerHeight-8-sub.offsetHeight,preferred));
      sub.style.top=(top-rect.top-1)+'px';
      sub.style.left=(rect.right+sub.offsetWidth<=innerWidth-8?rect.width-2:-sub.offsetWidth)+'px';
    }
    place();const observer=new ResizeObserver(place);observer.observe(root);if(sub)observer.observe(sub);window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    return ()=>{observer.disconnect();window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)};
  },[branch]);
  const skillOptions=issue?<p role="alert">{issue} <button onClick={()=>retry(v=>v+1)}>重试</button></p>:!library?<p role="status">正在读取技能…</p>:results.length===0?<p>{query?'没有匹配的技能':'暂无已安装技能'}</p>:results.map(s=><button className="cs-add-skill" key={s.id} onClick={()=>choose(()=>pick(s))}><Blocks/><span><b>{s.name}</b><small>{s.description}</small></span></button>);
  if(directSkills)return <AnchoredPanel label="选择技能" className="cs-composer-add cs-direct-skills" onClose={close}>
    <label><Search/><input aria-label="搜索技能" placeholder="搜索技能" value={query} onChange={e=>search(e.target.value)}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        const buttons=event.currentTarget.closest('[role="dialog"]')?.querySelectorAll<HTMLButtonElement>('.cs-add-skill');
        if(!buttons?.length)return;
        if(event.key==='ArrowDown'){event.preventDefault();buttons[0].focus();}
        if(event.key==='Enter'&&buttons.length===1){event.preventDefault();buttons[0].click();}
      }}/></label>
    <div className="cs-add-list">{skillOptions}</div>
    <button onClick={()=>choose(manage)}><Inbox/>管理技能</button>
  </AnchoredPanel>;
  return <AnchoredPanel label="添加素材、专家、技能或连接器" className="cs-composer-add" onClose={close}><div className="cs-add-rows" ref={panel}>
    <button onPointerEnter={()=>reveal('')} onFocus={()=>reveal('')} onClick={()=>choose(upload)}><Upload/>从本地上传</button>
    <button onPointerEnter={()=>reveal('')} onFocus={()=>reveal('')} onClick={()=>choose(assets)}><FolderUp/>从素材库选择</button>
    <hr/>
    {(['experts','skills','connectors'] as const).map(key=><button key={key} aria-expanded={branch===key} aria-haspopup="dialog" onPointerEnter={()=>reveal(key)} onFocus={()=>reveal(key)} onClick={()=>reveal(key)} onKeyDown={e=>{if(e.key==='ArrowRight'&&!e.nativeEvent.isComposing){e.preventDefault();reveal(key);requestAnimationFrame(()=>child.current?.querySelector<HTMLElement>('input,header button')?.focus())}}}>
      {key==='experts'?<UserRoundCog/>:key==='skills'?<Blocks/>:<Link2/>}{key==='experts'?'专家':key==='skills'?'技能':'连接器'}<ChevronRight/></button>)}
    {branch&&<div className="cs-add-sub" ref={child} role="dialog" aria-label={branch==='experts'?'专家':branch==='skills'?'选择技能':'选择连接器'} onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return;
      const rows=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.cs-add-skill:not(:disabled),.cs-add-service:not(:disabled)'));
      const typing=e.target instanceof HTMLInputElement;
      if(e.key==='ArrowLeft'&&!typing){
        e.preventDefault();e.stopPropagation();panel.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();return;
      }
      if(!rows.length)return;
      if(e.key==='Enter'&&typing&&rows.length===1){e.stopPropagation();e.preventDefault();rows[0].click();return;}
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      const index=rows.indexOf(e.target as HTMLButtonElement);
      e.stopPropagation();e.preventDefault();
      const next=index<0?(e.key==='ArrowUp'?rows.length-1:0):(index+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length;
      rows[next].focus();
    }}>
      {branch==='experts'?<>
        <header>{currentExpert?<button onClick={()=>{focusExpert('');search('')}}>‹ 已安装专家</button>:
          <button onClick={()=>choose(()=>manage('installed-experts'))}><Inbox/>管理专家</button>}</header>
        {issue?<p role="alert">{issue}<button onClick={()=>retry(n=>n+1)}>重试</button></p>:
          !library?<p role="status">正在读取专家…</p>:
          currentExpert?<div className="cs-add-list">{currentExpert.skills.map(id=>{
            const skill=commerceSkills.find(item=>item.id===id);
            return skill&&<button key={id} className="cs-add-skill" onClick={()=>choose(()=>pick({...skill,expertId:currentExpert.id}))}>
              <Blocks/><span><b>{skill.name}</b><small>{currentExpert.name}</small></span>
            </button>;
          })}</div>:experts.length>0&&<div className="cs-add-list">{!visibleExperts.length&&<p role="status">没有匹配的专家</p>}{visibleExperts.map(item=>
            <button key={item.id} className="cs-add-skill" onClick={()=>{focusExpert(item.id);search('')}}>
              <UserRoundCog/><span><b>{item.name}</b><small>{item.skills.length} 项技能</small></span><ChevronRight/>
            </button>)}</div>}
        {!issue&&!currentExpert&&(!library||experts.length>0)&&<label><Search/><input value={query} onChange={e=>search(e.target.value)} aria-label="搜索专家" placeholder="搜索专家"/></label>}
      </>:<>
      {branch==='skills'&&<header><button onClick={()=>choose(manage)}><Inbox/>管理技能</button></header>}
      <div className="cs-add-list">{branch==='skills'?<>
        {skillOptions}
      </>:choices.length?choices.map(({name})=><button className="cs-add-service" key={name} aria-label={'连接 '+name} onClick={()=>choose(()=>connector(name))}><Link2/>{name}<i aria-hidden="true"/></button>):<p>没有匹配的连接器</p>}</div>
      <label><Search/><input value={query} onChange={e=>search(e.target.value)} aria-label={branch==='skills'?'搜索技能':'搜索连接器'} placeholder={branch==='skills'?'搜索技能':'搜索连接器'}/></label>
      </>}
    </div>}
  </div></AnchoredPanel>
}
