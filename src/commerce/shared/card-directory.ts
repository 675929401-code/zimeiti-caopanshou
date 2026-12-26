// Presentation only. Card keys, execution permissions and versioned prompts remain independent.
export type DirectoryGroup={id:string;name:string;keys:string[]};
export type DirectoryPosition={category:string;section:number;position:number};
export type CardDirectoryLayout={revision:number;groups:DirectoryGroup[];plannedRoutes?:Record<string,string>;listings:Record<string,{versionId:string;routeId:string}>};
export const emptyDirectory=():CardDirectoryLayout=>({revision:0,groups:[],listings:{}});
const sidebarOrder=['pcc62f09b-6a69c3','pcc62f09b-6d3d7e','pcc62f09b-c92a82','pcc62f09b-d5eb08','ecommerce-spoken-selling','ecommerce-promotion-conversion','ecommerce-scene-seeding','ecommerce-pain-point-solution','ecommerce-function-demo','local-store-discovery','local-store-visit-record','local-store-signature-experience','local-store-group-buy-conversion','face-slap-reversal','advertising-brand-proposition','advertising-brand-story','advertising-lifestyle','advertising-creative-concept','short-drama-dialogue','short-drama-reversal','short-drama-suspense','short-drama-emotional','short-drama-product-placement','test-characterstories','test-dailydocumentary','test-experience','test-opinion'];
export const videoGroupOrder = ['搞笑编导', '外星带货', '反转编导', '艺术编导', '电商带货', '同城到店', '品牌广告', '短剧编导', '个人IP', '红果短剧', '泰式编导', '创意带货', '剧情短片'];
export const videoLabels:Record<string,string>={'反转编导':'自然流反转','外星带货':'外星人带货'};
const currentDramaCards = new Set(['face-slap-reversal', 'short-drama-dialogue', 'short-drama-suspense', 'short-drama-emotional']);
export const displayCategory = (category:string)=>category==='茂隆掌柜'?'创意带货':category;
export const sceneSidebarOrder=(key:string)=>{const index=sidebarOrder.indexOf(key);return index===-1?sidebarOrder.length:index;};
export function directoryCategory(key:string,value:string){
  const name=currentDramaCards.has(key)?'短剧编导':displayCategory(value);
  return Object.hasOwn(videoLabels,name)?videoLabels[name]:name;
}
export function directoryPositions(groups:DirectoryGroup[]){
  const index=new Map<string,DirectoryPosition>();
  groups.forEach((group,section)=>group.keys.forEach((key,position)=>index.set(key,{category:group.name,section,position})));
  return index;
}
export function positionFor(index:Map<string,DirectoryPosition>,key:string,group:string,order?:number):DirectoryPosition{
  const existing=index.get(key);
  if(existing)return existing;
  const category=directoryCategory(key,group);
  const found=[...index.values()].find(entry=>entry.category===category);
  const section=videoGroupOrder.findIndex(name=>directoryCategory('',name)===category);
  return {category,section:found?.section??(1000+(section<0?100:section)),position:10000+(order??sceneSidebarOrder(key))};
}
export function compareDirectory(a:DirectoryPosition,b:DirectoryPosition){
  return a.section-b.section||a.category.localeCompare(b.category,'zh')||a.position-b.position;
}
export function moveDirectoryCard(groups:DirectoryGroup[],key:string,groupId:string,before?:string){
  if(!groups.some(g=>g.keys.includes(key))||!groups.some(g=>g.id===groupId)||before===key)return groups;
  return groups.map(group=>{
    const keys=group.keys.filter(k=>k!==key);
    if(group.id===groupId){
      const target=before?keys.indexOf(before):-1;
      keys.splice(target<0?keys.length:target,0,key);
    }
    return {...group,keys};
  });
}
export function normalizeGroups(value:unknown,validKeys:Set<string>){
  if(!Array.isArray(value)||value.length>150)throw Error('分类数据无效');
  const names=new Set<string>(),ids=new Set<string>(),seen=new Set<string>();
  return value.map((group):DirectoryGroup=>{
    const id=String(group?.id||''),name=String(group?.name||'').trim();
    if(!/^[a-z0-9][a-z0-9-]{0,70}$/.test(id)||ids.has(id)||!name||name.length>36||/[<>\u0000-\u001F]/.test(name)||names.has(name)||!Array.isArray(group.keys))throw Error('请检查分类名称和编号，不能重复或留空');
    names.add(name);ids.add(id);
    const keys=group.keys.map((key:unknown)=>{
      if(typeof key!=='string'||!validKeys.has(key)||seen.has(key))throw Error('卡片重复或目录已变化，请刷新列表');
      seen.add(key);return key;
    });
    return {id,name,keys};
  });
}
