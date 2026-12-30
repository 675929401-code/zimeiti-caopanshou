import { z } from "zod";
import { flowKinds, flowLimit } from "./square-track-flow";
import { INDUSTRIES, PET, standardSquareKeys, type SquareLayout, type SquareTab } from "./square-agent-catalog";

const id = z.string().min(1).max(180).regex(/^[\w.:-]+$/);
const name = z.string().trim().min(1).max(20).regex(/^[^\u0000-\u001f<>]+$/);
const ids = z.array(id).max(2000);
const group = z.object({key:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),label:name,ids}).strict();
const tab = z.object({key:z.string().min(1).max(72), label:name, sections:z.array(group).min(1).max(80)}).strict();
const plain = (max:number) => z.string().trim().max(max).regex(/^[^\u0000-\u0008\u000b-\u001f<>]*$/);
export const flowSchema = z.object({
  enabled: z.boolean(),
  steps: z.array(z.object({
    key: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), kind: z.enum(flowKinds),
    title: name, detail: plain(220).min(1), exampleTitle: plain(48), example: plain(700), agentIds: ids,
  }).strict()).max(flowLimit),
}).strict().refine(f => (!f.enabled || f.steps.length > 0) && new Set(f.steps.map(s=>s.key)).size === f.steps.length);
const track = tab.extend({flow:flowSchema.optional()});
export const layoutSchema = z.object({tabs:z.array(tab).min(1).max(40),tracks:z.array(track).max(20),order:ids}).strict();
export const layoutWriteSchema = z.object({
  expectedRevision:z.number().int().nonnegative(), layout:layoutSchema,
}).strict();
export type LayoutSnapshot = {revision:number;layout:SquareLayout;previous:SquareLayout|null;changedAt:string|null};
export type SquareCard = {id:string; name:string; original:string; description:string; active:boolean; preview:boolean};
export type LayoutDirectory = LayoutSnapshot & {cards:SquareCard[]};
export const allSections = (layout:SquareLayout) => [...layout.tabs,...layout.tracks].flatMap(t=>t.sections);
export const unassignedIds = (layout:SquareLayout) => {
  const placed = new Set(layout.tabs.flatMap(t=>t.sections.flatMap(s=>s.ids)));
  return layout.order.filter(k=>!placed.has(k));
};
const unique = (items:string[])=> new Set(items).size === items.length;
export function layoutError(layout:SquareLayout, allowed:Set<string>): string {
  if (!layoutSchema.safeParse(layout).success) return "名称须为 1 至 20 个字，请检查分类与赛道格式。";
  const list = [...layout.tabs,...layout.tracks];
  if (!unique(list.map(t=>t.key)) || !unique(["全部","全部助手","我的收藏","内部工具","待归类","全部行业",...list.map(t=>t.label.trim().toLowerCase())]))
    return "栏目与赛道的名称不能重复，也不能使用系统栏目名称。";
  if (layout.order.length !== allowed.size || !unique(layout.order) || layout.order.some(k=>!allowed.has(k)))
    return "可管理的卡片已变化，请重新读取目录。";
  if (list.some(t=>t.sections.length!==1)) return "分类和赛道只保留一层，请刷新后重新调整。";
  if (!unique(layout.tabs.flatMap(t=>t.sections[0].ids))) return "每张卡只能属于一个常规分类，赛道可重复使用。";
  for (const t of list) {
    if (t.flow?.steps.some(step=>!unique(step.agentIds)||step.agentIds.some(id=>!t.sections[0].ids.includes(id))))
      return t.label+" 流程只能关联本赛道内的智能体，请检查关联卡片。";
    const fixed = layout.tabs.includes(t) ? standardSquareKeys.includes(t.key) : t.key === PET;
    if (!fixed && !/^sq-[a-z0-9-]{1,60}$/.test(t.key)) return "栏目编号无效。";
    if (!unique(t.sections.map(s=>s.key)) || !unique(t.sections.map(s=>s.label.trim().toLowerCase()))) return t.label+" 内有重名分组。";
    for (const s of t.sections) {
      if (t.key===INDUSTRIES && (s.key==="all" || s.label==="全部行业")) return "全部行业由系统汇总，无需手动添加。";
      if (!unique(s.ids) || s.ids.some(k=>!allowed.has(k))) return t.label+" 中存在重复或不可管理的卡片。";
    }
  }
  if (unassignedIds(layout).length) return "有卡片未放入常规栏目，请先处理待归类卡片。";
  return "";
}
export function moveItem<T>(items:T[], from:number, to:number) {
  if (from<0 || to<0 || from>=items.length || to>=items.length || from===to) return;
  const [item] = items.splice(from,1);
  items.splice(to,0,item);
}
export function findSection(layout:SquareLayout, path:string) {
  const [key,part]=path.split("::");
  return [...layout.tabs,...layout.tracks].find(t=>t.key===key)?.sections.find(s=>s.key===part);
}
export function releaseOtherCategories(layout:SquareLayout, target:SquareLayout["tabs"][number]["sections"][number], ids:Set<string>){
  if(!layout.tabs.some(t=>t.sections.includes(target)))return;
  for(const t of layout.tabs)for(const s of t.sections)if(s!==target)s.ids=s.ids.filter(id=>!ids.has(id));
}
export function placeCard(layout:SquareLayout, id:string, from:string, to:string) {
  const target=findSection(layout,to);
  const source=findSection(layout,from);
  if (!layout.order.includes(id) || !target || target.ids.includes(id) || (from && !source?.ids.includes(id))) return false;
  releaseOtherCategories(layout,target,new Set([id]));
  target.ids.push(id);
  return true;
}
export function squareAdminIndex(layout:SquareLayout|undefined, agents:readonly {id:string;category?:string}[]) {
  const available=new Set(agents.map(a=>a.id));
  const business=new Set(layout?.order);
  const labels=new Map<string,string[]>();
  const search=new Map<string,string>();
  const filters:{key:string;label:string;ids:string[];track:boolean}[]=[];
  function add(key:string,label:string,ids:string[],track=false){
    const uniqueIds=[...new Set(ids.filter(id=>available.has(id)))];
    filters.push({key,label,ids:uniqueIds,track});
    for(const id of uniqueIds)labels.set(id,[...(labels.get(id)??[]),label]);
  }
  if(layout){
    for(const t of [...layout.tabs,...layout.tracks]){
      add(t.key,t.label,t.sections.flatMap(s=>s.ids),layout.tracks.includes(t));
      for(const s of t.sections)for(const id of s.ids)search.set(id,[search.get(id),t.label,s.label].join(" "));
    }
    const pending=unassignedIds(layout);
    if(pending.length)add("pending","待归类",pending);
    const internal=agents.filter(a=>a.category==="自用"&&!business.has(a.id)).map(a=>a.id);
    if(internal.length)add("internal","内部工具",internal);
    for(const [id,names] of labels)if(!search.has(id))search.set(id,names.join(" "));
  }
  return {filters,labels,search,business};
}

// Retain temporarily hidden placements unless the administrator explicitly dropped the containing group.
export function retainUnavailable(next:SquareLayout, saved:SquareLayout | undefined, allowed:Set<string>) {
  if(!saved) return next;
  const merged=structuredClone(next);
  const restore=(a:string[],b:string[])=>b.forEach((k,i)=>{if(!allowed.has(k)&&!a.includes(k)) a.splice(i,0,k)});
  restore(merged.order,saved.order);
  for (const t of [...merged.tabs,...merged.tracks]) {
    const previous:SquareTab|undefined=[...saved.tabs,...saved.tracks].find(x=>x.key===t.key);
    for (const s of t.sections) restore(s.ids,previous?.sections.find(x=>x.key===s.key)?.ids??[]);
    if (merged.tracks.includes(t) && previous?.flow) {
      // Older open admin clients may post a layout without guide fields.
      if (!t.flow) t.flow = structuredClone(previous.flow);
      for (const step of t.flow.steps) {
        restore(step.agentIds, previous.flow.steps.find(s=>s.key===step.key)?.agentIds??[]);
        step.agentIds = step.agentIds.filter(id=>t.sections.some(s=>s.ids.includes(id)));
      }
    }
  }
  return merged;
}
