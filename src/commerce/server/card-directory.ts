import {getSupabaseAdminClient} from '@/storage/database/supabase-client';
import {emptyDirectory,normalizeGroups,type CardDirectoryLayout} from '../shared/card-directory';
import {commerceCardVersion,currentPublishedCommerceConfiguration,publicCommerceCard} from './configuration-platform';
import {directorCatalog,type DirectorCard} from './director-catalog';
import {modelMatchesIdentifier,modelDirectory,type Model} from './models';
import {operations} from './operation-routing';
import {memberModelTitle} from '../shared/video-picker-catalog';
import {visibleSceneCards} from '@/features/commerce-studio/scene-storyboards';

const key='commerce_card_directory_v1';
type Row=Record<string,unknown>;
async function readRecord(){
  const {data,error}=await getSupabaseAdminClient().from('platform_settings').select('setting_value,updated_at').eq('setting_key',key).maybeSingle();
  if(error)throw Error('卡片分类读取失败');
  const directory:CardDirectoryLayout=data?JSON.parse(String(data.setting_value)):emptyDirectory();
  if(!Array.isArray(directory.groups)||!Number.isSafeInteger(directory.revision)||!directory.listings)throw Error('卡片分类配置无效');
  return {directory,updated:data?.updated_at};
}
export async function readCardDirectory(){return (await readRecord()).directory;}
export async function saveCardDirectory(input:Row,overview:{cards:Row[];cardVersions:Row[];routes:Row[]},actorId:string){
  const {directory,updated}=await readRecord();
  if(input.revision!==directory.revision)throw Error('分类已被其他管理员修改，请刷新列表后重试');
  const keys=new Set([...overview.cards.map(c=>String(c.stable_key)),...visibleSceneCards(directorCatalog()).map(c=>c.key)]);
  const groups=normalizeGroups(input.groups,keys);
  const listings={...directory.listings};
  if(input.listings!==undefined){
    if(!Array.isArray(input.listings)||input.listings.length>200)throw Error('展示卡片清单无效');
    for(const change of input.listings){
      const id=String(change?.key||'');
      const identity=overview.cards.find(c=>c.stable_key===id);
      if(!identity)throw Error('卡片已变化，请刷新列表');
      if(change.remove===true){delete listings[id];continue;}
      const version=overview.cardVersions.filter(v=>v.card_id===identity.id).sort((a,b)=>Number(b.version)-Number(a.version))[0];
      const route=overview.routes.filter(r=>r.operation_id==='director.'+id).sort((a,b)=>Number(b.version)-Number(a.version))[0];
      if(!version||version.id!==change.versionId||version.executor_type!=='director'||(version.display as Row)?.visibility!=='members'
          ||!version.prompt_version_id||!['pending_validation','validated'].includes(String(version.status))
          ||!(version.validation_result as Row)?.contractTestsPassed||!route||route.id!==change.routeId||route.model_kind!=='agent'
          ||(version.model_policy as Row)?.operationId!==route.operation_id||!['draft','validated','published'].includes(String(route.status)))throw Error('请先保存会员可见的编导、绑定提示词和模型，并通过卡片结构校验');
      listings[id]={versionId:String(version.id),routeId:String(route.id)};
    }
  }
  const plannedRoutes={...directory.plannedRoutes};
  if(input.plannedRoutes!==undefined){
    if(!Array.isArray(input.plannedRoutes)||input.plannedRoutes.length>200)throw Error('模型展示清单无效');
    for(const entry of input.plannedRoutes){
      const id=String(entry?.key||'');
      if(!keys.has(id))throw Error('模型所绑定的卡片不存在');
      const route=overview.routes.filter(r=>r.operation_id==='director.'+id).sort((a,b)=>Number(b.version)-Number(a.version))[0];
      if(!route||route.model_kind!=='agent'||route.id!==entry.routeId||route.status!=='draft')throw Error('编导模型配置已变化，请刷新列表');
      plannedRoutes[id]=String(route.id);
    }
  }
  const next={groups,revision:directory.revision+1,listings,plannedRoutes};
  const db=getSupabaseAdminClient(),row={setting_key:key,setting_value:JSON.stringify(next),updated_at:new Date().toISOString()};
  if(row.setting_value.length>100000)throw Error('分类信息超出容量');
  const query=updated?db.from('platform_settings').update(row).eq('setting_key',key).eq('updated_at',updated):db.from('platform_settings').insert(row);
  const saved=await query.select('setting_value').maybeSingle();
  if(saved.error||!saved.data||saved.data.setting_value!==row.setting_value)throw Error('分类保存未确认，请刷新列表核对');
  console.info('[commerce-directory]',{actorId,revision:next.revision,count:groups.length});
  return next;
}

