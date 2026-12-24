'use client';

import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {canTrialCardVersion} from '@/commerce/shared/card-trial-eligibility';
import type {CommerceReleaseManifest} from '@/commerce/shared/configuration-types';
import {IMAGE_INPUT_CONTRACTS} from '@/commerce/image-input-contract';
import {indexRoles,rolePrefix} from '@/commerce/shared/commerce-roles';
import {directorRoleTarget,directorScenes,isDirectorScene,sceneBriefKey} from '@/commerce/shared/director-scenarios';
import css from './commerce-card-trial.module.css';

type Row=Record<string,unknown>;
type Call=<T>(url:string,token:string,body?:unknown)=>Promise<T>;
type Model={id:string;displayName:string;verifiedAt?:string|number|null};
type Data={prompts:Row[];cards:Row[];cardVersions:Row[];routes:Row[];releases:Row[];models:Model[]};
type Trial={id:string;status:string;error?:string;text?:string;assetIds?:string[];input?:{kind?:string;prompt?:string;references?:{id:string;slot:string}[];configuredFields?:Row}};
type Quote={sceneTask?:string;sceneName?:string;roleVersionId?:string;roleVersion?:number;sceneBriefVersion?:number|null;id:string;releaseId:string;releaseVersion:number;cardVersionId:string;stableKey:string;modelId:string;inputFingerprint:string;billingUnit?:string;adminWalletCharge:number;estimatedProviderCost:number;ordinaryUserPrice:number;qualityDimensions:string[];scenarioKind:string;status:string;marker:string;expiresAt:number;expired:boolean};
type Reply={quote:Quote;job:Trial|null;review?:{kind:'script'|'question'|'invalid';questions?:string[];issues?:string[]}};
type Props={token:string;data:Data;call:Call;onResult:(job:Trial|null)=>void};
type Ref={assetId:string;slot:string;name:string};
type Field={id:string;title:string;type:string;options?:string[];required:boolean;defaultValue?:string|boolean|number;validation?:{min?:number;max?:number;maxLength?:number}};
type Slot={id:string;label:string;mediaTypes:string[];minCount:number;maxCount:number;responsibility?:string};
const endpoint='/api/admin/commerce/cards/canary';
function receiptKey(){
  const user=JSON.parse(localStorage.getItem('auth_user')||'{}');
  return 'commerce.admin.card-trial.quote.v1.'+String(user?.id||'session');
}
const dimensions:Record<string,string>={
 facts:'事实准确',materialRoles:'素材用途',productConsistency:'商品一致性',hook:'开场吸引力',rhythm:'节奏',
 shotFunction:'镜头作用',actions:'动作可拍',camera:'镜头调度',sound:'声音与台词',timeline:'时间轴',
 prohibitions:'禁用内容',conversionClose:'收尾引导',format:'输出格式',revisionPreservation:'改稿保留度',
 subjectIdentity:'主体一致性',instructionAdherence:'指令完成度',composition:'构图',detailQuality:'细节',
 textAccuracy:'文字准确',artifactControl:'画面瑕疵'
};
const results:Record<string,string>={succeeded:'已完成',failed:'生成失败',running:'生成中',queued:'排队中',cancelled:'已取消',processing:'处理中',unknown:'等待确认'};
const terminal=(task?:Trial|null)=>!!task&&['succeeded','failed','cancelled'].includes(task.status);
function lastReceipt(){try{return sessionStorage.getItem(receiptKey())||'';}catch{return '';}}
function defaults(version?:Row) {
  const values:Row={};
  for(const f of (version?.input_fields||[]) as Field[]){
    if(f.defaultValue!==undefined&&f.defaultValue!==null&&f.defaultValue!=='')values[f.id]=f.defaultValue;
    else if(f.type==='boolean')values[f.id]=false;
    else if(f.required&&f.type==='select')values[f.id]=f.options?.[0]||'';
  }
  return values;
}
function outputText(text:string) {
  try{
    const result=JSON.parse(text);
    const script=result?.script;
    if(Array.isArray(script?.shots)&&script.shots.length)return <div>
      <p>{String(script.story||'')}</p>
      {script.shots.map((shot:Row,i:number)=><div key={i} className={css.shot}>
        <strong>{String(shot.id||'第 '+(i+1)+' 镜')} · {String(shot.start??'')}–{String(shot.end??'')} 秒</strong>
        <p>{String(shot.visual||'')}</p><small>{String(shot.camera||'')}</small>
        {([['speech','台词'],['ambient','环境声'],['foley','动作音效'],['music','音乐']] as const).map(([key,label])=>
          shot[key]?<p key={key}><strong>{label}　</strong>{String(shot[key])}</p>:null)}
      </div>)}
      <details><summary>完整原稿</summary><pre>{text}</pre></details>
    </div>;
  }catch{/* A provider can return normal text. */}
  return <pre>{text}</pre>;
}
function FieldInput({field:f,value,change}:{field:Field;value:unknown;change:(v:unknown)=>void}){
  if(f.type==='boolean')return <label className={css.check}><input type="checkbox" checked={value===true} onChange={e=>change(e.target.checked)}/>{f.title}</label>;
  const v=String(value??'');
  return <label>{f.title}{f.required?' *':''}
    {f.type==='select'?<select value={v} onChange={e=>change(e.target.value)}><option value="">请选择</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>
    :f.type==='textarea'?<textarea value={v} maxLength={f.validation?.maxLength} onChange={e=>change(e.target.value)}/>
    :<input type={f.type==='number'?'number':'text'} value={v} min={f.validation?.min} max={f.validation?.max} maxLength={f.validation?.maxLength} onChange={e=>change(f.type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value)}/>}
  </label>;
}

