'use client';

import {useMemo,useState} from 'react';
import {ArrowUpRight,ChevronRight,Layers3,Plus,Search,UserRound,Check} from 'lucide-react';
import {blankRole,formatRole,parseRole,readRole,roleFields,roleFromEntry,type RoleDefinition,type RoleEntry} from '@/commerce/shared/commerce-roles';
import {entryBindings,entryState,roleEditorVersions,type EditorRole as Version,type RoleDraft as Draft} from './commerce-role-versions';
import styles from './commerce-roles.module.css';

type Row=Record<string,unknown>;
type Props={
  entries:RoleEntry[];prompts:Row[];currentIds:string[];canEdit:boolean;canManage:boolean;
  dirtyChanged:(value:boolean)=>void;save:(draft:Draft)=>Promise<Row>;candidate:(id:string)=>Promise<void>;go:(section:string)=>void;
};
function RoleFields({value,compare}:{value:RoleDefinition;compare?:RoleDefinition}){
  return <dl className={styles.fields}>{roleFields.map(([key,title])=>
    <div key={key}><dt>{title}{compare&&compare[key]!==value[key]&&<small>有修改</small>}</dt>
      <dd data-role-field={key}>{value[key]}</dd></div>
  )}</dl>;
}

const matches=(q:string,...values:string[])=>values.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const bound=(items:Version[],id:string)=>items.find(v=>v.definition.enabled&&v.definition.targets.includes(id));
const newKey=()=>'role.'+crypto.randomUUID();
export function CommerceRolesPanel({entries,prompts,currentIds,canEdit,canManage,dirtyChanged,save,candidate,go}:Props){
  const {latest,live,errors}=useMemo(()=>roleEditorVersions(prompts,currentIds),[prompts,currentIds]);
  const [state,setState]=useState('');
  const [mode,setMode]=useState<'entries'|'library'>('library');
  const [q,setQ]=useState(''),[group,setGroup]=useState(''),[entryId,setEntryId]=useState('');
  const [form,setForm]=useState<Draft|null>(null),[dirty,markDirty]=useState(false),[filter,setFilter]=useState('');
  function setDirty(value:boolean){markDirty(value);dirtyChanged(value);}
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState('');
  const [attach,setAttach]=useState('');
  const bindings=useMemo(()=>new Map(entries.map(e=>[e.key,entryBindings(e.key,live,latest)])),[entries,live,latest]);
  const shown=entries.filter(e=>(!group||e.group===group)&&(!state||entryState(e)===state)&&matches(q,e.name,e.category,e.key,
    bindings.get(e.key)?.active?.name||'',...bindings.get(e.key)!.pending.map(v=>v.name)));
  const selected=shown.find(e=>e.key===entryId)||shown[0];
  const roles=latest.filter(v=>(!group||v.definition.category===group)&&matches(q,v.name,v.definition.category,...v.definition.targets));
  const groups=[...new Set(mode==='entries'?entries.map(e=>e.group):latest.map(r=>r.definition.category))];
  const {active,pending=[],conflict}=bindings.get(selected?.key)||{};
  const draft=pending[0];
  const defaults=selected&&roleFromEntry(selected);
  const current=live.find(row=>row.key===form?.key),version=latest.find(row=>row.key===form?.key);
  const previous=current?.definition.enabled?current.definition.targets:[];
  const next=form?.definition.enabled?form.definition.targets:[];
  const added=next.filter(k=>!previous.includes(k)),removed=previous.filter(k=>!next.includes(k));
  const label=(key:string)=>entries.find(e=>e.key===key)?.name||key;
  const available=entries.filter(e=>matches(filter,e.name,e.category,e.key,e.group));
  function choose(value:Draft|null,changed=false){
    if(busy||dirty&&!window.confirm('还有尚未保存的角色修改，确认放弃这些修改吗？'))return false;
    setForm(value);setDirty(changed);setMessage('');setProblem('');setFilter('');setAttach('');
    return true;
  }
  function switchMode(nextMode:'entries'|'library'){
    if(nextMode===mode||!choose(null))return;
    setMode(nextMode);setGroup('');setState('');setQ('');
  }
  function edit(value:Partial<RoleDefinition>){
    if(!form)return;
    setForm({...form,definition:{...form.definition,...value}});setDirty(true);setProblem('');setMessage('');
  }
  function create(entry?:RoleEntry){
    if(!canEdit)return;
    choose({key:newKey(),baseVersion:0,name:entry?entry.name+'专家':'',definition:entry?roleFromEntry(entry):blankRole()},true);
  }
  async function persist(){
    if(!form||!canEdit||busy)return;
    setBusy(true);setProblem('');setMessage('');
    try{
      if(!form.name.trim())throw Error('请填写角色名称');
      const definition=readRole(form.definition);
      const saved=await save({...form,baseVersion:form.editBase??form.baseVersion,name:form.name.trim(),definition});
      setForm({...form,name:String(saved.name),baseVersion:Number(saved.version),definition:parseRole(String(saved.content))});
      setDirty(false);setMessage('草稿已保存。请核对受影响的入口，再到管理工具中确认发布。');
    }catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
  }
  const disabled=busy||!canEdit;
  return <section className={styles.root} data-testid="commerce-roles" aria-label="角色与前台绑定">
    <header className={styles.header}>
      <div><h3>创作角色</h3><p>修改角色会影响所有绑定它的入口。</p></div>
      <div className={styles.actions}>
        {canEdit&&<button className={styles.primary} disabled={busy} onClick={()=>create()}><Plus size={16}/>新建角色</button>}
      </div>
    </header>
    {errors.length>0&&<p role="alert">以下角色版本无法解析，请在发布前检查。{errors.join('、')}</p>}
    <div className={styles.workspace}>
      <aside>
        <div className={styles.segment}>
          <button aria-pressed={mode==='entries'} onClick={()=>switchMode('entries')}>按绑定查角色</button>
          <button aria-pressed={mode==='library'} onClick={()=>switchMode('library')}>角色库 {latest.length}</button>
        </div>
        <label className={styles.search}><Search size={16}/><input aria-label="搜索入口或角色" placeholder="搜索名称、分类或标识" value={q} onChange={e=>setQ(e.target.value)}/></label>
        <div className={styles.filter}><select aria-label="筛选分类" value={group} onChange={e=>setGroup(e.target.value)}>
          <option value="">全部分类</option>{groups.map(key=><option key={key}>{key}</option>)}
        </select></div>
        {mode==='entries'&&<div className={styles.filter}><select aria-label="筛选入口状态" value={state} onChange={e=>setState(e.target.value)}>
          <option value="">全部状态（{entries.length}）</option>
          {[...new Set(entries.map(entryState))].map(key=><option value={key} key={key}>{key}（{entries.filter(e=>entryState(e)===key).length}）</option>)}
        </select></div>}
        <div className={styles.list}>
          {mode==='entries'?shown.map(entry=>{
            const {active:linked,pending}=bindings.get(entry.key)!;
            return <button key={entry.key} aria-pressed={!form&&selected?.key===entry.key} onClick={()=>{if(choose(null))setEntryId(entry.key);}}>
              <span><strong>{entry.name}</strong><small>{entry.group} · {entryState(entry)}{linked?' · '+linked.name:''}{pending.length?' · 有草稿':''}</small></span><ChevronRight size={15}/>
            </button>;
          }):roles.map(role=><button key={role.key} aria-pressed={role.key===form?.key} onClick={()=>choose(role)}>
            <span><strong>{role.name}</strong><small>{role.definition.category} · {role.active?'当前发布':'未发布'} · {role.definition.enabled?role.definition.targets.length+' 个入口':'已停用'}</small></span><ChevronRight size={15}/>
          </button>)}
          {!(mode==='entries'?shown.length:roles.length)&&<p>{mode==='library'&&!latest.length?'还没有自定义角色。可从前台入口的内置规则创建。':'没有找到匹配项。'}</p>}
        </div>
      </aside>
      <div className={styles.detail}>
        {form?<div className={styles.stack}>
          <header className={styles.row}><div><h4>{form.baseVersion?'编辑角色':'新建角色'}</h4><p>{current?'已生效':'尚未发布'}{form.baseVersion&&current?.baseVersion!==form.baseVersion?' · 查看草稿':''}{dirty?' · 未保存':''}</p></div>
            <button disabled={busy} onClick={()=>choose(null)}>返回列表</button></header>
          <fieldset disabled={disabled} className={styles.stack}>
            <div className={styles.two}>
              <label>角色名称<input value={form.name} maxLength={80} placeholder="例如，门店反转编导" onChange={e=>{setForm({...form,name:e.target.value});setDirty(true);setMessage('');}}/></label>
              <label>角色分类<input list="commerce-role-categories" value={form.definition.category} maxLength={40} placeholder="选择或输入新分类" onChange={e=>edit({category:e.target.value})}/></label>
              <datalist id="commerce-role-categories">{[...new Set([...latest.map(v=>v.definition.category),...entries.map(e=>e.category)])].map(item=><option value={item} key={item}/>)}</datalist>
            </div>
            {roleFields.map(([key,title,hint])=><label key={key}>{title}<textarea rows={key==='method'?4:2} maxLength={2000} value={form.definition[key]} placeholder={hint} onChange={e=>edit({[key]:e.target.value})}/></label>)}
            <div className={styles.row}><strong>绑定前台入口</strong><label className={styles.check}><input type="checkbox" checked={form.definition.enabled} onChange={e=>edit({enabled:e.target.checked})}/>发布后启用</label></div>
            <p>一张卡片使用一个专项角色。停用后回到内置规则，原有任务继续使用原版本。</p>
            <input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="搜索要绑定的卡片" aria-label="搜索要绑定的卡片"/>
            <div className={styles.targets}>
              {available.map(entry=>{
                const owner=bound(latest.filter(v=>v.key!==form.key),entry.key);
                const checked=form.definition.targets.includes(entry.key);
                return <label key={entry.key} className={styles.check} title={entry.key}>
                  <input type="checkbox" checked={checked} disabled={!checked&&!!owner} onChange={e=>edit({targets:e.target.checked?[...form.definition.targets,entry.key]:form.definition.targets.filter(t=>t!==entry.key)})}/>
                  <span>{entry.name}<small>{entry.group} · {entryState(entry)}{owner?' · 已绑定 '+owner.name:''}</small></span>
                </label>;
              })}
              {!available.length&&<p>没有匹配的入口。</p>}
            </div>
          </fieldset>
          <div className={styles.review}><strong>发布影响 · {next.length} 个入口</strong>
            <p>{next.length?next.map(label).join('、'):'不覆盖任何前台入口'}</p>
            {!!added.length&&<p>新增绑定　{added.map(label).join('、')}</p>}
            {!!removed.length&&<p>解除绑定　{removed.map(label).join('、')}</p>}
            {!!next.some(key=>entries.find(e=>e.key===key)?.draftOnly)&&<p>仅后台可见的卡片还需配置可见性、路由并完成验收。</p>}
            <details><summary>预览本角色追加的提示词</summary><p>{formatRole(form.definition)}</p></details>
            {current&&<details><summary>对照当前发布版本</summary><p>{formatRole(current.definition)}</p></details>}
          </div>
          {problem&&<p role="alert">{problem}</p>}{message&&<p role="status">{message}</p>}
          <div className={styles.actions}>
            {canEdit&&<button className={styles.primary} disabled={busy||!dirty} onClick={()=>void persist()}><Check size={16}/>保存角色草稿</button>}
            {canManage&&version&&!version.active&&!dirty&&version.status==='draft'&&[...next,...removed].some(key=>key.startsWith('director.')||key.startsWith('image.'))?<p>编导和图片任务需要同步核对卡片版本。可在卡片中心复制为验收草稿，完成合同测试后，到<button onClick={()=>go('发布与回滚')}>发布与回滚</button>同时选择角色及相关卡片。</p>:canManage&&version&&!version.active&&!dirty&&version.status==='draft'&&<button disabled={busy} onClick={async()=>{setBusy(true);try{await candidate(version.id);}finally{setBusy(false);}}}>创建发布候选并看差异<ArrowUpRight size={14}/></button>}
          </div>
        </div>:mode==='entries'&&selected?<div className={styles.stack}>
          <div className={styles.identity}><span><Layers3 size={22}/></span><div><h4>{selected.name}</h4><p>{selected.group}　/　{selected.category}　·　{entryState(selected)}</p></div></div>
          <div className={styles.lines}>
            <div><span>入口标识</span><code>{selected.key}</code></div>
            <div><span>当前角色</span><strong>{active?active.name:selected.draftOnly?'卡片尚未发布':'内置规则'}</strong></div>
            <div><span>角色草稿</span><strong>{pending.map(v=>v.name+(!v.definition.enabled?'（待停用）':!v.definition.targets.includes(selected.key)?'（待解绑）':'')).join('、')||'无'}</strong></div>
          </div>
          {conflict&&<p role="alert">多份角色计划绑定同一入口。请在角色库调整绑定后再创建候选。</p>}
          <div className={styles.review}><strong>内置创作方法</strong>
            <RoleFields value={defaults}/>
            {active&&<details key={active.id}><summary>查看当前角色要求</summary><RoleFields value={active.definition} compare={defaults}/></details>}
            {pending.map(v=><details key={v.id}><summary>对照草稿 · {v.name} v{v.baseVersion}</summary>
              <RoleFields value={v.definition} compare={active?.definition||defaults}/>
            </details>)}
          </div>
          {selected.alternate&&<p role="status">这是保留的兼容配置。要修改会员侧菜单，请按会员看到的卡片名称查找对应场景。</p>}
          <p>角色只补充这张卡的业务判断和创作方法。素材要求、输出格式、时长和计费仍由各自的功能控制。</p>
          <div className={styles.actions}>
            {pending.length>1?<button className={styles.primary} onClick={()=>switchMode('library')}>查看角色库</button>:draft||active?<button className={styles.primary} onClick={()=>choose(draft||active||null)}>{canEdit?'编辑绑定角色':'查看绑定角色'}<ChevronRight size={15}/></button>:canEdit&&<button className={styles.primary} onClick={()=>create(selected)}><Plus size={16}/>按此入口创建角色</button>}
            <button onClick={()=>go('卡片中心')}>卡片中心<ArrowUpRight size={14}/></button>
          </div>
          {canEdit&&!draft&&!active&&latest.length>0&&<div className={styles.actions}>
            <select aria-label="选择已有角色" value={attach} onChange={e=>setAttach(e.target.value)}><option value="">选择已有角色</option>
              {latest.map(v=><option key={v.key} value={v.key}>{v.definition.category} · {v.name}</option>)}</select>
            <button disabled={!attach} onClick={()=>{const v=latest.find(item=>item.key===attach);if(v)choose({...v,definition:{...v.definition,enabled:true,targets:[...new Set([...v.definition.targets,selected.key])]}},true);}}>加入绑定</button>
          </div>}
        </div>:<div className={styles.empty}><UserRound size={30}/><h4>选择一个角色</h4><p>同一角色可以服务多张卡片。选择角色即可查看适用范围。</p><button onClick={()=>switchMode('entries')}>查看角色绑定</button></div>}
      </div>
    </div>
  </section>;
}
