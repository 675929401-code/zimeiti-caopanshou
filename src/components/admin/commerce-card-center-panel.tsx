'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {compareDirectory,directoryPositions,positionFor,type CardDirectoryLayout,type DirectoryGroup} from '@/commerce/shared/card-directory';
import { defaultDirectorTextModel, type InheritedDirector, avatarMimeTypes, checkAvatar, createCardFromTemplate, directorInstructionText } from '@/commerce/shared/card-creation';
import { PromptVersionSelect, useCardPromptHistory } from './commerce-card-prompt-history';
import { onlyPromptChanged } from '@/commerce/shared/card-prompt-history';
import { CardActivation, DirectorLink, confirmCardPrompt } from './commerce-card-activation';
import { CardDirectory, CardWorkspace, type DirectoryCard, type EditorSection } from './commerce-card-directory';
import type { CommerceReleaseManifest } from '@/commerce/shared/configuration-types';

type Row = Record<string, unknown>;
type Model = { id: string; displayName: string; kind: 'agent' | 'image' | 'video'; publicPrice: number; costPrice: number | null; available: boolean; explicitlyFree?:boolean; billingUnit?:string; directorTokenReady?:boolean; verifiedAt?:number|string|null; configHash?:string; directorProfile?:string|null; directorReady?:boolean; directorReason?:string };
type Media = { id: string; name: string; type: string; size: number; url: string; createdAt: number };

const box = 'rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5';
const input = 'min-w-0 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]';
const button = 'rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50';
const primary = 'rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

const KIND_LABEL: Record<string, string> = { agent: '对话模型', image: '拆解生图模型', video: '视频模型' };
const VISIBILITY_LABEL: Record<string, string> = { members: '会员可见', admins: '仅管理员', hidden: '已隐藏' };

function latestBy(rows: Row[], key: string): Row[] {
  const map = new Map<string, Row>();
  for (const row of rows) {
    const id = String(row[key] || '');
    if (!id) continue;
    const prior = map.get(id);
    if (!prior || Number(row.version) > Number(prior.version)) map.set(id, row);
  }
  return [...map.values()];
}

async function request<T>(url: string, token: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
  return data;
}

/** 卡片可能关联的功能路由：编导对话 + 图片技能生图。视频生成走全局共享路由，单列展示。 */
function routeOperationIds(stableKey: string, executorType: string): { operationId: string; kind: Model['kind'] }[] {
  const result: { operationId: string; kind: Model['kind'] }[] = [];
  if (executorType === 'director') result.push({ operationId: `director.${stableKey}`, kind: 'agent' });
  if (executorType === 'image_skill') result.push({ operationId: stableKey.startsWith('image.') ? stableKey : `image.${stableKey}`, kind: 'image' });
  return result;
}

function modelStatus(model:Model){
  if(model.directorReady===false)return ' · '+(model.directorReason||'暂不可用');
  if(!model.available)return ' · 不可用';
  if(model.kind!=='agent')return '';
  if(model.billingUnit==='token')return model.directorTokenReady?' · 按 Token 计积分':' · 待核价';
  if(model.costPrice===null||model.publicPrice<model.costPrice||(!model.publicPrice&&!model.explicitlyFree))return ' · 待核价';
  return !model.verifiedAt?' · 待试用验收':'';
}

function formatSize(size: number) {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

/** 平台共享素材库：上传、选择、删除（有卡片引用时服务端拒绝删除）。 */
function WelcomeEditor({guide,choices,setGuide,setChoices}:{
  guide:string; choices:string; setGuide:(s:string)=>void; setChoices:(s:string)=>void;
}){
  return <div className="grid gap-3 text-sm sm:grid-cols-2">
    <label>聊天引导语<textarea maxLength={160} value={guide} className={input+' min-h-20'} onChange={e=>setGuide(e.target.value)} placeholder="进入聊天时显示，留空沿用默认引导"/></label>
    <label>快捷开场<textarea value={choices} className={input+' min-h-20'} onChange={e=>setChoices(e.target.value)} placeholder="每行一句，最多 6 句，每句 30 字以内。留空使用默认选项。"/></label>
  </div>;
}

function PromptEditor({value,onChange,disabled}:{value:string;onChange:(s:string)=>void;disabled:boolean}){
  const [notice,setNotice]=useState('');
  const revision=useRef(0);
  const file=useRef<HTMLInputElement>(null);
  async function read(upload:File) {
    const version=++revision.current;
    try {
      if(!/\.md$/i.test(upload.name)||upload.size>200004)throw Error('请选择 50000 字以内的 Markdown 文件');
      const text=await upload.text();
      if(version!==revision.current)return;
      if(!text.trim()||text.length>50000||text.includes('\u0000'))throw Error('文件为空、格式错误或超过 50000 字');
      if(value.trim()&&!window.confirm('用文件内容替换当前编辑框中的提示词？'))return;
      onChange(text);setNotice('已读入 '+upload.name+'，保存后写入草稿。');
    }catch(error){if(version===revision.current)setNotice((error as Error).message);}
  }
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm">系统提示词</span>
      <input ref={file} type="file" aria-label="选择提示词文件" accept=".md,text/markdown" hidden disabled={disabled}
        onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void read(f);}}/>
      <button type="button" className={button} onClick={()=>file.current?.click()} disabled={disabled}>导入 .md 文件</button>
    </div>
    <textarea aria-label="系统提示词" className={input+' min-h-64 resize-y leading-6'} disabled={disabled} maxLength={50000} value={value}
      onChange={e=>{revision.current++;setNotice('');onChange(e.target.value);}} placeholder="填写职责、方法和交稿标准，或导入 Markdown 文件。"/>
    {notice&&<p className="text-xs" role="status">{notice}</p>}
  </div>;
}

function MenuPreview({icon,name,description,category}:{icon:string;name:string;description:string;category:string}){
  return <div className="max-w-xs space-y-2" aria-label="菜单预览">
    <div className="flex justify-between px-2 text-xs text-[var(--muted-foreground)]"><span>{category.trim()||'分组'}</span><span>菜单预览</span></div>
    <div className="flex items-center gap-3 rounded-lg bg-[var(--accent)] px-2 py-2">
      <img src={icon||'/commerce/reference/director-custom.png'} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
      <div className="min-w-0"><div className="truncate text-sm">{name.trim()||'卡片名称'}</div>
      <div className="truncate text-xs text-[var(--muted-foreground)]">{description.trim()||'卡片简介'}</div></div>
    </div>
  </div>;
}