export function CommerceCardTrial({token,data,call,onResult}:Props){
  const [scene,setScene]=useState('');
  const [release,setRelease]=useState(''),[versionId,setVersion]=useState(''),[scenario,setScenario]=useState('standard');
  const [fields,setFields]=useState<Row>({}),[references,setRefs]=useState<Ref[]>([]),[source,setSource]=useState('');
  const [shot,setShot]=useState(''),[field,setField]=useState('speech'),[replacement,setReplacement]=useState('');
  const [prompt,setPrompt]=useState(''),[script,setScript]=useState(''),[asset,setAsset]=useState(''),[slotId,setSlot]=useState('');
  const [response,setResponse]=useState<Reply|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [lookup,setLookup]=useState(''),[lookupType,setLookupType]=useState('job'),[pending,setPending]=useState(lastReceipt);
  const [scores,setScores]=useState<Record<string,string>>({}),[note,setNote]=useState(''),[blocked,setBlocked]=useState(false);
  const lock=useRef(false),promptField=useRef<HTMLTextAreaElement>(null);
  const [supplement,setSupplement]=useState('');
  const candidates=data.releases.filter(r=>!r.is_current&&['draft','validated'].includes(String(r.status)));
  const manifest=candidates.find(r=>r.id===release)?.manifest as CommerceReleaseManifest|undefined;
  const versions=data.cardVersions.filter(r=>manifest?.cardVersionIds.includes(String(r.id))&&['director','image_skill'].includes(String(r.executor_type)));
  const version=versions.find(r=>r.id===versionId);
  const active=data.releases.find(r=>r.is_current===true&&r.status==='published')?.manifest as CommerceReleaseManifest|undefined;
  const selected=String(data.cards.find(c=>c.id===version?.card_id)?.stable_key||'');
  const op=(version?.model_policy as Row|undefined)?.operationId;
  const roles=data.prompts.filter(p=>manifest?.promptVersionIds.includes(String(p.id))&&String(p.prompt_key).startsWith(rolePrefix))
    .map(p=>({id:String(p.id),name:String(p.name),version:Number(p.version),promptKey:String(p.prompt_key),content:String(p.content)}));
  const canChooseScene=version?.executor_type==='director'&&selected==='default-director'&&op==='director.default-director';
  const sceneTask=canChooseScene&&isDirectorScene(scene)?scene:undefined;
  const scenePrompt=sceneTask?data.prompts.find(p=>p.prompt_key===sceneBriefKey(sceneTask)&&manifest?.promptVersionIds.includes(String(p.id))):undefined;
  let roleLabel=sceneTask?'场景内置方法':'仅使用基础提示词',roleIssue='',roleId:string|undefined;
  const sceneKeys=new Set<string>();
  try{
    const lookup=indexRoles(roles);
    for(const key of lookup.keys())if(key.startsWith('scene.'))sceneKeys.add(key.slice(6));
    const binding=lookup.get(directorRoleTarget(String(op),sceneTask));
    roleId=binding?.versionId;
    const bound=roles.find(r=>r.id===binding?.versionId);
    if(bound)roleLabel=bound.name+' · v'+bound.version;
  }catch{roleIssue='候选角色配置冲突或不完整，请先核对角色与绑定。';}
  const route=data.routes.find(r=>r.operation_id===op&&manifest?.operationRouteIds.includes(String(r.id)));
  const model=data.models.find(m=>m.id===route?.primary_model_id);
  const slots=(version?.material_slots||[]) as Slot[],inputs=(version?.input_fields||[]) as Field[];
  const textRequired=version?.executor_type==='image_skill'&&!!IMAGE_INPUT_CONTRACTS.find(c=>c.skillId===selected.replace(/^image\./,''))?.minTextReferences;
  const missing=slots.filter(s=>references.filter(r=>r.slot===s.id).length<s.minCount);
  const reason=!version?'':roleIssue?roleIssue:version.executor_type==='image_skill'&&!IMAGE_INPUT_CONTRACTS.some(c=>c.skillId===selected.replace(/^image\./,''))?'这张卡还未匹配图片技能，请检查卡片标识和对应执行器。':!canTrialCardVersion(version,active?.cardVersionIds)?'请检查卡片合同。已发布的卡片只能复测当前在用版本。':
    !manifest?.promptVersionIds.includes(String(version.prompt_version_id))?'候选还缺这张卡的基础提示词。':
    !route?'请在卡片中心保存独立模型路由，再将路由和草稿放入同一候选。':
    !model?'候选路由已找不到对应模型，请核对卡片中心。':!model.verifiedAt?'当前模型配置缺少正式验收记录，请到「模型可用性」核验。':'';
  const task=response?.job,quote=response?.quote,review=response?.review;
  const scriptReady=review?.kind==='script';
  const canRate=task?.input?.kind!=='agent'||(scriptReady&&!review.issues?.length);
  const revision=scenario==='revision';
  const priceReady=version&&!reason&&!missing.length&&(!textRequired||script.trim())&&
    (revision?source.trim()&&shot.trim()&&replacement.trim():prompt.trim()&&(!supplement||prompt.trim()!==supplement||references.some(r=>!task?.input?.references?.some(v=>v.id===r.assetId))))&&
    inputs.every(f=>!f.required||String(fields[f.id]??'').trim());
  const chooseVersion=(id:string)=>{
    setScene('');setSupplement('');setVersion(id);setFields(defaults(versions.find(r=>r.id===id)));setRefs([]);setAsset('');setSlot('');
    setSource('');setShot('');setReplacement('');setScenario('standard');setPrompt('');setScript('');setNotice('');
  };
  const perform=async(fn:()=>Promise<unknown>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setNotice('');
    try{await fn();}catch(error){setNotice(error instanceof Error?error.message:'操作未完成，请稍后核对。');}
    finally{lock.current=false;setBusy(false);}
  };
  function remember(id:string){
    setPending(id);try{if(id)sessionStorage.setItem(receiptKey(),id);else sessionStorage.removeItem(receiptKey());}catch{/* The visible receipt remains available. */}
  }
  function show(result:Reply){
    if(result.job?.id!==task?.id){setNote('');setScores({});setBlocked(false);}
    setResponse(result);onResult(result.job);
    if(terminal(result.job))remember('');
    else remember(result.quote.id);
  }
  const expireTrial = useEffectEvent(()=>{remember('');setNotice('原报价已过期，未查到关联任务。');});
  const updateTrial = useEffectEvent((result:Reply)=>{
    show(result);
    if(result.job){setLookupType('job');setLookup(result.job.id);}
    setNotice('');
  });
  useEffect(()=>{
    if (!pending || busy || task?.status==='unknown' || task?.status==='save_failed') return;
    let disposed=false, failures=0, polls=0;
    let timer:ReturnType<typeof setTimeout>;
    const schedule=(wait:number)=>{timer=setTimeout(()=>void tick(),wait);};
    async function tick(){
      if (disposed) return;
      if (document.hidden || lock.current) { schedule(5000); return; }
      try{
        const result=await call<Reply>(endpoint+'?'+new URLSearchParams({quoteId:pending}),token);
        if (disposed || lock.current) return;
        if (result.quote?.id!==pending || (task?.id && result.job?.id!==task.id)) throw Error('回执不匹配');
        if (!result.job) {
          if (result.quote.expired) {expireTrial();return;}
          throw Error('等待原单');
        }
        updateTrial(result);
        if(terminal(result.job)||['unknown','save_failed'].includes(result.job.status))return;
        failures=0;
      }catch(error){
        if(disposed || lock.current)return;
        if([401,403,428].includes(Number((error as {status?:number}).status))){
          setNotice('请完成后台验证，再查询原任务。不会再次提交。');return;
        }
        if(++failures>=3){setNotice('自动查询暂停，请稍后查原任务。不会再次提交。');return;}
      }
      if(++polls>=90){setNotice('等待时间较长，请稍后查原任务。不会再次提交。');return;}
      schedule(failures?8000*failures:polls<8?4000:8000);
    }
    schedule(3500);
    return ()=>{disposed=true;clearTimeout(timer);};
  },[pending,task?.id,task?.status,busy,token,call]);
  async function recover(qid:string,id='',rejected=false){
    const r=await call<Reply>(endpoint+'?'+new URLSearchParams(qid?{quoteId:qid}:{jobId:id}),token);
    if(!r.job){
      if(rejected&&r.quote.status==='quoted'){remember('');setNotice('系统拒绝了本次提交，按报价核查未建单。');}
      else if(r.quote.expired){remember('');setNotice('原报价已过期，未查到关联任务。');}
      else setNotice('暂未查到原任务，请稍后按原报价再查，不会重复提交。');
      return;
    }
    show(r);setLookupType('job');setLookup(r.job.id);return true;
  }
  async function requestTrial(){
    if(!priceReady||pending||!version)return;
    const {quote:q}=await call<{quote:Quote}>(endpoint,token,{action:'quote',releaseId:release,cardVersionId:versionId,
      sceneTask,scenarioKind:scenario,sourceCanaryJobId:revision?source.trim():undefined,
      revisionTarget:revision?{shotId:shot.trim(),field,replacement:replacement.trim()}:undefined,
      references:references.map(({assetId,slot})=>({assetId,slot})),fields,userRequest:prompt.trim(),scriptText:textRequired?script:undefined});
    if(q.releaseId!==release||q.cardVersionId!==versionId||q.modelId!==model?.id||!Number.isFinite(q.adminWalletCharge))throw Error('报价与所选版本或模型不符，请重新读取。');
    if(q.sceneTask!==sceneTask||q.roleVersionId!==roleId||sceneTask&&q.sceneBriefVersion!==(scenePrompt?.version??null))throw Error('报价中的场景或角色版本与选择不一致，请重新读取候选。');
    if(!window.confirm('确认用 '+model.displayName+' 进行一次真实验收？\n'+(q.sceneName||String((version.display as Row).name))+' · 候选 v'+q.releaseVersion+' · '+roleLabel+'\n'+(q.billingUnit==='token'?'按主站实际 Token 用量扣除积分。':'管理员钱包扣款 ¥'+q.adminWalletCharge.toFixed(4)+'，普通会员价 ¥'+q.ordinaryUserPrice.toFixed(4)+'，预计平台成本 ¥'+q.estimatedProviderCost.toFixed(4)+'。')+'\n'+q.marker)){
      setNotice('已取消报价，未确认生成。');return;
    }
    remember(q.id);setSupplement('');setResponse(null);setLookup('');onResult(null);
    try{
      const result=await call<Reply>(endpoint,token,{action:'confirm',quoteId:q.id,inputFingerprint:q.inputFingerprint});
      if(!result.job||result.quote?.id!==q.id)throw Error('回执不完整');
      show(result);setLookupType('job');setLookup(result.job.id);
    }catch(err){
      const rejected=(err as {status?:number}).status===409;
      try{
        if(await recover(q.id,'',rejected)){setNotice('已按报价找回原任务，不需要再次提交。');return;}
        setNotice(current=>current+' '+(err as Error).message);
      }catch{setNotice('提交回执需核对。'+(err as Error).message+'。请只查询原单。');}
    }
  }
  async function addFile(slot:Slot,file:File){
    const body=new FormData();body.set('file',file);
    const res=await fetch('/api/commerce/assets',{method:'POST',headers:{Authorization:'Bearer '+token},body});
    const value=await res.json();
    if(!res.ok||!value.asset?.id)throw Error(value.error||'上传失败');
    setRefs(previous=>[...previous,{slot:slot.id,assetId:value.asset.id,name:file.name}]);
  }
  function continueTrial(){
    if(!task||!quote||!review)return;
    const original=String(task.input?.prompt||'').replace(/^\[COMMERCE-CARD-CANARY-[^\]]+\]\s*/u,'');
    const draft=[original,review.questions?.length?'编导追问\n'+review.questions.join('\n'):'','我的补充'].filter(Boolean).join('\n\n');
    if(draft.length>=12000){setNotice('原始要求较长，请先精简，再补充资料。');return;}
    setScene(quote.sceneTask||'');setRelease(quote.releaseId);setVersion(quote.cardVersionId);setScenario('standard');
    setFields(task.input?.configuredFields||{});
    setRefs((task.input?.references||[]).map(r=>({assetId:r.id,slot:r.slot,name:'原素材 '+r.id.slice(0,8)})));
    setPrompt(draft+'\n');setSupplement(draft.trim());setSource('');setAsset('');setSlot('');
    setNotice('已带回原要求、参数和素材。补充信息或新图后再查看报价。只填写不会扣费。');
    requestAnimationFrame(()=>{const el=promptField.current;if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}});
  }
  function revise(){
    if(!task||!quote)return;
    setScene(quote.sceneTask||'');setRelease(quote.releaseId);setVersion(quote.cardVersionId);setSource(task.id);setScenario('revision');
    setFields(task.input?.configuredFields||{});
    setRefs((task.input?.references||[]).map(ref=>({slot:ref.slot,name:'原素材 '+ref.id.slice(0,8),assetId:ref.id})));
    setShot('');setReplacement('');setNotice('已带入原任务的素材和字段。请填写要改的镜头、字段和替换正文。');
  }
  async function register(){
    if(!task||!quote||blocked)return;
    await call(endpoint,token,{action:'register',jobId:task.id,scorecard:{reviewerNote:note.trim(),scores:Object.fromEntries(quote.qualityDimensions.map(key=>[key,Number(scores[key])])),hardErrors:[]}});
    setResponse({job:task,review,quote:{...quote,status:'completed'}});setNotice('已登记这份作品的质量记录，当前发布版本未改变。');
  }
  const rated=!!quote&&quote.qualityDimensions.every(k=>scores[k]?.trim()&&Number(scores[k])>=0&&Number(scores[k])<=100);
  const average=quote&&rated?quote.qualityDimensions.reduce((s,k)=>s+Number(scores[k]),0)/quote.qualityDimensions.length:0;
  const complete=rated&&average>=90&&quote?.qualityDimensions.every(k=>Number(scores[k])>=80)&&!blocked&&note.trim().length>=20;
  return <section className={css.panel} aria-label="卡片试用">
    <header><div><h3>试用候选卡片</h3><p>先核对版本和素材，再查看费用。确认生成会从管理员钱包扣款。</p></div>
      <span>{pending?'有待核对的原单':'不影响会员当前版本'}</span></header>
    {notice&&<p className={css.alert} role="status">{notice}</p>}
    <div className={css.columns}>
      <div>
        <fieldset disabled={busy||!!pending}>
        <div className={css.grid}>
          <label>发布候选<select value={release} onChange={e=>{setRelease(e.target.value);chooseVersion('');}}>
            <option value="">选择未发布候选</option>{candidates.map(r=><option key={String(r.id)} value={String(r.id)}>v{String(r.release_version)} · {r.status==='validated'?'已校验':'草稿'}</option>)}
          </select></label>
          <label>卡片版本<select value={versionId} disabled={!manifest} onChange={e=>chooseVersion(e.target.value)}>
            <option value="">选择编导或图片卡片</option>{versions.map(r=><option key={String(r.id)} value={String(r.id)}>{String((r.display as Row)?.name)} · v{String(r.version)}{r.status==='published'?' · 已发布':''}</option>)}
          </select></label>
        </div>
        {!version&&<div className={css.guide}>
          <strong>第一次试用</strong>
          <ol><li>在「卡片中心」准备独立提示词和路由。</li><li>在「字段与素材」运行输入检查。</li><li>在「发布与回滚」把本次草稿和角色放进同一候选。</li></ol>
        </div>}
        {version&&<>
          <p>{String((version.display as Row).name)} · {model?.displayName||'待配置模型'} · {selected}</p>
          {canChooseScene&&<label>试稿场景<select value={scene} onChange={e=>{
            setScene(e.target.value);setScenario('standard');setSource('');setShot('');setReplacement('');setSupplement('');
            setNotice('已保留要求和素材。右侧原任务仍按原场景显示，切换场景不会扣款。');
          }}>
            <option value="">通用编导</option>
            {Object.entries(directorScenes).sort(([a],[b])=>Number(sceneKeys.has(b))-Number(sceneKeys.has(a))).map(([key,item])=>
              <option key={key} value={key}>{item.name}{sceneKeys.has(key)?' · 已绑定角色':''}</option>)}
          </select></label>}
          {sceneTask&&<p>场景规则 · {scenePrompt?'v'+String(scenePrompt.version):'内置'}　只验收「{directorScenes[sceneTask].name}」</p>}
          <small>基础提示词 v{String(data.prompts.find(p=>p.id===version.prompt_version_id)?.version??'—')} · {roleLabel}</small>
          {reason&&<p role="alert" className={css.alert}>{reason}</p>}
          <label>试用方式<select value={scenario} onChange={e=>setScenario(e.target.value)}>
            <option value="standard">标准创作</option><option value="minimum">最少输入</option>
            {version.executor_type==='director'&&<option value="revision">只改一个镜头</option>}
          </select></label>
          {revision?<><label>已通过的标准任务编号<input value={source} onChange={e=>setSource(e.target.value)}/></label>
            <div className={css.grid}><label>镜头编号<input value={shot} onChange={e=>setShot(e.target.value)}/></label>
            <label>只改这里<select value={field} onChange={e=>setField(e.target.value)}><option value="speech">口播</option><option value="visual">画面</option><option value="camera">运镜</option></select></label></div>
            <label>替换正文<textarea value={replacement} onChange={e=>setReplacement(e.target.value)}/></label></>
          :<label>商家的原始要求<textarea ref={promptField} value={prompt} maxLength={12000} rows={4} onChange={e=>setPrompt(e.target.value)} placeholder="说说你做什么生意、要拍什么。也可以粘贴直播稿或参考故事。"/></label>}
          {textRequired&&<label>分镜来源脚本<textarea value={script} maxLength={20000} onChange={e=>setScript(e.target.value)}/></label>}
          <div className={css.grid}>{inputs.map(f=><FieldInput key={f.id} field={f} value={fields[f.id]} change={v=>setFields(prev=>({...prev,[f.id]:v}))}/>)}</div>
          {slots.map(slot=>{
            const count=references.filter(r=>r.slot===slot.id).length;
            return <div key={slot.id} className={css.slot}><label>{slot.label||slot.id} · {count}/{slot.maxCount}{slot.minCount?'（至少 '+slot.minCount+'）':'（选填）'}
              <input type="file" disabled={count>=slot.maxCount} accept={slot.mediaTypes.map(kind=>kind==='document'?'.txt,.pdf,.docx':kind+'/*').join(',')}
                onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void perform(()=>addFile(slot,file));}}/></label>
              <small>{slot.responsibility}</small>
              {references.map((r,i)=>r.slot===slot.id&&<div key={i}><span>{i+1}. {r.name}</span> <button type="button" onClick={()=>setRefs(references.filter((_,k)=>k!==i))}>移除</button></div>)}
            </div>;
          })}
          {slots.length>0&&<details><summary>使用已有素材编号</summary>
            <label>用途<select value={slotId} onChange={e=>setSlot(e.target.value)}><option value="">选择素材位置</option>{slots.map(s=><option key={s.id} value={s.id}>{s.label||s.id}</option>)}</select></label>
            <label>素材编号<input value={asset} onChange={e=>setAsset(e.target.value)}/></label>
            <button type="button" disabled={!asset.trim()||!slots.some(s=>s.id===slotId&&references.filter(r=>r.slot===s.id).length<s.maxCount)}
              onClick={()=>{setRefs([...references,{assetId:asset.trim(),slot:slotId,name:'已有素材 '+asset.trim().slice(0,8)}]);setAsset('');}}>添加已有素材</button>
          </details>}
          <button type="button" className={css.primary} disabled={!priceReady} onClick={()=>void perform(requestTrial)}>查看本次报价</button>
          {missing.length>0&&<p>还需补充{missing.map(s=>s.label||s.id).join('、')}</p>}
        </>}
        </fieldset>
      </div>
      <div className={css.review}>
        <h4>作品与核对</h4>
        {pending?<><small>验收报价 {pending}</small>
          <button disabled={busy} onClick={()=>void perform(()=>recover(pending))}>只查询原任务</button>
        </>:<details open={!task}><summary>找回已有验收任务</summary>
          <label>查找方式<select aria-label="查找方式" value={lookupType} onChange={e=>{setLookupType(e.target.value);setLookup('');}}><option value="job">任务编号</option><option value="quote">报价编号</option></select></label>
          <label>{lookupType==='job'?'任务编号':'报价编号'}<input value={lookup} onChange={e=>setLookup(e.target.value)} placeholder={lookupType==='job'?'输入本账号的验收任务编号':'输入确认时的报价编号'}/></label>
          <button disabled={busy||!lookup.trim()} onClick={()=>void perform(()=>lookupType==='quote'?recover(lookup.trim()):recover('',lookup.trim()))}>读取原任务</button>
          <p>查询不会重新生成或扣款。</p></details>}
        {task&&quote&&<><div className={css.receipt}>
          <strong>候选 v{quote.releaseVersion} · {review?.kind==='question'?'待补资料':review?.kind==='invalid'?'稿件需核对':scriptReady?'已出稿':results[task.status]||task.status}</strong>
          {quote.sceneName&&<p>原场景 · {quote.sceneName}　{quote.roleVersion?'角色 v'+quote.roleVersion:'内置方法'}{quote.sceneBriefVersion?'　场景规则 v'+quote.sceneBriefVersion:''}</p>}
          <p>{quote.stableKey} · {data.models.find(m=>m.id===quote.modelId)?.displayName||'历史模型'}</p>
          <small>原任务 {task.id}</small><br/><small>原报价 {quote.id}</small><br/><small>{quote.billingUnit==='token'?'按主站实际 Token 用量计积分':'确认报价 ¥'+quote.adminWalletCharge.toFixed(4)}，实扣以账务记录为准。</small></div>
          {task.error&&<p className={css.alert}>{task.error}</p>}
          {task.status==='succeeded'&&<>
            {review?.kind==='question'&&<div className={css.guide}><strong>编导还需要一点资料</strong>
              {review.questions?.map((q,i)=><p key={i}>{q}</p>)}
              <p>这次回复是追问，还没有分镜。查看原单免费，再次生成会单独报价。</p>
              {candidates.some(r=>r.id===quote.releaseId)&&<button type="button" disabled={busy} onClick={continueTrial}>沿用素材，补充资料</button>}
            </div>}
            {review?.issues?.map((issue,i)=><p className={css.alert} key={i}>{issue}</p>)}
            {review?.kind!=='question'&&task.text&&<div className={css.output}>{outputText(task.text)}</div>}
            {task.assetIds?.map((id,i)=><a key={id} target="_blank" rel="noopener noreferrer" href={'/api/commerce/assets/'+encodeURIComponent(id)}>查看图片 {i+1}</a>)}
            {scriptReady&&<a href={'/commerce/toolbox/video-generation?mode=direct&canaryJob='+encodeURIComponent(task.id)} target="_blank" rel="noopener noreferrer">在视频制作中打开</a>}
            {scriptReady&&<small>打开后点「导入脚本和参考素材」，核对分镜、外观和声音后再生成。</small>}
            {canRate&&(quote.status==='completed'?<><p>已登记验收记录。</p>
              {quote.scenarioKind==='standard'&&task.input?.kind==='agent'&&candidates.some(r=>r.id===quote.releaseId)&&
                <button type="button" disabled={busy} onClick={revise}>沿用本次素材，试改一镜</button>}</>
              :<details><summary>逐项评审作品</summary><p>单项需达到 80 分，平均至少 90 分。若卡片标准更高，以卡片标准为准。</p>
              <div className={css.grid}>{quote.qualityDimensions.map(k=><label key={k}>{dimensions[k]||k}
                <input type="number" min="0" max="100" value={scores[k]??''} onChange={e=>setScores({...scores,[k]:e.target.value})}/></label>)}</div>
              <label className={css.check}><input type="checkbox" checked={blocked} onChange={e=>setBlocked(e.target.checked)}/>存在串款、失实或其他硬伤，退回修改</label>
              <label>验收评语<textarea value={note} maxLength={2000} placeholder="至少 20 字，写明核对依据和结果" onChange={e=>setNote(e.target.value)}/></label>
              <p>{rated?'平均 '+average.toFixed(2)+' 分':'请逐项填写 0 至 100 分'}</p>
              <button disabled={busy||!complete} onClick={()=>void perform(register)}>登记通过记录</button></details>)}
          </>}
        </>}
      </div>
    </div>
  </section>;
}
