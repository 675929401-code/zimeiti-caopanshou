'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Blocks,BookOpen,Clapperboard,PenTool,Film,FileText,FolderDown,Image as ImageIcon,Link2,Plus,Search,SquarePen,Video} from 'lucide-react';
import {commerceSkills,type MemberSkill,type SkillLibrary} from './member-skills';
import {MarketConnectors} from './market-connectors';
import {matchesSkill,type MarketNavigation} from './skill-market-navigation';

const categories=['全部','视频','图片','文档','开发','其他'];
const allSkills=[...commerceSkills].sort((a,b)=>(a.sort??0)-(b.sort??0));
const icons=[Clapperboard,ImageIcon,Video,FolderDown,FileText,Blocks,BookOpen];
export function SkillGlyph({item}:{item:MemberSkill}){
  if(item.icon)return <img className="cs-market-glyph cs-market-artwork" alt="" src={'/commerce/market-icons/'+item.icon}/>;
  const index=item.sort??5,Icon=item.id==='brand-logo'?PenTool:item.id==='replicate-video'?Film:icons[index%icons.length];
  return <span aria-hidden="true" className={'cs-market-glyph tone-'+index%6}><Icon size={24}/></span>;
}
type Props={library:SkillLibrary|null;busy:boolean;navigation:MarketNavigation;create:()=>void;open:(id:string,opener:HTMLElement)=>void;install:(s:MemberSkill)=>void;apply:(s:MemberSkill)=>void};
export function SkillMarket({library,busy,create,open,install,apply,navigation}:Props){
  const {tab,changeTab,service,closeEntry}=navigation;
  const [query,search]=useState(''),[selectedCategory,setCategory]=useState('全部'),[popular,byPopularity]=useState(false);
  const scroll=useRef<HTMLDivElement>(null);
  const installed=new Set(library?.installed);
  const items=[...allSkills,...(library?.custom??[])].filter(s=>matchesSkill(s,query)&&(tab!=='installed'||installed.has(s.id)));
  const hasDevelopment=items.some(s=>s.category==='开发');
  const category=selectedCategory==='开发'&&!hasDevelopment?'全部':selectedCategory;
  const rows=category==='全部'?items:items.filter(s=>(s.category||'其他')===category);
  useEffect(()=>{scroll.current?.scrollTo(0,0);},[category,query,tab,popular]);
  const opens=(s:MemberSkill)=>library?.stats?.[s.id]?.opens??0;
  if(popular)rows.sort((a,b)=>opens(b)-opens(a));
  function switchTab(value:typeof tab){
    if(value!==tab)changeTab(value);
    else {search('');setCategory('全部');}
  }
  return <div className="cs-market-layout"><div className="cs-market-main">
    <header className="cs-market-bar">
      <h1>技能广场</h1>
      <nav aria-label="专家·技能·连接器">
        <button disabled={busy} aria-pressed={false} onClick={()=>switchTab(tab==='installed'?'installed-experts':'experts')}><BookOpen size={16}/>{tab==='installed'?'专家（'+(library?.experts?.installed.length||0)+'）':'专家'}</button>
        <button disabled={busy} aria-pressed={tab==='market'} onClick={()=>switchTab('market')}><Blocks size={16}/>技能</button>
        <button disabled={busy} aria-pressed={tab==='installed'} onClick={()=>switchTab('installed')}><FolderDown size={16}/>已安装（{installed.size}）</button>
        <button disabled={busy} aria-pressed={tab==='connectors'} onClick={()=>switchTab('connectors')}><Link2 size={16}/>连接器</button>
      </nav>
      <label className="cs-market-search"><Search size={16}/><input type="search" aria-label={tab==='connectors'?'搜索连接器':'搜索技能'} placeholder={tab==='connectors'?'搜索连接器':tab==='installed'?'搜索已安装的技能':'搜索技能或想做的事'} value={query} onChange={e=>search(e.target.value)}/></label>
      {tab==='connectors'?<button className="cs-market-dark" form="cs-custom-connector-launch" type="submit"><SquarePen size={16}/>自定义连接器</button>:<button className="cs-market-dark" disabled={busy} onClick={create}><Plus size={16}/>创建技能</button>}
    </header>
    <div className="cs-market-scroll" ref={scroll}>
      {tab==='connectors'?<MarketConnectors query={query} service={service} closeEntry={closeEntry}/>:<div className="cs-tool-index">
        <nav className="cs-market-categories" aria-label="技能分类">
          {categories.filter(c=>c!=='开发'||hasDevelopment).map(c=><button key={c} aria-pressed={c===category} onClick={()=>setCategory(c)}>{c}</button>)}
          <select aria-label="技能排序" value={popular?'usage':'default'} onChange={e=>byPopularity(e.target.value==='usage')}>
            <option value="default">默认顺序</option><option value="usage">本站打开次数优先</option>
          </select>
        </nav>
        <div className="cs-market-grid" aria-label={tab==='installed'?'已安装市场技能':'技能目录'}>{rows.map(item=>{
          const used=installed.has(item.id);
          return <article className="cs-market-card" key={item.id}>
            <SkillGlyph item={item}/>
            <button className="cs-market-info" aria-label={'查看 '+item.name+' 详情'} disabled={busy} onClick={e=>open(item.id,e.currentTarget)}>
              <strong>{item.name}</strong><small>{item.description}</small>
            </button>
            <span className="cs-market-type">{item.instruction?'自建':item.category||'其他'}{popular&&library&&' · 打开 '+opens(item)+' 次'}</span>
            <button className="cs-market-action" data-installed={used} aria-label={(used?'使用 ':'安装 ')+item.name} disabled={!library||busy} onClick={()=>used?apply(item):install(item)}>
              {used?<>打开<ArrowUpRight size={14}/></>:<><Plus size={14}/>安装</>}
            </button>
          </article>;
        })}</div>
        {!rows.length&&<p className="cs-market-empty" role="status">{!library?'正在读取技能…':query||category!=='全部'?'没有匹配的技能':tab==='installed'?'暂无已安装技能':'暂无技能'} <button onClick={()=>switchTab('market')}>查看全部技能</button></p>}
      </div>}
    </div>
  </div></div>;
}