// An explicitly listed card can collect a brief before generation is enabled.
// Never include draft prompt contents, knowledge, unpublished field rules or provider settings.
export async function memberDirectorDirectory(){
  const cards=directorCatalog();
  const [layout,models]=await Promise.all([readCardDirectory().catch(()=>emptyDirectory()),modelDirectory('agent').catch(()=>[] as Model[])]);
  const label=(id:string)=>{
    const model=models.find(m=>modelMatchesIdentifier(m,id));
    return model?memberModelTitle(model.displayName,model.modelName):'模型暂不可用';
  };
  const routes=new Map(operations().filter(r=>r.kind==='agent').map(r=>[r.id,r.modelId]));
  const published=currentPublishedCommerceConfiguration();
  const publishedKeys=new Set(published?.cards.map(c=>c.stableKey));
  const visible=new Set(visibleSceneCards(cards).map(c=>c.key));
  const plan=layout.plannedRoutes||{};
  const plannedRows=Object.keys(plan).length?(await getSupabaseAdminClient().from('commerce_operation_routes')
    .select('operation_id,id,primary_model_id,model_kind,status').in('id',Object.values(plan))).data||[]:[];
  const directors:(DirectorCard & {modelLabel:string;plannedModelLabel?:string;pendingActivation?:boolean})[]=cards.map(card=>{
    const operation='director.'+card.key;
    const modelLabel=label(routes.get(operation)||'');
    const planned=plannedRows.find((r:Row)=>r.operation_id===operation&&r.id===plan[card.key]&&r.model_kind==='agent'&&r.status==='draft');
    const name=planned?label(planned.primary_model_id):undefined;
    return {...card,modelLabel,...(name&&name!==modelLabel?{plannedModelLabel:name}:{})};
  });
  const pending=Object.entries(layout.listings).filter(([id])=>published&&!publishedKeys.has(id)&&!visible.has(id));
  if(pending.length){
    const db=getSupabaseAdminClient();
    const [versions,bindings,identities]=await Promise.all([
      db.from('commerce_card_versions').select('id,card_id,display,status,executor_type,material_slots,model_policy,validation_result').in('id',pending.map(([,item])=>item.versionId)),
      db.from('commerce_operation_routes').select('id,operation_id,primary_model_id,status,model_kind').in('id',pending.map(([,item])=>item.routeId)),
      db.from('commerce_cards').select('id,stable_key').in('stable_key',pending.map(([id])=>id)),
    ]);
    for(const [id,item] of pending){
      const identity=identities.data?.find((r:Row)=>r.stable_key===id);
      const version=versions.data?.find((r:Row)=>r.id===item.versionId&&r.card_id===identity?.id);
      const route=bindings.data?.find((r:Row)=>r.id===item.routeId&&r.operation_id==='director.'+id&&r.model_kind==='agent');
      if(!version||!route||!['draft','validated','published'].includes(route.status)||!['pending_validation','validated'].includes(version.status)
          ||!version.validation_result?.contractTestsPassed||version.display?.visibility!=='members'||version.executor_type!=='director'||version.model_policy?.operationId!==route.operation_id)continue;
      const value=publicCommerceCard(commerceCardVersion(version,id));
      directors.push({key:id,name:value.name,category:value.category,sortOrder:value.sortOrder,description:value.description,icon:value.icon,
        chatGuide:value.chatGuide,openingSuggestions:value.openingSuggestions,slots:value.slots,options:[],recommended:false,
        modelLabel:label(route.primary_model_id),pendingActivation:true});
      visible.add(id);
    }
  }
  // The directory has no authority to unhide, publish or route a job.
  const groups=layout.groups.map(group=>({...group,keys:group.keys.filter(id=>visible.has(id))})).filter(group=>group.keys.length);
  return directors.map(card=>card.default?{...card,directoryGroups:groups}:card);
}