function CardAvatar({ token, icon, disabled, onChange, onBusy }: {
  token: string; icon:string; disabled:boolean; onChange:(url:string)=>void; onBusy:(busy:boolean)=>void;
}) {
  const [library, setLibrary] = useState(false);
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  async function upload(image: File) {
    if (disabled || uploading) return;
    setNotice('');
    try {
      checkAvatar(image);
      setUploading(true);
      onBusy(true);
      const body = new FormData();
      body.append('file', image);
      body.append('purpose', 'card-avatar');
      const res = await fetch('/api/admin/commerce/media', {method:'POST', headers:{Authorization:'Bearer '+token}, body});
      const result = await res.json().catch(()=>({}));
      if (!res.ok || !result.media?.url || !avatarMimeTypes.includes(result.media.type)) throw Error(result.error || '头像上传失败，请重试');
      onChange(result.media.url);
      setLibrary(false);
      setNotice('头像已上传，请保存草稿。');
    } catch (error) { setNotice((error as Error).message); }
    finally { setUploading(false); onBusy(false); }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-3">
      {icon ? <img src={icon} alt="卡片头像预览" className="h-14 w-14 rounded-xl border border-[var(--border)] object-cover" />
        : <span className="grid h-14 w-14 place-items-center rounded-xl border border-dashed border-[var(--border)] text-xs text-[var(--muted-foreground)]">头像</span>}
      <input type="file" ref={file} hidden accept={avatarMimeTypes.join(',')} aria-label="选择头像文件" disabled={disabled || uploading}
        onChange={e=>{ const image=e.currentTarget.files?.[0]; e.currentTarget.value=''; if(image) void upload(image); }} />
      <button type="button" className={button} disabled={disabled || uploading} onClick={()=>file.current?.click()}>{uploading?'上传中…':icon?'更换头像':'上传头像'}</button>
      <button type="button" className={button} disabled={disabled || uploading} aria-expanded={library} onClick={()=>setLibrary(!library)}>{library?'收起素材库':'素材库'}</button>
      <span className="text-xs text-[var(--muted-foreground)]">推荐正方形 JPG、PNG 或 WebP。头像将存入共享素材库。</span>
    </div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {library && !disabled && !uploading && <MediaLibrary token={token} notify={setNotice} onPick={url=>{onChange(url);setNotice('');setLibrary(false);}} />}
  </div>;
}

function MediaLibrary({ token, onPick, notify }: { token: string; onPick?: (url: string) => void; notify: (message: string) => void }) {
  const [media, setMedia] = useState<Media[] | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    try { const data = await request<{ media: Media[] }>('/api/admin/commerce/media', token); setMedia(onPick ? data.media.filter(item=>avatarMimeTypes.includes(item.type)) : data.media); }
    catch (error) { notify((error as Error).message); setMedia([]); }
  }
  useEffect(() => { void load(); }, []);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch('/api/admin/commerce/media', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
      notify(`已上传 ${file.name}`);
      await load();
      if (onPick && data.media?.url) onPick(String(data.media.url));
    } catch (error) { notify((error as Error).message); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  }

  return <div className="space-y-2">
    {!onPick && <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? '上传中…' : '上传素材（图片 / 视频 ≤150MB）'}</button>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
      <span className="text-xs text-[var(--muted-foreground)]">上传后即可被卡片图标、封面引用；被引用的素材不能删除。</span>
    </div>}
    {media === null && <p className="text-xs text-[var(--muted-foreground)]">正在读取素材库…</p>}
    {media && !media.length && <p className="text-xs text-[var(--muted-foreground)]">素材库还是空的，先上传一张图片。</p>}
    {media && media.length > 0 && <div className="grid max-h-64 grid-cols-2 gap-2 overflow-auto sm:grid-cols-4">
      {media.map(item => <div key={item.id} className="group relative rounded-xl border border-[var(--border)] p-1.5">
        <button type="button" className="block w-full" title={`${item.name} · ${formatSize(item.size)}`} onClick={() => onPick?.(item.url)}>
          {item.type.startsWith('image/')
            ? <img src={item.url} alt={item.name} className="h-16 w-full rounded-lg object-cover" />
            : <span className="flex h-16 w-full items-center justify-center rounded-lg bg-[var(--accent)] text-xs text-[var(--muted-foreground)]">{item.type.startsWith('video/') ? '视频' : '音频'}</span>}
          <span className="mt-1 block truncate text-xs text-[var(--foreground)]">{item.name}</span>
        </button>
        <button type="button" className="absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs text-white opacity-0 transition group-hover:opacity-100" onClick={() => void (async () => {
          if (!window.confirm(`确定删除「${item.name}」？被卡片引用的素材会被服务端拦截。`)) return;
          try {
            const response = await fetch('/api/admin/commerce/media', { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: item.id }) });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
            notify(`已删除 ${item.name}`);
            await load();
          } catch (error) { notify((error as Error).message); }
        })()}>删</button>
      </div>)}
    </div>}
  </div>;
}

