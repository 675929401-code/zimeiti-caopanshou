import {directorWelcomeFields, type DirectorWelcomeFields} from './director-openings';

type Row = Record<string, unknown>;

type TextChoice = {id:string;displayName:string;kind:string;available:boolean;directorProfile?:string|null};

// The default is a draft selection only. Dispatch still requires the exact model
// profile, an accepted provider configuration and a valid price. Never substitute a sibling.
export function defaultDirectorTextModel<T extends TextChoice>(models: readonly T[]):T|undefined {
  const choices=models.filter(m=>m.kind==='agent'&&m.available&&
    (m.directorProfile===undefined ? /^gpt[ -]6[.-]2[ -]astra$/i.test(m.displayName.trim()) : m.directorProfile==='agent-gpt-6-2-astra'));
  return choices.length===1 ? choices[0] : undefined;
}

export type NewCardInput = DirectorWelcomeFields & {
  stableKey: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  sortOrder: number;
  prompt: string;
  modelId: string;
  offerCharacter?:boolean;
  productMinimum?:number;
  actorMax?:number;
};
export type InheritedDirector = NewCardInput & {sceneTask:string};
type CardWrite = (path: 'cards' | 'prompts' | 'routes', body: Row) => Promise<{version: Row}>;

// Only unwrap packages created by the card editor, never an existing authored prompt.
export function directorInstructionText(value:string) {
  const prefix='【skill:admin-director】\n', end='\n\n【runtime:director-script-v2】\n';
  const index=value.lastIndexOf(end);
  return value.startsWith(prefix)&&index>=prefix.length ? value.slice(prefix.length,index) : value;
}

export const avatarMimeTypes = ['image/png', 'image/jpeg', 'image/webp'];
export function checkAvatar(file: Pick<File,'type' | 'size'>) {
  if (!avatarMimeTypes.includes(file.type)) throw Error('头像请使用 JPG、PNG 或 WebP 图片');
  if (!file.size || file.size > 150 * 1024 * 1024) throw Error('图片为空或超过素材库大小限制');
}

// Use the normal permission-checked admin endpoints. Each step produces only a draft.
// After the first successful write, callers must recover from that card, never create it again.
export async function createCardFromTemplate(template: Row, fields: NewCardInput, write: CardWrite) {
  const stableKey = fields.stableKey.trim().toLowerCase();
  const name = fields.name.trim();
  const display = template.display as Row;
  const director = template.executor_type === 'director';
  const operationId = 'director.' + stableKey;
  const description = fields.description.trim();
  if (!/^[a-z0-9][a-z0-9.-]{2,79}$/.test(stableKey)) throw Error('标识需为 3 至 80 位小写字母、数字、点或短横线，首位为字母或数字');
  if (!name || !description || !fields.category.trim()) throw Error('请填写名称、分组和简介');
  if (!Number.isSafeInteger(fields.sortOrder)) throw Error('排序请使用整数');
  if (!template.id || !template.executor_type || !display) throw Error('请重新选择有效模板');
  if (director && fields.prompt.length > 50000) throw Error('提示词最多 50000 字');
  const materialSlots:Row[]=Array.isArray(template.material_slots)?[...template.material_slots]:[];
  if (director && 'sceneTask' in fields && fields.productMinimum) {
    const index=materialSlots.findIndex(s=>s.label!=='角色'&&Array.isArray(s.mediaTypes)&&s.mediaTypes.includes('image'));
    if(index<0)throw Error('此场景需要商品图，请核对素材模板');
    const slot=materialSlots[index];
    materialSlots[index]={...slot,minCount:Math.max(Number(slot.minCount)||0,fields.productMinimum)};
  }
  if (director && fields.offerCharacter && !materialSlots.some(s=>s.label==='角色')) {
    if (materialSlots.some(s=>s.id==='character')) throw Error('模板已占用角色标识，请在字段与素材里配置');
    const audio=materialSlots.findIndex(s=>s.label==='声音');
    materialSlots.splice(audio<0?materialSlots.length:audio,0,{
      id:'character',label:'角色',mediaTypes:['image'],minCount:0,maxCount:fields.actorMax||3,
      responsibility:'人物身份与造型参考，同一角色保持连续，不用作商品事实依据。',
    });
  }
  const created = await write('cards', {card: {
    ...('sceneTask' in fields ? {adoptScene: fields.sceneTask} : {}),
    stableKey, createOnly: true,
    display: {...(director?directorWelcomeFields(fields):{}), name, category: fields.category.trim(), description, sortOrder: fields.sortOrder,
      icon: fields.icon || (director ? '' : display.icon), recommended: false, visibility: director ? 'members' : 'admins'},
    executorType: template.executor_type, promptVersionId: director ? '' : template.prompt_version_id || '',
    materialSlots, inputFields: template.input_fields || [],
    outputContract: template.output_contract || {}, qualityRules: template.quality_rules || {},
    testCases: [], knowledgeDocumentIds: director ? [] : template.knowledge_document_ids || [],
    modelPolicy: director ? {...template.model_policy as Row, operationId} : template.model_policy || {},
    videoDefaults: template.video_defaults || {}, changeNote: '卡片中心新建，结构模板 ' + template.id,
  }});
  let version = created.version;
  let step = '保存独立提示词';
  try {
    if (director && fields.prompt.trim()) {
      const saved = await write('prompts', {kind:'director-instructions', promptKey:operationId, name, content:fields.prompt.trim(), changeNote:'新编导基础提示词'});
      step = '绑定独立提示词';
      version = (await write('cards', {action:'bind-director-prompt', cardVersionId:version.id, promptVersionId:saved.version.id})).version;
    }
    if (director && fields.modelId) {
      step = '保存对话模型';
      await write('routes', {operationId, label:name, modelKind:'agent', primaryModelId:fields.modelId,
        fallbackModelIds:[], userSelectable:false, changeNote:'新编导独立对话模型'});
    }
    return {version, issue:''};
  } catch (error) {
    return {version, issue:step+'未确认，请在已创建的卡片核对后继续。'+(error instanceof Error ? error.message : '')};
  }
}
