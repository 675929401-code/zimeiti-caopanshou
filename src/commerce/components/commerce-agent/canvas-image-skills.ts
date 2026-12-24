import {IMAGE_SKILLS} from './catalog';
import type {CanvasEdit} from '../../shared/canvas-history';
import {edgeType} from '../../shared/canvas-schema';

const sections:[string,string[]][]=[
 ['人物',['face-turnaround','character-sheet','change-face','face-fusion']],
 ['商品',['change-cloth','product-use','white-background','clothing-redesign']],
 ['分镜故事版',['script-storyboard','storyboard-replace','video-first-frame']],
 ['场景',['background-change']],
 ['增强',['portrait-realism','product-consistency','image-refine']],
];
const ordered=new Set(sections.flatMap(([,ids])=>ids));
export const generalCanvasSkills=IMAGE_SKILLS.filter(skill=>!ordered.has(skill.id));
export const groupedCanvasSkills=sections.map(([title,ids])=>({
 title,skills:ids.flatMap(id=>IMAGE_SKILLS.find(item=>item.id===id)||[])
}));

// Only a single possible role is unambiguous. Never infer which person
// supplies a face, or which input is a replacement rather than a grid.
export function changeCanvasImageSkill(graph:CanvasEdit,target:string,skillId:string):CanvasEdit{
 const skill=IMAGE_SKILLS.find(item=>item.id===skillId);
 const active=graph.nodes.find(n=>n.id===target);
 if(!active||active.data.kind!=='image'||!skill||(active.data.skillId||'default')===skillId)return graph;
 const roles=skill.slots.filter(s=>s.kinds.includes('image'));
 const sources=new Set(graph.nodes.filter(n=>n.data.kind==='image').map(n=>n.id));
 const incoming=graph.edges.filter(e=>e.target===target&&edgeType(e)==='reference'&&sources.has(e.source));
 const connected=new Set(incoming.map(e=>e.source));
 const single=roles.length===1?roles[0].id:undefined;
 const edges=single?graph.edges.map(e=>incoming.includes(e)?{...e,data:{...e.data,role:single}}:e):graph.edges;
 const doc=active.data.mention_document;
 const mentions=single&&doc?{...doc,mentions:doc.mentions.map(m=>
   m.status==='resolved'&&m.sourceNodeId&&connected.has(m.sourceNodeId)&&/^图片\d+$/u.test(m.label)?{...m,slot:single}:m
 )}:doc;
 return {...graph,edges,nodes:graph.nodes.map(n=>n===active?
  {...n,data:{...n.data,skillId,modelId:undefined,mention_document:mentions}}:n)};
}