type EditGuard = { dirty:boolean; working:boolean };
function CardEditor({ placement, row, current, revision, trialAllowed, token, models, section, selectSection, guard, canManageCards, canEditPrompts, canManageModels, busy, run }: {
  placement?:{category:string;position:number}; current:Row|null;revision:number;trialAllowed:boolean;
  row: { card: Row; version: Row; active?:Row; visibleDisplay:Row; display: Row; executorType: string; promptRow?:Row; activePrompt?:Row; inheritedCard?:InheritedDirector; routes: { operationId: string; kind: Model['kind']; route?:Row;active?:Row }[] };
  token: string; models: Model[]; section:EditorSection; selectSection:(section:EditorSection)=>void; guard:{current:EditGuard};
  canManageCards: boolean; canEditPrompts: boolean; canManageModels: boolean; busy: boolean;
  run: (action: () => Promise<unknown>, message: string) => Promise<void>;
}) {
  const stableKey = String(row.card.stable_key || '');

  const promptKey=String(row.promptRow?.prompt_key||(row.executorType==='director'?'director.'+stableKey:stableKey));
  const history=useCardPromptHistory(token,promptKey,row.promptRow);
  const picked=history.selected;
  const fullPrompt=String(picked?.content||'');
  const editorPrompt=row.inheritedCard&&row.active?.id===row.version.id&&picked?.id===row.promptRow?.id?row.inheritedCard.prompt:
    row.executorType==='director'?directorInstructionText(fullPrompt):fullPrompt;
  const manualDirector=row.executorType==='director'&&(!picked||fullPrompt!==editorPrompt);
  const defaultName=String(picked?.name||row.display.name||'');
  const [typedName,setPromptName]=useState<string>();
  const [typedContent,setPromptContent]=useState<string>();
  const promptName=typedName??defaultName,promptContent=typedContent??editorPrompt;
  const editingPrompt = canEditPrompts && canManageCards && (row.executorType==='director'||row.executorType==='image_skill');
  const [visibility, setVisibility] = useState(String(row.display.visibility || 'admins'));
  const [routeDrafts, setRouteDrafts] = useState<Record<string, { primary: string; fallbacks: string }>>({});
  const [info, setInfo] = useState({ name: String(row.display.name || ''), description: String(row.display.description || ''), category: String(row.display.category || '自定义'), sortOrder: String(row.display.sortOrder ?? 0), icon: String(row.display.icon || '/commerce/reference/director-custom.png') });
  const initialGuide=String(row.display.chatGuide||'');
  const initialChoices=Array.isArray(row.display.openingSuggestions)?row.display.openingSuggestions.join('\n'):'';
  const [guide,setGuide]=useState(initialGuide);
  const [choices,setChoices]=useState(initialChoices);
  const [checking,setChecking]=useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);

  function routeDraft(operationId: string, kind: Model['kind'], route: Row | undefined) {
    return routeDrafts[operationId] || { primary: String(route?.primary_model_id || ''), fallbacks: (Array.isArray(route?.fallback_model_ids) ? route.fallback_model_ids : []).join(',') };
  }
  const infoDirty = guide!==initialGuide || choices!==initialChoices || info.name !== String(row.display.name || '') || info.description !== String(row.display.description || '') || info.category !== String(row.display.category || '自定义') || info.sortOrder !== String(row.display.sortOrder ?? 0) || info.icon !== String(row.display.icon || '/commerce/reference/director-custom.png') || visibility !== String(row.display.visibility || 'admins');

  const canBind=canManageCards&&!!row.version&&(row.executorType==='director'||row.executorType==='image_skill');
  const promptDirty=editingPrompt&&(promptContent!==editorPrompt||promptName!==defaultName);
  const routeDirty=row.routes.some(item=>{
    const draft=routeDrafts[item.operationId];
    return draft&&(draft.primary!==String(item.route?.primary_model_id||'')||
      draft.fallbacks!==(Array.isArray(item.route?.fallback_model_ids)?item.route.fallback_model_ids.join(','):''));
  });
  useEffect(()=>{guard.current={dirty:infoDirty||promptDirty||routeDirty,working:avatarBusy||checking};},[guard,infoDirty,promptDirty,routeDirty,avatarBusy,checking]);
  function saveCardDisplay(changeNote: string, promptId?:string) {
    const version = row.version;
    if (!version) throw Error('此卡还没有版本，请先创建卡片');
    return request<{version:Row}>('/api/admin/commerce/cards', token, {
      card: {
        stableKey, baseVersionId:version.id,
        display: { ...row.display, chatGuide:guide, openingSuggestions:choices.split(/\r?\n/), name: info.name.trim(), description: info.description.trim(), category: info.category.trim() || '自定义', sortOrder: Number(info.sortOrder) || 0, icon: info.icon.trim() || '/commerce/reference/director-custom.png', visibility },
        executorType: row.executorType,
        promptVersionId: promptId || version.prompt_version_id || '',
        materialSlots: version.material_slots || [],
        inputFields: version.input_fields || [],
        outputContract: version.output_contract || {},
        qualityRules: version.quality_rules || {},
        testCases: [],
        knowledgeDocumentIds: version.knowledge_document_ids || [],
        modelPolicy: version.model_policy || {},
        videoDefaults: version.video_defaults || {},
        changeNote,
      },
    });
  }

  const liveText=String(row.inheritedCard?.prompt||row.activePrompt?.content||'');
  const liveModel=models.find(m=>m.id===(row.inheritedCard?.modelId||row.routes[0]?.active?.primary_model_id));
  const director=row.executorType==='director';
  const dirty=!!(infoDirty||promptDirty||routeDirty);
  const savedPrompt=useRef<{text:string;name:string;id:string}|null>(null);

  const liveRoute=row.routes[0]?.active;
  const differentVersion=!!picked&&picked.id!==row.promptRow?.id;
  const canUsePrompt=director&&editingPrompt&&canManageModels&&trialAllowed&&!!row.active&&!row.inheritedCard&&
    !!current?.releaseId&&!!liveRoute&&liveModel?.available&&liveModel.configHash&&liveModel.directorTokenReady&&
    liveModel.directorReady===true&&!(liveRoute.fallback_model_ids as unknown[])?.length&&
    stableKey!=='default-director'&&promptKey==='director.'+stableKey&&onlyPromptChanged(row.active,row.version);
  const promptReady=!!canUsePrompt&&!infoDirty&&!routeDirty&&row.active?.display!=null;
  const newChoice=!!picked&&picked.id!==row.activePrompt?.id;
  const promptBusy=busy||checking||history.loading||!!history.error;
  function pickVersion(next:Row){
    if(promptDirty&&!window.confirm('提示词尚未保存，放弃编辑并查看所选版本吗？'))return;
    setPromptName(undefined);setPromptContent(undefined);history.select(String(next.id));
    savedPrompt.current=null;
  }
  async function saveChanges(mode:'draft'|'select'|'use'='draft'){
    let promptId='',cardId='';
    const routeIds:string[]=[];
    const restore=mode!=='draft'&&!promptDirty&&!!picked&&(differentVersion||picked.id!==history.versions[0]?.id);
    if((promptDirty||restore)&&editingPrompt){
      if(savedPrompt.current?.text===promptContent&&savedPrompt.current.name===promptName)promptId=savedPrompt.current.id;
      else{
        const expectedLatest=Number(history.versions[0]?.version||0);
        const saved=await request<{version:Row}>('/api/admin/commerce/prompts',token,restore?{
          kind:'card-history',promptKey,expectedLatest,restoreVersionId:picked?.id,
        }:{expectedLatest,
          kind:director&&(manualDirector||!promptContent.includes('director-script/v2'))?'director-instructions':'prompt',
          promptKey:promptKey.trim(),name:promptName.trim(),content:promptContent,changeNote:'卡片中心修订'});
        promptId=String(saved.version.id);
        savedPrompt.current={text:promptContent,name:promptName,id:promptId};
      }
    }
    if(infoDirty||promptId&&canBind){
      if(promptId&&director&&!infoDirty){
        const saved=await request<{version:Row}>('/api/admin/commerce/cards',token,{action:'bind-director-prompt',cardVersionId:row.version.id,promptVersionId:promptId});
        cardId=String(saved.version.id);
      }else cardId=String((await saveCardDisplay('卡片中心修订',promptId||undefined)).version.id);
    }
    if(mode==='use'){
      if(!promptReady||!current||!liveRoute||!liveModel)throw Error('请核对本卡的待生效设置。');
      try{
        const applied=await confirmCardPrompt({
          call:(path,body)=>request(path,token,body),cardKey:stableKey,cardId:cardId||String(row.version.id),
          promptId:promptId||String(row.version.prompt_version_id),route:liveRoute,model:liveModel,revision,current
        });
        return {...applied,cardId,promptId,routeIds};
      }catch(error){
        return '提示词草稿已保留，未确认生效。'+(error as Error).message;
      }
    }
    if(routeDirty&&canManageModels){
      for(const item of row.routes){
        const draft=routeDrafts[item.operationId];
        if(!draft)continue;
        try{
          const saved=await request<{version:Row}>('/api/admin/commerce/routes',token,{
            operationId:item.operationId,label:info.name+' · '+KIND_LABEL[item.kind],modelKind:item.kind,
            primaryModelId:draft.primary,fallbackModelIds:draft.fallbacks.split(',').map(v=>v.trim()).filter(Boolean),
            userSelectable:item.kind==='image'&&item.route?.user_selectable===true,
            capabilityRequirements:item.route?.capability_requirements||{}});
          routeIds.push(String(saved.version.id));
        }catch(error){
          if(infoDirty||promptId||routeIds.length)return '卡片草稿已保存，模型未确认。请重新核对模型。'+(error as Error).message;
          throw error;
        }
      }
      setRouteDrafts({});
    }
    return {cardId,promptId,routeIds};
  }
  const invalid=infoDirty&&(!info.name.trim()||!info.description.trim())||promptDirty&&(!promptKey.trim()||!promptName.trim()||!promptContent.trim())||
    routeDirty&&Object.values(routeDrafts).some(d=>!d.primary);
  return <>
    <div className="pt-3">{!(section==='prompt'&&promptReady&&newChoice)&&<CardActivation onChecking={setChecking} key={[current?.releaseId,row.version.id,row.routes[0]?.route?.id].join(':')}
      cardKey={stableKey} name={String(row.visibleDisplay.name||info.name)} director={director}
      enabled={trialAllowed&&canManageCards&&canManageModels&&canEditPrompts} busy={busy||avatarBusy}
      dirty={dirty} current={current} revision={revision} active={row.active} version={row.version}
      prompt={row.promptRow} route={row.routes[0]?.route} liveRoute={row.routes[0]?.active} models={models}
      call={(path,body)=>request(path,token,body)} run={run}/>}</div>
    <div className="min-w-0 px-6 pb-4">
    <nav aria-label="卡片编辑分区" className="sticky top-0 z-10 mb-4 flex flex-wrap gap-4 border-b border-[var(--border)] bg-[var(--card)]">
      {([['prompt','提示词',promptDirty],['model','模型',routeDirty],['display','前台展示',infoDirty]] as const).map(([id,title,changed])=>
        <button type="button" key={id} aria-pressed={section===id} onClick={event=>{selectSection(id);event.currentTarget.closest('nav')?.parentElement?.parentElement?.scrollTo({top:0});}}
          aria-label={title} className={'border-b-2 px-1 py-3 text-sm font-medium '+(section===id?'border-[var(--primary)] text-[var(--primary)]':'border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]')}>{title}{changed&&<span className="ml-1 text-xs">· 未保存</span>}</button>)}
    </nav>
    <section className="space-y-3" hidden={section!=='display'}>
      <h4 className="sr-only">基础信息</h4>
      <MenuPreview {...info}/>
      <CardAvatar token={token} icon={info.icon} disabled={!canManageCards||busy} onBusy={setAvatarBusy}
        onChange={url=>setInfo(current=>({...current,icon:url}))} />
      {canManageCards && <details><summary className="cursor-pointer text-xs text-[var(--muted-foreground)]">使用已有头像地址</summary>
        <input className={input} aria-label="头像地址" value={info.icon} disabled={avatarBusy||busy} onChange={event=>setInfo({...info,icon:event.target.value})} />
      </details>}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">卡片名称<input disabled={!canManageCards||busy} className={input} value={info.name} onChange={event => setInfo({ ...info, name: event.target.value })} placeholder="卡片名称" /></label>
        {placement?<div className="text-sm">前台分组<div className="mt-2">{placement.category} · 第 {placement.position+1} 张</div><p className="text-xs text-[var(--muted-foreground)]">在卡片列表拖动排序或移动到分类</p></div>:<label className="text-sm">前台分组<input disabled={!canManageCards||busy} className={input} value={info.category} onChange={event => setInfo({ ...info, category: event.target.value })} placeholder="分组（如 电商带货 / 剧情短片）" /></label>}
      </div>
      {row.executorType==='director'&&<fieldset disabled={!canManageCards||busy}><WelcomeEditor guide={guide} choices={choices} setGuide={setGuide} setChoices={setChoices}/></fieldset>}
      <label className="block text-sm">卡片简介<textarea disabled={!canManageCards||busy} className={`${input} min-h-16`} value={info.description} onChange={event => setInfo({ ...info, description: event.target.value })} placeholder="卡片简介（会员在卡片上看到的两句话）" /></label>
      <div className="flex flex-wrap items-center gap-2">
        {!placement&&<label className="flex items-center gap-2 text-sm">组内排序<input disabled={!canManageCards||busy} className={`${input} max-w-24`} type="number" value={info.sortOrder} onChange={event => setInfo({ ...info, sortOrder: event.target.value })} placeholder="排序" title="同组内排序，小的在前" /></label>}
        <select aria-label="可见范围" disabled={!canManageCards||busy} className={`${input} max-w-36`} value={visibility} onChange={event => setVisibility(event.target.value)}>
          {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
    </section>
    <section className="space-y-3" hidden={section!=='prompt'}>
      <PromptVersionSelect history={history} active={row.activePrompt} disabled={busy||checking} pick={pickVersion}/>
      {liveText&&<details className="text-sm">
        <summary className="cursor-pointer text-[var(--primary)]">{row.inheritedCard?'查看当前沿用的场景规则':'查看当前生效的提示词'}</summary>
        <textarea readOnly aria-label="当前提示词" className={input+' mt-2 min-h-40 leading-6'} value={liveText}/>
      </details>}
      {editingPrompt?<PromptEditor disabled={busy||history.loading||checking} value={promptContent} onChange={setPromptContent}/>:
        <textarea readOnly aria-label="提示词内容" className={input+' min-h-64 leading-6'} value={promptContent}/>}
      {canEditPrompts&&!canManageCards&&<p className="text-xs text-[var(--muted-foreground)]">绑定提示词需要卡片管理权限，当前仅可查看。</p>}
      {manualDirector&&<p className="text-xs text-[var(--muted-foreground)]">填写职责和拍摄方法，系统会自动补齐分镜格式。</p>}
      {editingPrompt&&<details><summary className="cursor-pointer text-xs">提示词名称</summary>
        <input className={input} aria-label="提示词名称" value={promptName} disabled={busy||history.loading||checking} onChange={event=>setPromptName(event.target.value)}/></details>}
    </section>
    <section className="space-y-3" hidden={section!=='model'}>
      <h4 className="sr-only">模型配置</h4>

      {row.routes.length === 0 && <p className="text-xs text-[var(--muted-foreground)]">此卡类型没有专属模型路由，执行时使用发布版本的默认模型。视频模型的会员可选列表在模型池（带货 Agent 项目）维护。</p>}
      {row.routes.map(item => {
        const draft = routeDraft(item.operationId, item.kind, item.route);
        const candidates = models.filter(model => model.kind===item.kind&&(model.available||item.kind!=='agent'||!!model.directorProfile||model.id===draft.primary));
        return <div key={item.operationId} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <p className="text-sm font-medium">{KIND_LABEL[item.kind]}</p>
          <p className="text-sm">当前使用　{liveModel?liveModel.displayName+(modelStatus(liveModel)||' · 按模型计费'):'暂无生效模型'}</p>
          {item.route?.id!==item.active?.id&&item.route&&<p className="text-xs text-amber-800">下方为模型草稿</p>}
          <select aria-label={item.kind==='agent'?'对话模型（文本）':KIND_LABEL[item.kind]} className={input} value={draft.primary} disabled={!canManageModels||busy} onChange={event => setRouteDrafts(current => ({ ...current, [item.operationId]: { ...draft, primary: event.target.value } }))}>
            <option value="">选择主模型</option>
            {candidates.map(model => <option key={model.id} value={model.id} disabled={!model.available}>{model.displayName}{modelStatus(model)||` · 售 ¥${model.publicPrice} · 成本 ${model.costPrice===null?'未配':'¥'+model.costPrice}`}</option>)}
          </select>
          {(!director || !!draft.fallbacks)&&<details><summary className="cursor-pointer text-xs">候补模型</summary>
            <input className={input} aria-label="候补模型" placeholder="候补模型 ID，逗号分隔" value={draft.fallbacks} disabled={!canManageModels||busy} onChange={event=>setRouteDrafts(current=>({...current,[item.operationId]:{...draft,fallbacks:event.target.value}}))}/>
          </details>}
        </div>;
      })}
      {director&&<p className="text-xs text-[var(--muted-foreground)]">这里只改编导对话。生成视频时另选视频模型。</p>}
    </section>
    </div>
    <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--border)] bg-[var(--card)] px-6 py-3">
      {director&&(row.active||row.inheritedCard)&&<div className="mr-auto"><DirectorLink cardKey={stableKey}/></div>}
      {dirty&&<span className="text-xs">尚未保存</span>}
      {dirty&&<button type="button" className={button} disabled={busy||avatarBusy} onClick={()=>{
        setInfo({name:String(row.display.name||''),description:String(row.display.description||''),category:String(row.display.category||'自定义'),sortOrder:String(row.display.sortOrder??0),icon:String(row.display.icon||'/commerce/reference/director-custom.png')});
        setGuide(initialGuide);setChoices(initialChoices);setVisibility(String(row.display.visibility||'admins'));setRouteDrafts({});
        setPromptContent(undefined);setPromptName(undefined);history.select('');savedPrompt.current=null;
      }}>撤销修改</button>}
      {(canManageCards||canEditPrompts||canManageModels)&&!(section==='prompt'&&!dirty&&differentVersion)&&<button className={section==='prompt'&&promptReady&&promptDirty?button:primary} type="button" disabled={!dirty||invalid||busy||checking||avatarBusy||promptDirty&&promptBusy}
        onClick={()=>void run(()=>saveChanges(),'草稿已保存，前台尚未改变。')}>{busy?'保存中…':'保存草稿'}</button>}
      {section==='prompt'&&editingPrompt&&promptReady&&(promptDirty||newChoice)&&<>
        <span className="text-xs text-[var(--muted-foreground)]">仅更新本卡提示词</span>
        <button type="button" className={primary} disabled={invalid||promptBusy||avatarBusy}
          onClick={()=>void run(()=>saveChanges('use'),'本卡提示词已生效。')}>{promptDirty?'保存并使用':'确认使用'}</button>
      </>}
      {section==='prompt'&&editingPrompt&&!promptReady&&differentVersion&&!dirty&&<>
        <span className="text-xs">保存后核对本卡其他设置，再确认生效</span>
        <button type="button" className={primary} disabled={promptBusy||avatarBusy}
          onClick={()=>void run(()=>saveChanges('select'),'所选提示词已存为本卡新草稿，请核对后生效。')}>选为草稿</button>
      </>}
    </footer>
  </>;
}

