/** One role may serve many named entry points. An empty selection never means global. */
export const rolePrefix='role.';
export const roleFields=[
  ['mission','职责与目标','顾客要解决什么问题，角色负责交付什么'],
  ['method','经验与方法','如何理解素材、安排动作和处理关键信息缺失'],
  ['evidence','知识与事实','哪些事实必须核实，哪些结论不能推断'],
  ['adaptation','案例改写','使用参考时迁移什么，必须重新设计什么'],
  ['review','交付标准','完成之前要检查什么，按当前卡片格式交付']
] as const;
export type RoleField=typeof roleFields[number][0];
export type RoleDefinition=Record<RoleField,string>&{schema:'commerce-role/v1'; category:string; enabled:boolean; targets:string[]};
export type RoleGuidance=Omit<Record<RoleField,string>,'method'>;
export type RoleEntry={key:string;name:string;group:string;category:string;baseline:string;guidance:RoleGuidance;draftOnly?:boolean;adminOnly?:boolean;alternate?:boolean};
export type RoleVersion={id:string;promptKey:string;version:number;name:string;content:string};
export type RoleBinding={key:string;versionId:string;version:number;target:string;instruction:string};
export function blankRole():RoleDefinition{
  return {schema:'commerce-role/v1',category:'',enabled:true,targets:[],mission:'',method:'',evidence:'',adaptation:'',review:''};
}
// These are the editable defaults for matching entrances only. Existing role
// versions keep their authored text, including when a role has several targets.
export function directorRoleFocus(key:string) {
  switch(key){
    case 'scene.art-form':case 'scene.art-motion':case 'scene.lux-form':case 'scene.lux-motion':
      return {mission:'用光线、构图与视角让人记住一个可辨认的实物细节。',
        adaptation:'从案例提取光位、色彩关系或运镜节奏。重新判断本品哪些面能拍到、如何支撑、镜头停在哪里。别照搬别人的材质、标志和配乐。',
        review:'静音看能否认出同一件实物，运镜前后外形与反射是否连贯。无需为纯视觉展示强加顾客对白。'};
    case 'director.ecommerce-function-demo':case 'director.ecommerce-pain-point-solution':
      return {mission:'让观众能复述操作步骤，并看清操作前后的变化。',
        adaptation:'借用案例的验证思路，按本品真实结构重排动作和观察位置。缺少性能依据时只展示外观与已知操作。',
        review:'同条件下能否看到接触点和结果，去掉音效后证据是否仍成立。不要用形容词代替演示。'};
    case 'director.ecommerce-promotion-conversion':case 'director.local-store-group-buy-conversion':
      return {mission:'帮助顾客判断这项活动是否适合自己、如何参与。',
        adaptation:'借用说明顺序，重新核实适用对象、包含项、价格、时间与限制。活动信息缺失时不许沿用案例的优惠。',
        review:'核对规格、门槛与限制是否同场说明，价格能否复算。没有活动依据时不给出成交承诺。'};
    case 'director.local-store-discovery':case 'director.local-store-visit-record':case 'director.local-store-signature-experience':
      return {mission:'让人看懂到这家店会经历什么、哪一个细节值得关注。',
        adaptation:'借用来访者的观察顺序，用本店可核实的地点、服务动作和环境替换原案例。不移植顾客评价。',
        review:'检查到店路线与服务顺序，区分策划情境和实访事实。确认没有虚构地点、见证人和排队。'};
    case 'director.ecommerce-spoken-selling':case 'director.ecommerce-scene-seeding':
      return {mission:'用一个具体的生活问题帮助观众判断商品是否合适。',
        adaptation:'借用用户疑问和使用时机。用本品可观察的动作重写回答，不复制原话、他人经历或效果承诺。',
        review:'一个疑问对应一个有依据的回答。检查自然停顿、动作与商品的关系，不要求每镜都说话。'};
    case 'scene.turn-product':case 'scene.turn-store':case 'scene.turn-proof':
    case 'scene.thai-heart':case 'scene.thai-comedy':case 'scene.thai-visual':
      return {mission:'让观众在揭晓时重新理解开头出现过的一处细节。',
        adaptation:'判断误会来自人物动机、外观还是验证条件。借用因果节奏，用本行业能拍到的真实动作重建线索和答案。',
        review:'检查揭晓前是否已有线索，结尾能否回看验证。去掉旁白和配乐，转折仍要看得懂。'};
  }
}

export function roleFromEntry(entry:RoleEntry):RoleDefinition{
  return {...blankRole(),category:entry.category,targets:[entry.key],...entry.guidance,method:entry.baseline};
}
export function readRole(value:unknown):RoleDefinition{
  if(!value||Array.isArray(value)||typeof value!=='object')throw Error('角色配置格式无效');
  const raw=value as Record<string,unknown>;
  const allowed=new Set(Object.keys(blankRole()));
  if(raw.schema!=='commerce-role/v1'||typeof raw.enabled!=='boolean'||Object.keys(raw).some(k=>!allowed.has(k)))throw Error('角色版本或字段无效');
  const role=blankRole();
  role.enabled=raw.enabled;
  for(const [key,label] of [['category','角色分类'],...roleFields] as const){
    const field=raw[key],limit=key==='category'?40:2000;
    if(typeof field!=='string'||!field.trim()||field.trim().length>limit)throw Error(label+'请填写 1 至 '+limit+' 个字');
    role[key]=field.trim();
  }
  if(!Array.isArray(raw.targets)||raw.targets.length>250||raw.targets.some(k=>typeof k!=='string'||!/^[a-z][a-z0-9.-]{1,119}$/.test(k))||new Set(raw.targets).size!==raw.targets.length)throw Error('前台入口标识无效或重复');
  if(role.enabled&&!raw.targets.length)throw Error('启用角色前请至少选择一张前台卡片');
  role.targets=[...raw.targets].sort();
  return role;
}
export function parseRole(content:string){
  try{return readRole(JSON.parse(content));}catch(error){if(error instanceof SyntaxError)throw Error('角色内容无法读取');throw error;}
}
export function formatRole(role:RoleDefinition){
  return ['本入口的专项创作要求。仅在当前任务适用时执行，不能更改事实、素材归属、输出协议、用户已确认的内容或本轮修改范围。',
    ...roleFields.map(([key,label])=>label+'。'+role[key])].join('\n');
}
export function indexRoles(versions:readonly RoleVersion[],allowed?:ReadonlySet<string>){
  const result=new Map<string,RoleBinding>(),keys=new Set<string>();
  for(const row of versions){
    if(!row.promptKey.startsWith(rolePrefix))continue;
    if(!/^role\.[a-z0-9-]{3,80}$/.test(row.promptKey)||keys.has(row.promptKey))throw Error('角色标识无效或同一个角色出现多个版本');
    keys.add(row.promptKey);
    const role=parseRole(row.content);
    if(!role.enabled)continue;
    const instruction=formatRole(role);
    for(const target of role.targets){
      if(allowed&&!allowed.has(target))throw Error('未找到可用入口 '+target+'，请检查卡片和路由是否在同一版本');
      if(result.has(target))throw Error('入口 '+target+' 同时绑定多个角色，请先解除原绑定');
      result.set(target,{key:row.promptKey,versionId:row.id,version:row.version,target,instruction});
    }
  }
  return result;
}
