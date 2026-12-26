import {IMAGE_SKILLS} from '../components/commerce-agent/catalog';
import {edgeType,type CanvasNodeData} from './canvas-schema';
import {editCanvasMentionText,type CanvasMention,type CanvasMentionDocument} from './canvas-mentions';

type Row={id:string;data:Omit<CanvasNodeData,'mode'>&{mode?:string}};
type Graph={nodes:Row[];edges:{source:string;target:string;data?:{edgeType?:string;role?:string}}[]};
type Media='image'|'video'|'audio';
export type CanvasChoice={sourceNodeId:string;assetId:string|null;slot:string;label:string;kind:Media;name:string;preview?:string};
const numbered=/^(图片|音频|视频)\d+$/u;
const names={image:'图片',video:'视频',audio:'音频'};

// Match the execution order. Image roles take precedence over insertion order,
// with each role retaining its connection order. A future output binds to its
// source node so a later run cannot silently use an older generated file.
export function canvasReferenceOptions(graph:Graph,target:Row){
 const options:CanvasChoice[]=[];
 if(target.data.mode==='input'||!['image','video'].includes(target.data.kind))return options;
 const slots=target.data.kind==='image'?(IMAGE_SKILLS.find(s=>s.id===target.data.skillId)||IMAGE_SKILLS[0]).slots.map(s=>s.id):[];
 const media=new Map(graph.nodes.map(n=>[n.id,n.data]));
 const links=graph.edges.filter(e=>e.target===target.id&&edgeType(e)!=='derived');
 const seen=new Set<string>();
 for(const e of [...links.filter(v=>edgeType(v)!=='instruction'),...links.filter(v=>edgeType(v)==='instruction')]){
  const source=media.get(e.source);
  if(!source||source.kind==='text'||target.data.kind==='image'&&source.kind!=='image')continue;
  const slot=e.data?.role||(source.kind==='audio'?'sound':slots[0]||'reference');
  const input=source.mode==='input';
  for(const assetId of input?source.assetIds||[]:[null]){
   const key=JSON.stringify([assetId,assetId?null:e.source,slot]);
   if(seen.has(key))continue;
   seen.add(key);
   options.push({sourceNodeId:e.source,assetId,slot,kind:source.kind,name:source.label,
    preview:assetId||source.resultAssetIds?.[0],label:''});
  }
 }
 const rank=(slot:string)=>slots.includes(slot)?slots.indexOf(slot):slots.length;
 if(slots.length)options.sort((a,b)=>rank(a.slot)-rank(b.slot));
 const count={image:0,video:0,audio:0};
 for(const option of options)option.label=names[option.kind]+(++count[option.kind]);
 return options;
}
function sameSource(m:CanvasMention,c:CanvasChoice){
 return m.sourceNodeId===c.sourceNodeId&&m.assetId===c.assetId&&m.slot===c.slot;
}
export function insertCanvasReference(prompt:string,doc:CanvasMentionDocument|undefined,at:number,end:number,choice:CanvasChoice){
 if(prompt[at]!=='@'||end<at+1||end>prompt.length)throw Error('请在当前光标位置重新输入 @');
 const token='@'+choice.label,after=prompt.slice(end);
 const gap=/^\d/u.test(after)?' ':'';
 const text=prompt.slice(0,at)+token+gap+after;
 if(text.length>20000)throw Error('创作要求最多 20000 字');
 const original=doc||{version:1 as const,text:prompt,mentions:[]};
 const existing=original.mentions.find(m=>m.status==='resolved'&&sameSource(m,choice));
 const updated=editCanvasMentionText(original,text);
 const mentions=updated.mentions.filter(m=>m.end<=at||m.start>=at+token.length);
 if(mentions.length>=100)throw Error('最多可引用 100 处素材');
 mentions.push({sourceNodeId:choice.sourceNodeId,assetId:choice.assetId,slot:choice.slot,
  label:choice.label,instanceId:existing?.instanceId||crypto.randomUUID(),start:at,end:at+token.length,status:'resolved'});
 return {text,caret:at+token.length+gap.length,document:{...updated,mentions:mentions.sort((a,b)=>a.start-b.start)}};
}

export function reconcileCanvasNumbers(graph:Graph,target:Row,doc:CanvasMentionDocument){
 if(!doc.mentions.some(m=>numbered.test(m.label)))return doc;
 const choices=canvasReferenceOptions(graph,target);
 let text='',cursor=0;
 const mentions=doc.mentions.map(m=>{
  text+=doc.text.slice(cursor,m.start);cursor=m.end;
  const bound=m.status==='resolved'&&m.sourceNodeId&&numbered.test(m.label);
  const item=bound?choices.find(c=>sameSource(m,c)):undefined;
  // When an earlier input disappears, the next input may inherit its old
  // number. Keep the missing token distinct, including in restored drafts.
  const missing=numbered.test(m.label)&&(m.status==='missing'||(bound&&!item));
  const label=missing?m.label.replace(/\d+$/u,'？'):(item?.label||m.label),start=text.length;
  text+='@'+label;
  const shifted={...m,label,start,end:text.length};
  if(missing)return {...shifted,status:'missing' as const,sourceNodeId:null,assetId:null,slot:null};
  return shifted;
 });
 return {...doc,text:text+doc.text.slice(cursor),mentions};
}
export function canvasReferenceIssue(graph:Graph,target:Row){
 const doc=target.data.mention_document;
 const marker=target.data.prompt.match(/@(?:图片|音频|视频)？/u)?.[0];
 if(marker&&(target.data.kind==='image'||target.data.kind==='video'))
  return '上游素材或连接已变化。请删除 '+marker+'，再输入 @ 选择已连接的素材。';
 const numberedMentions=doc?.mentions.filter(m=>numbered.test(m.label))||[];
 if(!numberedMentions.length&&!(target.data.kind==='image'&&/@图片\d+/u.test(target.data.prompt)))return '';
 const choices=canvasReferenceOptions(graph,target);
 if(numberedMentions.some(m=>m.status!=='resolved'||!m.sourceNodeId||!choices.some(c=>sameSource(m,c)&&c.label===m.label)))
  return '上游素材或连接已变化，请删除失效的编号，再输入 @ 重新选择。';
 if(target.data.kind==='image'&&[...target.data.prompt.matchAll(/@图片\d+/gu)].some(t=>!numberedMentions.some(m=>m.start===t.index&&'@'+m.label===t[0])))
  return '请用 @ 菜单选取已连接的图片，核对图片编号。';
 return '';
}