/** 管理员只填写业务信息。复制输入结构，编导身份、提示词、路由与验收结果相互隔离。 */
export function NewCardForm({ placement, inherited, rows, token, busy, models, canEditPrompts, canManageModels, onCreated, guard, initialSection }: {
  guard?:{current:EditGuard};initialSection?:EditorSection;
  rows: { card: Row; version?: Row; active?:Row; display: Row; executorType: string }[];
  token: string; busy: boolean; models: Model[]; canEditPrompts:boolean; canManageModels:boolean;
  inherited?:InheritedDirector;
  placement?:{category:string;position:number};
  onCreated: (key:string, notice:string)=>Promise<void>;
}) {
  const templates = rows.filter(row=>row.active || row.version);
  const [templateKey,setTemplateKey]=useState(()=>String(templates.find(row=>row.card.stable_key==='default-director')?.card.stable_key || ''));
  const [stableKey,setStableKey]=useState(inherited?.stableKey||'');
  const [name,setName]=useState(inherited?.name||'');
  const [category,setCategory]=useState(placement?.category||inherited?.category||'');
  const [description,setDescription]=useState(inherited?.description||'');
  const [icon,setIcon]=useState(inherited?.icon||'');
  const [order,setOrder]=useState(String(inherited?.sortOrder??0));
  const [prompt,setPrompt]=useState(inherited?.prompt||'');
  const [guide,setGuide]=useState(inherited?.chatGuide||'');
  const [choices,setChoices]=useState(inherited?.openingSuggestions?.join('\n')||'');
  const [pane,setPane]=useState<EditorSection>(initialSection||'display');
  const [modelId,setModelId]=useState(()=>inherited?inherited.modelId:defaultDirectorTextModel(models)?.id||'');
  const [offerCharacter,setOfferCharacter]=useState(inherited?.offerCharacter??true);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [uploading,setUploading]=useState(false);
  const editor=useRef<HTMLFieldSetElement>(null);
  const initialNew=useRef({templateKey,stableKey,name,category,description,icon,order,prompt,guide,choices,modelId,offerCharacter});
  const dirty=JSON.stringify(initialNew.current)!==JSON.stringify({templateKey,stableKey,name,category,description,icon,order,prompt,guide,choices,modelId,offerCharacter});
  useEffect(()=>{if(guard)guard.current={dirty,working:saving||uploading};},[dirty,guard,saving,uploading]);
  useEffect(()=>{if(initialSection)setPane(initialSection);},[initialSection]);
  const generated = useRef('');
  const pending = useRef(false);
  const template=templates.find(row=>row.card.stable_key===templateKey);
  const version=inherited?template?.active:template?.active||template?.version;
  const director=version?.executor_type==='director';
  const proposedKey = stableKey.trim().toLowerCase();
  // The scene's menu entry is the one being edited. A stored card, including
  // a partially created one without a version, still owns its identifier.
  const exists = !!proposedKey && rows.some(row =>
    row.card.stable_key === proposedKey &&
    !(inherited?.stableKey === proposedKey && row.card.id === 'scene:' + proposedKey && !row.version && !row.active)
  );
  const disabled=busy||saving||uploading;
  const categories=Array.from(new Set(templates.filter(row=>row.executorType===version?.executor_type)
    .map(row=>String(row.display.category||'')).filter(Boolean)));
  async function save() {
    if(!version||disabled||pending.current||exists)return;
    pending.current=true;
    setSaving(true);
    setError('');
    try {
      generated.current ||= 'card-'+crypto.randomUUID();
      const key=stableKey.trim().toLowerCase() || generated.current;
      const outcome=await createCardFromTemplate(version, {
        ...(inherited?{sceneTask:inherited.sceneTask,productMinimum:inherited.productMinimum,actorMax:inherited.actorMax}:{}),stableKey:key,name,category,description,icon,sortOrder:Number(order),offerCharacter,chatGuide:guide,openingSuggestions:choices.split(/\r?\n/),
        prompt:director&&canEditPrompts?prompt:'', modelId:director&&canManageModels?modelId:'',
      }, (path,body)=>request('/api/admin/commerce/'+path,token,body));
      const missing=director?[!prompt.trim()&&'提示词',!modelId&&'对话模型'].filter(Boolean).join('、'):'';
      await onCreated(key, '「'+name.trim()+'」草稿已保存。'+(outcome.issue || (missing?'请继续配置'+missing+'。':'')));
    } catch(e) {
      setError((e as Error).message);
      pending.current=false;
      setSaving(false);
    }
  }
  return <fieldset ref={editor} aria-label={inherited?'配置已有编导':'新建卡片'} className="space-y-3 rounded-xl border border-[var(--border)] p-4 text-sm" disabled={busy||saving}>
    {inherited&&<>
      <nav aria-label="卡片编辑分区" className="flex gap-4 border-b border-[var(--border)]">
        {([['prompt','提示词'],['model','模型'],['display','前台展示']] as const).map(([key,title])=>
          <button type="button" key={key} aria-pressed={pane===key} onClick={()=>setPane(key)}
            className={'border-b-2 px-1 py-3 text-sm font-medium '+(pane===key?'border-[var(--primary)] text-[var(--primary)]':'border-transparent')}>{title}</button>)}
      </nav>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>当前沿用通用编导。保存后只改这张卡。</span><DirectorLink cardKey={inherited.stableKey}/>
      </div>
      {(!canEditPrompts||!canManageModels)&&<p>单独设置此卡需同时具备提示词和模型管理权限。</p>}
      {pane==='prompt'&&<details><summary className="cursor-pointer text-[var(--primary)]">查看当前场景规则</summary>
        <textarea aria-label="当前场景规则" className={input+' mt-2 min-h-40 leading-6'} readOnly value={inherited.prompt}/></details>}
    </>}
    <div hidden={!!inherited&&pane!=='display'} className="space-y-3">
    <MenuPreview {...{icon,name,description,category}}/>
    <CardAvatar token={token} icon={icon} onChange={setIcon} disabled={busy||saving} onBusy={setUploading}/>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>卡片名称<input className={input} value={name} maxLength={80} onChange={e=>setName(e.target.value)} placeholder="新卡名称" /></label>
      {placement?<div>前台分组<p className="mt-2">{placement.category} · 第 {placement.position+1} 张</p><p className="text-xs text-[var(--muted-foreground)]">在卡片列表拖动排序或移动到分类</p></div>:<label>前台分组<input list="commerce-card-groups" className={input} maxLength={80} value={category} onChange={e=>setCategory(e.target.value)} placeholder="选择已有分组或输入新分组"/>
        <datalist id="commerce-card-groups">{categories.map(item=><option key={item} value={item}/>)}</datalist>
      </label>}
    </div>
    <label className="block">卡片简介<input className={input} value={description} maxLength={300} onChange={e=>setDescription(e.target.value)} placeholder="一句话说明适合谁、能做什么"/></label>
    {director&&<WelcomeEditor guide={guide} choices={choices} setGuide={setGuide} setChoices={setChoices}/>}
    </div>
    <div hidden={!!inherited&&pane!=='model'} className="space-y-3">
      {!inherited&&<label>素材和输入模板<select className={input} value={templateKey} disabled={!!inherited} onChange={e=>setTemplateKey(e.target.value)}>
        <option value="">选择模板卡片</option>
        {templates.map(row=><option key={String(row.card.id)} value={String(row.card.stable_key)}>{row.card.stable_key==='default-director'?'基础视频模板':String(row.display.name||row.card.stable_key)}（{String(row.display.category||'')}{row.active?'':' · 草稿'}）</option>)}
      </select></label>}
      {inherited&&<p className="text-sm">当前使用　{models.find(m=>m.id===inherited.modelId)?.displayName||'待核对'} · 仅用于编导对话</p>}
      {director&&canManageModels&&<label>对话模型（文本）<select aria-label="对话模型（文本）" className={input} value={modelId} onChange={e=>setModelId(e.target.value)}>
        <option value="">稍后配置</option>
        {models.filter(m=>m.kind==='agent').map(m=><option key={m.id} value={m.id} disabled={!m.available}>{m.displayName}{modelStatus(m)}</option>)}
      </select></label>}
    </div>
    {!inherited&&director&&Array.isArray(version?.material_slots)&&!version.material_slots.some(s=>s.label==='角色')&&
      <label className="flex items-center gap-2"><input type="checkbox" checked={offerCharacter} onChange={e=>setOfferCharacter(e.target.checked)}/>允许单独上传角色参考图（选填）</label>}
    {director&&<div hidden={!!inherited&&pane!=='prompt'}><PromptEditor value={prompt} onChange={setPrompt} disabled={busy||saving||!canEditPrompts}/></div>}
    {!inherited&&<details>
      <summary className="cursor-pointer text-[var(--muted-foreground)]">排序和卡片标识</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label>组内排序<input className={input} type="number" step="1" value={order} onChange={e=>setOrder(e.target.value)}/></label>
        <label>卡片标识<input className={input} value={stableKey} readOnly={!!inherited} onChange={e=>setStableKey(e.target.value)} placeholder="留空自动生成" maxLength={80}/></label>
      </div>
    </details>}
    {(error||exists)&&<p role="alert" className="text-sm text-red-600">{exists?'标识已存在，请编辑原卡或更换标识。':error}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={primary} disabled={disabled||exists||!version||!!inherited&&(!canEditPrompts||!canManageModels||!prompt.trim()||!modelId)||!name.trim()||!description.trim()||!category.trim()} onClick={()=>void save()}>{saving?'正在保存…':'保存卡片草稿'}</button>
      {inherited&&(!canEditPrompts||!canManageModels)&&<span>独立保存需要提示词编辑和模型管理权限。</span>}
    </div>
  </fieldset>;
}

export function CommerceCardCenterPanel({ openFields, initialCardKey='', token, data, canManageCards, canEditPrompts, canManageModels, reload, trialAllowed }: {
  token: string;
  initialCardKey?:string;
  openFields?:(key:string)=>void;
  trialAllowed?:boolean;
  data: { directorModels?:Model[]; localCardTrial?:boolean; cardDirectory?:CardDirectoryLayout; inheritedDirectors?:InheritedDirector[]; cards: Row[]; cardVersions: Row[]; prompts: Row[]; routes: Row[]; models: Model[]; current: Row | null };
  canManageCards: boolean; canEditPrompts: boolean; canManageModels: boolean;
  reload: () => Promise<void|{current:Row|null;cardVersions:Row[];prompts:Row[];routes:Row[]}>;
}) {
  const [openKey, setOpenKey] = useState(initialCardKey);
  const [section,setSection]=useState<EditorSection>('display');
  const guard=useRef<EditGuard>({dirty:false,working:false});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [batchModelId, setBatchModelId] = useState('');
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const latestRoutes = useMemo(() => latestBy(data.routes, 'operation_id'), [data.routes]);
  const cardModels=useMemo(()=>data.directorModels?
    [...data.directorModels,...data.models.filter(m=>m.kind!=='agent')]:data.models,[data.directorModels,data.models]);
  const modelById = useMemo(() => new Map(cardModels.map(model => [model.id, model])), [cardModels]);

  const allRows = useMemo(() => {
    const versions = latestBy(data.cardVersions, 'card_id');
    const manifest = data.current?.manifest as CommerceReleaseManifest | undefined;
    const publishedCards = new Set(manifest?.cardVersionIds || []);
    const publishedRoutes = new Set(manifest?.operationRouteIds || []);
    const activeByCard = new Map(data.cardVersions.filter(row => publishedCards.has(String(row.id))).map(row => [row.card_id, row]));
    const activeByOperation = new Map(data.routes.filter(row => publishedRoutes.has(String(row.id))).map(row => [row.operation_id, row]));
    const inherited = new Map((data.inheritedDirectors||[]).map(spec=>[spec.stableKey,spec]));
    const stored = new Set(data.cards.map(c=>String(c.stable_key)));
    const virtual:Row[]=[...inherited.keys()].filter(k=>!stored.has(k)).map(k=>({stable_key:k,id:'scene:'+k}));
    return [...data.cards,...virtual].map(card => {
      const inheritedCard=inherited.get(String(card.stable_key));
      const version = versions.find(item => item.card_id === card.id);
      const active = activeByCard.get(card.id);
      const sceneDisplay = inheritedCard && {name:inheritedCard.name,category:inheritedCard.category,description:inheritedCard.description,icon:inheritedCard.icon,visibility:'members'};
      const display = (version?.display || sceneDisplay || {}) as Row;
      const visibleDisplay = (sceneDisplay || active?.display || display) as Row;
      const activePrompt = data.prompts.find(item => item.id === active?.prompt_version_id);
      const executorType = String(version?.executor_type || 'director');
      const promptRow = data.prompts.find(item => item.id === version?.prompt_version_id);
      const routes = routeOperationIds(String(card.stable_key || ''), executorType).map(candidate => {
        const route = latestRoutes.find(item => item.operation_id === candidate.operationId);
        return { ...candidate, route, active: activeByOperation.get(candidate.operationId) };
      });
      return { card, version, active, display, visibleDisplay, executorType, promptRow, activePrompt, routes, inheritedCard };
    });
  }, [data, latestRoutes]);
  const positions=useMemo(()=>directoryPositions(data.cardDirectory?.groups||[]),[data.cardDirectory]);
  const items = useMemo<DirectoryCard[]>(()=>allRows.filter(row=>
    row.card.stable_key!=='default-director'||allRows.some(r=>r.inheritedCard)
  ).map(row=>{
    const key=String(row.card.stable_key);
    const shared=!!row.inheritedCard;
    const target=row.visibleDisplay;
    const name=String(target.name||row.visibleDisplay.name||key);
    const placement=positionFor(positions,key,String(target.category||row.visibleDisplay.category||'未分组'),Number(target.sortOrder??row.inheritedCard?.sortOrder??0));
    const {category}=placement;
    const description=String(target.description||'');
    const route=row.routes[0];
    const cardDraft=!!row.version&&row.version.id!==row.active?.id&&['draft','pending_validation','validated'].includes(String(row.version.status));
    const modelDraft=!!route?.route&&route.route.id!==route.active?.id&&['draft','pending_validation','validated'].includes(String(route.route.status));
    const bound=row.inheritedCard?.modelId||route?.active?.primary_model_id;
    const model=bound?modelById.get(String(bound)):undefined;
    const draftModel=modelDraft?modelById.get(String(route?.route?.primary_model_id)):undefined;
    const modelName=model?.displayName||(shared?'沿用通用编导':!route?'使用全局配置':bound?'模型待核对':'暂无生效模型');
    const readiness=model?modelStatus(model).replace(/^ · /,''):'';
    const unit=model?.billingUnit;
    const price=model?.explicitlyFree?'免费':model&&model.publicPrice>0&&(unit==='per_use'||!unit&&model.kind==='agent')?'¥'+model.publicPrice+' / 次':
      model&&model.publicPrice>0&&unit==='output_second'?'¥'+model.publicPrice+' / 秒':unit==='token'?'按用量计费':'';
    const modelNote=[shared?'通用编导':'',readiness||price].filter(Boolean).join(' · ')||(model?'按模型计费':'');
    const prompt=shared?'沿用场景规则':row.activePrompt?'已绑定提示词':row.active?.prompt_version_id?'提示词待核对':row.active?'未绑定提示词':'';
    const draftSummary=[cardDraft?'卡片有草稿':'',modelDraft?'模型草稿 · '+(draftModel?.displayName||'待核对'):''].filter(Boolean).join(' · ');
    const live=!!row.active;
    const listed=!!data.cardDirectory?.listings?.[key]&&!live&&!row.inheritedCard;
    const status=listed?'待启用':shared?'共用':live?'已生效':cardDraft?'草稿':'未发布';
    const visibility=String(target.visibility||'admins');
    const type=({director:'视频编导',image_skill:'图片技能',agent_plan:'智能规划',video_entry:'视频入口',fixed_pipeline:'固定流程'} as Record<string,string>)[row.executorType]||'功能卡片';
    const detail=[shared?'沿用通用编导':status,live||shared||listed?VISIBILITY_LABEL[visibility]:'前台不可见',modelName,readiness||price,draftSummary].filter(Boolean).join(' · ');
    return {key,name,hasVersion:!!row.version,draftSummary,...placement,description,listed,listable:!live&&!row.inheritedCard&&visibility==='members'&&row.executorType==='director'&&!!row.promptRow&&!!route?.route,icon:String(target.icon||row.visibleDisplay.icon||'/commerce/reference/director-custom.png'),
      type,model:modelName,modelNote,prompt,visibility:live||shared||listed?visibility:'hidden',status,detail,draft:cardDraft||modelDraft,live:live||shared,shared,
      selectable:!!row.version&&row.executorType==='director',sortOrder:Number(target.sortOrder??row.inheritedCard?.sortOrder??0),
      search:[name,description,key,category,row.card.id,row.visibleDisplay.name,row.visibleDisplay.category,type,modelName,row.display.name,draftModel?.displayName,bound,route?.operationId].join(' ').toLowerCase()};
  }).sort((a,b)=>compareDirectory(a,b)||a.name.localeCompare(b.name,'zh')),[allRows,modelById,positions,data.cardDirectory]);
  const saveDirectory=(groups:DirectoryGroup[],listing?:{key:string;remove:boolean})=>{
    if(!canManageCards||busy||batchBusy)return;
    const item=allRows.find(r=>r.card.stable_key===listing?.key);
    const listings=listing&&item?[{...listing,versionId:item.version?.id,routeId:item.routes[0]?.route?.id}]:undefined;
    void run(()=>request('/api/admin/commerce/cards',token,{action:'save-directory',revision:data.cardDirectory?.revision||0,groups,listings}),
      listing?(listing.remove?'已撤下展示。':'已在前台展示，出稿仍需验收发布。'):'分类和顺序已保存，前台重新读取后生效。');
  };
  const openRow=allRows.find(row=>row.card.stable_key===openKey);
  const openItem=items.find(item=>item.key===openKey);
  const saving=useRef(false);
  function edit(key:string,target:EditorSection,replace=false){
    guard.current={dirty:false,working:false};
    setNotice('');setCreating(!key);setSection(target);setOpenKey(key);
    const url=new URL(window.location.href);
    url.searchParams.set('commercePanel','cards');url.searchParams.set('cardKey',key||'new');
    url.searchParams.set('cardSection',target);
    if(replace)window.history.replaceState({commerceEditor:true},'',url);
    else window.history.pushState({commerceEditor:true},'',url);
  }
  function closeEditor(){
    if(saving.current||busy||guard.current.working)return;
    if(guard.current.dirty&&!window.confirm('还有未保存的修改，确定放弃并关闭吗？'))return;
    guard.current={dirty:false,working:false};
    setOpenKey('');setCreating(false);setNotice('');
    const url=new URL(window.location.href);
    if(window.history.state?.commerceEditor&&url.searchParams.get('cardKey'))window.history.back();
    else{url.searchParams.delete('cardKey');url.searchParams.delete('cardSection');window.history.replaceState({},'',url);}
  }
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{
      if(guard.current.dirty||guard.current.working||saving.current){event.preventDefault();event.returnValue=true;}
    };
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  useEffect(()=>{
    function sync(){
      const params=new URLSearchParams(window.location.search);
      const key=params.get('commercePanel')==='cards'?params.get('cardKey')||'':'';
      const requested=params.get('cardSection');
      if(key!==(creating?'new':openKey)){
        if(saving.current||guard.current.working||guard.current.dirty&&!window.confirm('还有未保存的修改，确定放弃并离开吗？')){
          window.history.forward();return;
        }
        guard.current={dirty:false,working:false};
        setOpenKey(key==='new'?'':key);setCreating(key==='new'&&canManageCards);setNotice('');
      }
      setSection(requested==='model'||requested==='prompt'?requested:'display');
    }
    window.addEventListener('popstate',sync);
    return ()=>window.removeEventListener('popstate',sync);
  },[creating,openKey,canManageCards]);
  useEffect(()=>{
    if(!initialCardKey)return;
    const params=new URLSearchParams(window.location.search);
    if(params.get('cardKey')!==initialCardKey)return;
    setCreating(initialCardKey==='new'&&canManageCards);
    setOpenKey(initialCardKey==='new'?'':initialCardKey);
    const requested=params.get('cardSection');
    setSection(requested==='prompt'||requested==='model'?requested:'display');
  },[initialCardKey,canManageCards]);

  async function run(action: () => Promise<unknown>, message: string) {
    if(saving.current)return;
    saving.current=true;setBusy(true);setNotice('');
    try {
      const result=await action() as {release?:Row;cardId?:string;promptId?:string;routeIds?:string[]}|string|undefined;
      try{
        const fresh=await reload();
        if(typeof result==='object'&&result?.release&&fresh?.current?.releaseId!==result.release.id)
          throw Error('会员配置尚未同步');
        if(typeof result==='object'&&(
          (result.cardId&&!fresh?.cardVersions.some(v=>v.id===result.cardId&&(!result.promptId||v.prompt_version_id===result.promptId)))||
          (result.promptId&&!fresh?.prompts.some(p=>p.id===result.promptId))||
          result.routeIds?.some(id=>!fresh?.routes.some(r=>r.id===id))))throw Error('保存记录尚未同步');
        setNotice(typeof result==='string'?result:message);
      }catch{setNotice('操作已提交，回读未确认。请刷新核对后再操作。');}
    }
    catch(error){setNotice((error as Error).message);}
    finally{saving.current=false;setBusy(false);}
  }

  const agentModels = useMemo(() => cardModels.filter(model => model.kind === 'agent' && model.available), [cardModels]);
  const selectedDirectorRows = useMemo(() => allRows.filter(row => row.executorType === 'director' && row.version && row.card.stable_key && selectedKeys.includes(String(row.card.stable_key))), [allRows, selectedKeys]);
  async function applyBatchModel() {
    if (batchBusy || !batchModelId || !canManageModels) return;
    if (!selectedDirectorRows.length) {
      setNotice('所选卡片里没有编导卡；对话模型只对编导卡生效。');
      setBatchConfirmOpen(false);
      return;
    }
    setBatchBusy(true);
    try {
      const operationIds = selectedDirectorRows.map(row => `director.${String(row.card.stable_key)}`);
      const result = await request<{ ok: boolean; results: { operationId: string; version?: number; error?: string }[] }>('/api/admin/commerce/routes', token, {
        action: 'batch',
        operationIds,
        primaryModelId: batchModelId,
        changeNote: '卡片中心批量设置对话模型',
      });
      const failed = (result.results || []).filter(item => item.error);
      const skipped = selectedKeys.length - selectedDirectorRows.length;
      setNotice(failed.length
        ? `已保存 ${selectedDirectorRows.length - failed.length} 张卡片的对话模型草稿；${failed.length} 个失败：${failed.map(item => `${item.operationId}（${item.error}）`).join('；')}`
        : `已为 ${selectedDirectorRows.length} 张卡片保存对话模型路由草稿${skipped > 0 ? `（另有 ${skipped} 张非编导卡已跳过）` : ''}；在管理工具中确认后生效。`);
      setSelectedKeys([]);
      setBatchModelId('');
      setBatchConfirmOpen(false);
      await reload();
    } catch (error) { setNotice((error as Error).message); }
    finally { setBatchBusy(false); }
  }

  async function onCreated(key:string,message:string) {
    guard.current={dirty:false,working:false};
    setBusy(true);
    try {
      await reload();
      edit(key,'display',true);setNotice(message);
    } catch {
      setOpenKey('');setCreating(false);setNotice(message+' 刷新列表失败，请重新加载后核对，勿重复创建。');
    } finally {setBusy(false);}
  }
  async function refresh(){
    setBusy(true);
    try{await reload();setNotice('');setSelectedKeys([]);setBatchModelId('');}
    catch(error){setNotice((error as Error).message);}
    finally{setBusy(false);}
  }
  const batchBar=selectedKeys.length>0&&(
      <div data-testid="commerce-card-batch-bar" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#c7d7fe] bg-[#eff4ff] px-3 py-2">
        <span className="text-xs font-medium text-[#175cd3]">
          已选 {selectedKeys.length} 张卡片 · 其中编导卡 {selectedDirectorRows.length} 张
          <span className="ml-1 text-[#667085]">（对话模型仅编导卡生效）</span>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <select
            data-testid="commerce-card-batch-model"
            aria-label="批量设置对话模型"
            className="h-9 w-56 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
            value={batchModelId}
            onChange={event => setBatchModelId(event.target.value)}
          >
            <option value="">选择对话模型</option>
            {agentModels.map(model => <option key={model.id} value={model.id}>{model.displayName}</option>)}
          </select>
          <button type="button" data-testid="commerce-card-batch-apply" disabled={!batchModelId || batchBusy || selectedDirectorRows.length === 0} onClick={() => setBatchConfirmOpen(true)} className="rounded-xl bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">批量设置</button>
          <button type="button" onClick={() => { setSelectedKeys([]); setBatchModelId(''); }} className="px-2 py-1.5 text-xs text-[#175cd3]">清除</button>
        </div>
      </div>
  );
  return <section className={box+' min-w-0'} aria-label="卡片中心">
    {notice&&!creating&&!openRow&&<p role="status" className="mb-3 rounded-xl bg-[var(--accent)] px-3 py-2 text-sm">{notice}</p>}
    <CardDirectory openFields={openFields} items={items} groups={data.cardDirectory?.groups} saveDirectory={canManageCards?saveDirectory:undefined} initialKey={initialCardKey} busy={busy||batchBusy} allowCreate={canManageCards} allowBatch={canManageModels}
      onNew={()=>edit('','display')} refresh={refresh} edit={edit} selected={selectedKeys} setSelected={keys=>{setSelectedKeys(keys);if(!keys.length)setBatchModelId('');}}
      batchBar={batchBar}/>
    {batchConfirmOpen && (
      <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/40 p-4" role="presentation">
        <div role="dialog" aria-modal="true" aria-label="确认批量设置对话模型" className={`${box} w-full max-w-md`}>
          <h3 className="font-semibold">批量设置对话模型</h3>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">将为 <b className="text-[var(--foreground)]">{selectedDirectorRows.length}</b> 张编导卡保存对话模型路由草稿：</p>
          <p className="mt-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-semibold">{agentModels.find(model => model.id === batchModelId)?.displayName || '未选择模型'}</p>
          <p className="mt-2 text-xs text-[var(--muted-foreground)]">只改主对话模型，不动提示词、图片模型与可见性；保存草稿后需单独确认生效。</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={button} onClick={() => setBatchConfirmOpen(false)} disabled={batchBusy}>取消</button>
            <button type="button" data-testid="commerce-card-batch-confirm" className={primary} onClick={() => void applyBatchModel()} disabled={batchBusy}>{batchBusy ? '设置中…' : '确认设置'}</button>
          </div>
        </div>
      </div>
    )}
    {(creating&&canManageCards||openRow)&&<CardWorkspace key={creating?'new':'edit-'+openKey}
      title={creating?'新建卡片':openItem?.name||openKey} busy={busy} close={closeEditor} notice={notice}
      subtitle={creating?'先保存草稿，确认生效后会员可用。':openItem?.detail||''}>
      {openRow?.version?
        <CardEditor placement={positions.get(openKey)} key={String(openRow.version.id)+':'+String(data.current?.releaseId)} row={{...openRow,version:openRow.version}} token={token} models={cardModels}
          current={data.current} revision={data.cardDirectory?.revision||0} trialAllowed={!!trialAllowed&&data.localCardTrial===true}
          section={section} selectSection={setSection} guard={guard} canManageCards={canManageCards}
          canEditPrompts={canEditPrompts} canManageModels={canManageModels} busy={busy} run={run}/>:
        canManageCards&&(creating||openRow?.inheritedCard&&canEditPrompts&&canManageModels)?
          <div className="p-4"><NewCardForm placement={positions.get(openKey)} inherited={openRow?.inheritedCard} rows={allRows} token={token} busy={busy}
            models={cardModels.filter(m=>m.kind==='agent'&&(m.available||!!m.directorProfile))} canEditPrompts={canEditPrompts} canManageModels={canManageModels} guard={guard} initialSection={section} onCreated={onCreated}/></div>:
          openRow?.inheritedCard?<section className="space-y-3 p-6 text-sm">
            <p>沿用通用编导 · {data.models.find(m=>m.id===openRow.inheritedCard?.modelId)?.displayName||'模型待核对'}</p>
            <textarea className={input+' min-h-64'} readOnly aria-label="当前提示词" value={openRow.inheritedCard.prompt}/>
            <p>当前账号仅可查看。独立设置需要卡片、提示词和模型管理权限。</p>
          </section>:<p className="p-6 text-sm">此卡尚未保存可用资料。</p>}
    </CardWorkspace>}
  </section>;
}
