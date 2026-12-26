import {createHash,randomUUID} from 'node:crypto';
import type {DiscoveryCatalog,DiscoveryItem} from '../shared/discovery-catalog-types';
import {placements,type Placement} from '../shared/discovery-display';
import {get,put,transaction} from './store';

// Only IDs explicitly curated into a category can be managed. The original
// inventory also contains material required by old drafts and canvas nodes.
const bucket='discovery-display', key='current', owner='commerce';
const kinds=['video','image','canvas'] as const;
type Preferences={revision:string; entries:Record<string,{placement:Placement;actor:string;updatedAt:number}>};
const read=()=>get<Preferences>(bucket,key,owner)??{revision:'initial',entries:{}};
export class DisplayConflict extends Error {}
export class InvalidPlacement extends Error {}
export function curatedItems(catalog:DiscoveryCatalog){
 const index=new Map(catalog.items.map(item=>[item.id,item]));
 return kinds.flatMap(kind=>catalog.order[kind].map(id=>index.get(id)!));
}
export function baselinePlacement(catalog:DiscoveryCatalog,item:DiscoveryItem):Placement{
 return (catalog.homeOrder??catalog.order)[item.kind].includes(item.id)?'featured':'listed';
}
function revision(catalog:DiscoveryCatalog,prefs:Preferences){
 // Bind confirmation to the exact inventory the operator inspected.
 return createHash('sha256').update(JSON.stringify(catalog)).update(prefs.revision).digest('hex');
}
export function displaySnapshot(catalog:DiscoveryCatalog){
 const prefs=read();
 return {revision:revision(catalog,prefs),entries:prefs.entries};
}
export function memberDisplay(catalog:DiscoveryCatalog):DiscoveryCatalog{
 const {entries}=read();
 if(!Object.keys(entries).length)return catalog;
 const order={...catalog.order}, homeOrder={...(catalog.homeOrder??catalog.order)};
 for(const kind of kinds){
   order[kind]=order[kind].filter(id=>entries[id]?.placement!=='hidden');
   const recommended=homeOrder[kind].filter(id=>!entries[id]||entries[id].placement==='featured');
   const original=new Set(recommended);
   homeOrder[kind]=recommended.concat(order[kind].filter(id=>entries[id]?.placement==='featured'&&!original.has(id)));
 }
 return {...catalog,items:catalog.items.filter(item=>entries[item.id]?.placement!=='hidden'),order,homeOrder};
}
export function applyPlacement(catalog:DiscoveryCatalog,actor:string,id:string,placement:Placement,expected:string){
 const items=curatedItems(catalog);
 const item=items.find(row=>row.id===id);
 if(!actor||!item||typeof placement!=='string'||!Object.hasOwn(placements,placement))throw new InvalidPlacement('请重新选择案例和展示位置。');
 return transaction(()=>{
   const prefs=read();
   if(revision(catalog,prefs)!==expected)throw new DisplayConflict('案例目录已变更，请刷新后重新核对。');
   const baseline=baselinePlacement(catalog,item);
   if((prefs.entries[id]?.placement??baseline)===placement)return;
   if(placement===baseline)delete prefs.entries[id];
   else prefs.entries[id]={placement,actor,updatedAt:Date.now()};
   prefs.revision=randomUUID();
   put(bucket,key,owner,prefs);
 });
}
