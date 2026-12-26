import {checkDiscoveryDraft,checkDiscoveryFile,checkedDiscoveryMirror,discoveryCatalog,DiscoveryError,galleryCover} from './discovery';
import {applyPlacement,baselinePlacement,curatedItems,displaySnapshot,InvalidPlacement,DisplayConflict} from './discovery-display';
import type {DiscoveryCatalog,DiscoveryItem} from '../shared/discovery-catalog-types';
import type {DiscoveryDisplayDetail,DiscoveryDisplayOverview,DiscoveryDisplayRow,Placement} from '../shared/discovery-display';
import {placements} from '../shared/discovery-display';

function checkedCover(item:DiscoveryItem){
 const cover=galleryCover(item).coverUrl;
 const asset=item.assets.find(entry=>entry.url===cover);
 return asset&&checkedDiscoveryMirror(asset).mediaKind==='image'?asset.url:'';
}
function count(value:unknown){return Array.isArray(value)?value.length:0;}
function detail(item:DiscoveryItem):DiscoveryDisplayDetail{
 const {snapshot}=item;
 if(item.kind==='canvas')return {nodes:count(snapshot.nodes),edges:count(snapshot.edges),references:[],prompt:''};
 const draft=checkDiscoveryDraft(item);
 const references=(snapshot.references as {asset_ref:string;mention_label:string}[]).map(ref=>{
   const asset=checkedDiscoveryMirror(item.assets.find(a=>a.assetRef===ref.asset_ref)!);
   return {url:asset.url,kind:asset.mediaKind,label:ref.mention_label};
 });
 return {nodes:0,edges:0,prompt:draft.prompt_text,references};
}
async function inspect(item:DiscoveryItem){
 try{
   if(!checkedCover(item))return '没有可用的封面';
   if(item.kind!=='canvas'&&!item.assets.some(a=>a.role==='output'&&a.kind===item.kind))return '缺少成品文件';
   if(item.kind==='canvas'&&!count(item.snapshot.nodes))return '缺少画布节点';
   detail(item);
   for(const asset of item.assets)await checkDiscoveryFile(asset);
   return '';
 }catch(error){
   return error instanceof DiscoveryError?error.message:'文件不可读或参考资料不完整';
 }
}
export async function discoveryDisplayOverview():Promise<DiscoveryDisplayOverview>{
 const catalog=await discoveryCatalog();
 const {revision,entries}=displaySnapshot(catalog);
 const items=curatedItems(catalog), rows:DiscoveryDisplayRow[]=[];
 // Bound concurrent reads even for canvases containing hundreds of assets.
 for(let start=0;start<items.length;start+=6){
   rows.push(...await Promise.all(items.slice(start,start+6).map(async item=>{
     const issue=await inspect(item);
     const baseline=baselinePlacement(catalog,item);
     const output=item.assets.find(a=>a.role==='output'&&a.kind===item.kind);
     return {id:item.id,kind:item.kind,title:item.title,placement:entries[item.id]?.placement??baseline,baseline,
       cover:issue?'':checkedCover(item),preview:issue?'':output?.url||'',
       seconds:output?.duration,width:output?.width,height:output?.height,issue,
       referenceCount:item.kind==='canvas'?count(item.snapshot.nodes):count(item.snapshot.references)};
   })));
 }
 return {revision,rows};
}
function match(catalog:DiscoveryCatalog,id:string,expected:string){
 if(displaySnapshot(catalog).revision!==expected)throw new DisplayConflict('案例目录已变更，请刷新后重新核对。');
 const item=curatedItems(catalog).find(row=>row.id===id);
 if(!item)throw new InvalidPlacement('请选择当前目录中的案例。');
 return item;
}
export async function discoveryDisplayDetail(id:string,expected:string){
 return detail(match(await discoveryCatalog(),id,expected));
}
export async function updateDiscoveryDisplay(actor:string,body:unknown){
 if(!body||typeof body!=='object'||Array.isArray(body))throw new InvalidPlacement('请核对展示设置。');
 const {id,placement,revision}=body as Record<string,unknown>;
 if(typeof id!=='string'||typeof revision!=='string'||typeof placement!=='string'||!Object.hasOwn(placements,placement)
   ||Object.keys(body).length!==3)throw new InvalidPlacement('请核对展示设置。');
 const item=match(await discoveryCatalog(),id,revision);
 if(placement!=='hidden'){
   const issue=await inspect(item);
   if(issue)throw new InvalidPlacement('暂不能展示，'+issue);
 }
 // Re-read after asynchronous file checks and compare again under the write lock.
 applyPlacement(await discoveryCatalog(),actor,id,placement as Placement,revision);
}
