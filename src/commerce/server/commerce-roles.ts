import {manualSceneNeeded,visibleSceneCards} from '@/features/commerce-studio/scene-storyboards';
import {sceneKeys} from '@/features/commerce-studio/routes';
import {directorRoleTarget,directorScenes,isDirectorScene} from '../shared/director-scenarios';
import {isMemberChatSkill,type MemberChatSkill} from '../shared/member-chat-skills';
import {indexRoles,rolePrefix,type RoleEntry,type RoleVersion} from '../shared/commerce-roles';
import {IMAGE_SKILLS} from '../components/commerce-agent/catalog';
import {roleExpertise} from './director-expertise';
import {soundMethod} from './director-sound';
import {roleGuidance} from './role-guidance';
import {creativeDirection} from './creative-direction';
import type {DirectorTurnContext} from './director-conversation-schema';
import type {RoleBinding} from '../shared/commerce-roles';
import {commercialInstruction,commercialRolePrompt,videoDeliveryInstruction} from './commercial-instruction';
import {directorCatalog} from './director-catalog';
import {baselineOperations} from './operation-routing';

type Row=Record<string,unknown>;
const chatNames:Record<MemberChatSkill,string>={
 'video-dub':'视频配音','voice-localize':'原声本地化','speech-correction':'口误修正','subtitle-translate':'字幕翻译',
 titles:'标题创作','douyin-stream':'抖音运营','site-design':'网页设计','sheet-analysis':'表格分析'
};

export function roleTarget(operation:string,input:{skillId?:string;directorTurn?:{settings:{sceneTask?:string}}}){
  const scene=input.directorTurn?.settings.sceneTask;
  if(operation==='director.default-director')return directorRoleTarget(operation,scene);
  if(operation==='agent.chat'&&isMemberChatSkill(input.skillId))return 'agent.'+input.skillId;
  return operation;
}

export function resolveRole(operation:string,input:Parameters<typeof roleTarget>[1],prompts?:readonly RoleVersion[]){
  if(!prompts?.some(row=>row.promptKey.startsWith(rolePrefix)))return;
  return indexRoles(prompts).get(roleTarget(operation,input));
}
// Older white-background packages end with an apparel-only rule applied to
// every category. Keep stored versions immutable and touch only that exact tail.
const oldFlatLay='；商品必须完整平铺展示，包含连帽、拉链、下摆等全部结构，不得折叠遮挡';
function scopedBase(base:string,input:{kind:string;skillId?:string;purpose?:string}){
  if(input.kind!=='image'||input.skillId!=='white-background'||input.purpose==='detail-set.generate'||!base.endsWith(oldFlatLay))return base;
  return base.slice(0,-oldFlatLay.length)+'服装平铺时完整展示实物已有的衣身和配件，避免折叠遮挡。其他品类保持原物的自然摆放方式。';
}
export function roleSystemPrompt(base:string,input:{kind:string;purpose?:string;skillId?:string;prompt:string;directorTurn?:DirectorTurnContext},binding?:RoleBinding){
  return [scopedBase(base,input),commercialRolePrompt(input,binding),creativeDirection(input.directorTurn,input.prompt,!!binding),binding?.instruction].filter(Boolean).join('\n');
}
export function adminRoleVersions(rows:Row[]):RoleVersion[]{
  const roles=rows.filter(row=>String(row.prompt_key).startsWith(rolePrefix));
  if(roles.some(row=>row.status==='archived'||row.status==='disabled'))throw Error('候选含已归档或停用的角色版本，请重新选择');
  return roles.map(row=>({
    id:String(row.id),promptKey:String(row.prompt_key),name:String(row.name),content:String(row.content),version:Number(row.version)
  }));
}

