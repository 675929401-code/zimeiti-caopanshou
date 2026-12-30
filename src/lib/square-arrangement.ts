import { sectionKey, type SquareLayout, type SquareTab } from "./square-agent-catalog";
import { findSection, releaseOtherCategories } from "./square-layout";

export const layoutTabs = (d:SquareLayout) => [...d.tabs,...d.tracks];
export const members = (tab:SquareTab) => [...new Set(tab.sections.flatMap(s=>s.ids))];
export function references(d:SquareLayout,id:string) {
  return layoutTabs(d).flatMap(t=>t.sections.filter(s=>s.ids.includes(id)).map(s=>sectionKey(t.key,s.key)));
}
export const isCollection=(d:SquareLayout,path:string)=>d.tracks.some(t=>t.key===path.split("::")[0]);
export function sectionName(d:SquareLayout,path:string){
  const tab=layoutTabs(d).find(t=>t.key===path.split("::")[0]);
  const section=findSection(d,path);
  return tab ? tab.label+(section&&tab.sections.length>1?" / "+section.label:"") : "";
}
export function displayFilter(d:SquareLayout|undefined,key:string|null,filters:{key:string;label:string;ids:string[];track:boolean}[]){
  if(!d||!key)return;
  const section=findSection(d,key);
  return section ? {key,label:sectionName(d,key),ids:section.ids,track:isCollection(d,key)} : filters.find(t=>t.key===key);
}
export function placementOptions(d:SquareLayout,ids:string[],to:string) {
  const track=isCollection(d,to);
  const existing=findSection(d,to)?.ids??[];
  return {track,existing:ids.filter(id=>existing.includes(id)).length};
}
export function insertBlock(order:string[],ids:string[],before:string){
  const picked=new Set(ids);
  const keep=order.filter(id=>!picked.has(id));
  const index=keep.indexOf(before);
  keep.splice(index<0?keep.length:index,0,...picked);
  return keep;
}
export function moveCards(d:SquareLayout,rawIds:string[],scope:string,to:string,before?:string){
  const dest=findSection(d,to);
  const ids=[...new Set(rawIds)].filter(id=>d.order.includes(id));
  if(!dest||!ids.length)return {added:0,kept:0,skipped:rawIds.length};
  const joining=ids.filter(id=>!dest.ids.includes(id));
  const sameGroup=scope===to&&!joining.length;
  if(sameGroup&&before!==undefined){
    dest.ids=insertBlock(dest.ids,ids.filter(id=>dest.ids.includes(id)),before);
    return {added:0,kept:0,skipped:0};
  }
  const kept=isCollection(d,to)?joining.length:0;
  releaseOtherCategories(d,dest,new Set(ids));
  dest.ids=insertBlock(dest.ids,joining,before??"");
  return {added:joining.length,kept,skipped:ids.length-joining.length};
}
export function reorderCards(d:SquareLayout,ids:string[],scope:string,anchor:string,after:boolean){
  const section=findSection(d,scope);
  const parent=layoutTabs(d).find(t=>t.key===scope);
  const group=section??parent?.sections.find(s=>s.ids.includes(anchor)&&ids.every(id=>s.ids.includes(id)));
  if(!group&&scope!=="all")return false;
  const order=group?.ids??d.order;
  if(!order.includes(anchor)||ids.includes(anchor)||ids.some(id=>!order.includes(id)))return false;
  const rest=order.filter(id=>!ids.includes(id));
  const index=rest.indexOf(anchor)+(after?1:0);
  const moved=insertBlock(order,ids,rest[index]??"");
  if(group)group.ids=moved;
  else d.order=moved;
  return true;
}
