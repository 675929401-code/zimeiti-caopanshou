import type {ImageReferenceDocument} from '../../shared/image-reference-mentions';
import type {MaterialReference} from './material-recovery';
import type {MaterialKind} from './catalog';

export type Replacement=Pick<MaterialReference,'id'|'type'|'name'>;
export type Replacements=ReadonlyMap<number,Replacement>;
export function referenceKind(ref:MaterialReference):MaterialKind|undefined {
 const kind=ref.type.split('/')[0];
 if(kind==='image'||kind==='video'||kind==='audio')return kind;
 if(['sound','voice','audio'].includes(ref.slot))return 'audio';
 if(['first-frame','last-frame','character','product','scene','image'].includes(ref.slot))return 'image';
 if(['video','source-video'].includes(ref.slot))return 'video';
}
export function missingReferenceIndexes(refs:MaterialReference[],available:MaterialReference[]){
 // Local instance IDs and owned asset IDs use independent namespaces.
 const owned=new Set(available.map(item=>item.serverId).filter(Boolean));
 const local=new Set(available.filter(item=>!item.serverId).map(item=>item.id));
 return refs.flatMap((ref,i)=>(ref.serverId?owned.has(ref.serverId):local.has(ref.id))?[]:[i]);
}
export function replaceMissingReferences(refs:MaterialReference[],missing:readonly number[],picks:Replacements,document?:ImageReferenceDocument){
 if(!missing.length||missing.length!==picks.size||!missing.every(i=>refs[i]&&picks.has(i)))throw Error('请为每个缺失位置补选素材。');
 const materials=refs.map((old,i)=>{
  const asset=picks.get(i);
  if(!asset)return old;
  const kind=referenceKind(old);
  if(!asset.id||!kind||!asset.type.startsWith(kind+'/'))throw Error('补选素材类型与原位置不符。');
  return {...old,serverId:asset.id,name:asset.name,type:asset.type};
 });
 for(const i of missing){
  if(materials.some((other,j)=>j!==i&&other.slot===materials[i].slot&&other.serverId===materials[i].serverId))throw Error('同一位置已使用这份素材，请更换。');
 }
 const paired=materials.map(item=>{
  if(!item.partnerId)return item;
  const owners=refs.flatMap((ref,j)=>ref.serverId===item.partnerId&&referenceKind(ref)==='image'?[j]:[]);
  if(owners.length!==1)return {...item,partnerId:undefined};
  return {...item,partnerId:materials[owners[0]].serverId};
 });
 // An explicit selection can rebind the same image instance. Never revive
 // free-standing, previously broken mentions that merely share a number.
 const imageReferenceDocument=document&&{...document,mentions:document.mentions.map(m=>{
  const index=missing.find(i=>refs[i].id===m.instanceId&&(refs[i].serverId||null)===m.assetId&&refs[i].slot===m.slot);
  return index===undefined||m.status==='missing'?m:{...m,assetId:materials[index].serverId!,status:'resolved' as const};
 })};
 return {materials:paired,imageReferenceDocument,creation:undefined,assistApplication:undefined,directorApplication:undefined,scriptSourceJobId:''};
}