export function roleEntries(cards:Row[]=[],versions:Row[]=[]){
  const entries:RoleEntry[]=[];
  const add=(key:string,name:string,group:string,category:string,baseline:string,draftOnly=false,adminOnly=false)=>{
    const cue=key.startsWith('director.')||key.startsWith('scene.')?soundMethod({skillKey:key.slice(key.indexOf('.')+1)}):'';
    entries.push({key,name,group,category,guidance:roleGuidance(key),baseline:cue?[baseline,cue].join('\n'):baseline,draftOnly,adminOnly});
  };
  const members=directorCatalog();
  const memberKeys=new Set(members.map(d=>d.key));
  const nav=new Map(visibleSceneCards(members).map(card=>{
    const scene=sceneKeys[card.key];
    const key=isDirectorScene(scene)&&manualSceneNeeded(scene,members)?'scene.'+scene:'director.'+card.key;
    return [key,card] as const;
  }));
  for(const d of directorCatalog('admin')){
    add('director.'+d.key,d.default?'通用编导':d.name,'编导',d.category||'视频编导',roleExpertise({skillKey:d.key}),false,!memberKeys.has(d.key));
  }
  // Non-current cards may only reappear through their newest editable version.
  const newest=new Map<unknown,Row>();
  for(const row of versions){
    const current=newest.get(row.card_id);
    if(!current||Number(row.version)>Number(current.version))newest.set(row.card_id,row);
  }
  for(const card of cards){
    if(card.status==='archived'||card.status==='disabled')continue;
    const key='director.'+card.stable_key;
    if(entries.some(row=>row.key===key))continue;
    const version=newest.get(card.id);
    if(version?.executor_type!=='director'||!['draft','pending_validation','validated'].includes(String(version.status)))continue;
    const info=version.display as Row;
    add(key,String(info.name),'编导',String(info.category||'自定义'),roleExpertise({skillKey:String(card.stable_key)}),true);
  }
  for(const [scene,item] of Object.entries(directorScenes)){
    if(isDirectorScene(scene))add('scene.'+scene,item.name,'剧情与场景','场景编导',roleExpertise({skillKey:'default-director',sceneTask:scene}),!memberKeys.has('default-director'));
  }
  for(const s of IMAGE_SKILLS)add('image.'+s.id,s.name,'图片',s.category||'图片创作',commercialInstruction({kind:'image',skillId:s.id}));
  for(const [skillId,name] of Object.entries(chatNames))add('agent.'+skillId,name,'对话工具','对话工具',commercialInstruction({kind:'agent',purpose:'agent',skillId}));
  for(const op of baselineOperations()){
    if(op.id.startsWith('director.')||op.id.startsWith('image.'))continue;
    const base=op.kind==='video'?videoDeliveryInstruction(op.id):commercialInstruction({kind:op.kind,purpose:op.id==='agent.chat'?'agent':op.id});
    add(op.id,op.id==='agent.chat'?'通用对话':op.label,op.kind==='video'?'视频制作':'分析与制作',op.kind==='video'?'视频制作':'创作辅助',base||op.stages.join(' → ')+'。保持已确认的素材职责、顺序与参数，不改写用户确认的事实。');
  }
  for(const entry of entries){
    if(!entry.key.startsWith('director.')&&!entry.key.startsWith('scene.'))continue;
    const item=nav.get(entry.key);
    if(item){entry.name=item.name;entry.category=item.category;}
    else if(!entry.draftOnly&&!entry.adminOnly&&entry.key!=='director.default-director')entry.alternate=true;
  }
  return entries.sort((a,b)=>Number(!!a.alternate||!!a.draftOnly||!!a.adminOnly)-Number(!!b.alternate||!!b.draftOnly||!!b.adminOnly));
}

export function releaseRoleIndex(prompts:Row[],cards:Row[],routes:Row[],stableKeys:Map<string,string>){
  const roles=adminRoleVersions(prompts);
  if(roles.length===0)return indexRoles([]);
  const roleIds=new Set(roles.map(row=>row.id));
  if(cards.some(card=>roleIds.has(String(card.prompt_version_id))))throw Error('角色不能作为卡片基础提示词，请使用前台绑定');
  const ops=new Set(routes.map(r=>String(r.operation_id)));
  const allowed=new Set(baselineOperations().map(op=>op.id).filter(op=>!op.startsWith('director.')&&ops.has(op)));
  for(const card of cards){
    const id='director.'+stableKeys.get(String(card.card_id));
    if(card.executor_type==='director'&&ops.has(id))allowed.add(id);
  }
  if(allowed.has('director.default-director'))for(const scene of Object.keys(directorScenes))allowed.add('scene.'+scene);
  if(ops.has('agent.chat'))for(const key of Object.keys(chatNames))allowed.add('agent.'+key);
  return indexRoles(roles,allowed);
}
