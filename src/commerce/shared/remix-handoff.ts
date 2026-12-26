import type {DepthReference} from '../server/depth-video-clone-schema';
type Media={sourceAssetId:string|null;references:DepthReference[]};
export type RemixSource=Media&{id:string;revision:number;config:{extraInstruction:string;elementMode?:boolean;remixMethod?:'shots'|'original'}};
export type InitialDepthMedia={videoAssetId?:string;references:DepthReference[];instruction:string;spokenFrom?:Pick<RemixSource,'id'|'revision'>};
export type RemixReturn={id:string;revision:number;videoAssetId?:string;productAssetIds:string[];elements:boolean};
export type RemixHandoff=RemixReturn&{approach?:'shots'|'original'};
export type RemixSession={id:string;referenceVideo?:{assetId:string};references:{id:string}[];originalApproach?:boolean};
export const depthRoute=(id:string,elements:boolean,method?:'shots'|'original')=>'/toolbox/depth-video-clone?'+(elements?'mode=elements&':method?'mode='+method+'&':'')+'session='+encodeURIComponent(id);
export function referenceMedia(s:Media){
  const productAssetIds=s.references.filter(r=>r.slot==='product').map(r=>r.id);
  return {...(s.sourceAssetId?{videoAssetId:s.sourceAssetId}:{}),...(productAssetIds.length?{productAssetIds}:{})};
}
export function depthMedia(s:RemixSource):InitialDepthMedia{
  // The server loads the saved draft. Neither the script nor its approval is a client handoff field.
  return {videoAssetId:s.sourceAssetId||undefined,references:s.references.map(({id,slot})=>({id,slot})),instruction:s.config.extraInstruction,
    spokenFrom:{id:s.id,revision:s.revision}};
}
// Keep owner-verified project IDs in the route. Never put instructions,
// media URLs, reference IDs or billable operations into browser history.
export function linkedReferencePath(s:RemixSource|undefined,project:RemixSession,original:boolean){
  const flags=new URLSearchParams({mode:original?'original':'shots',projectId:project.id});
  // Reopening a previously edited project must not silently attach another video's cast.
  if(s&&(s.sourceAssetId||undefined)===project.referenceVideo?.assetId){
    flags.set('fromDepth',s.id);
    flags.set('fromRevision',String(s.revision));
    flags.set('linkedProject',project.id);
  }
  return '/toolbox/hot-video-remix?'+flags;
}
export function linkedSource(query:URLSearchParams,projectId:string){
  const id=query.get('fromDepth'),revision=Number(query.get('fromRevision'));
  if(!id||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)||query.get('linkedProject')!==projectId||
    query.get('projectId')!==projectId||!Number.isSafeInteger(revision)||revision<1)return;
  return {id,revision};
}
export function returnMedia(input:RemixReturn,source?:RemixSource){
  const sameVideo=!!source&&(source.sourceAssetId||undefined)===input.videoAssetId;
  const sameProducts=sameVideo&&JSON.stringify(referenceMedia(source!).productAssetIds||[])===JSON.stringify(input.productAssetIds);
  if(source&&sameProducts&&!source.config.remixMethod&&!!source.config.elementMode===input.elements)return {existing:depthRoute(source.id,input.elements)};
  // A changed source cannot inherit the old cast. When the product list
  // changes, old @image references could point to another item. Leave the
  // original text intact in its project rather than silently rebinding it.
  const other=sameVideo?source!.references.filter(r=>r.slot!=='product'):[];
  const references:DepthReference[]=[...input.productAssetIds.map(id=>({id,slot:'product' as const})),...other];
  if(new Set(references.map(r=>r.id)).size!==references.length)throw Error('商品与人物、背景重复，请在原项目核对后再切换。');
  if(references.filter(r=>r.slot!=='voice').length>9)throw Error('合并后超过 9 张图片。原项目已保留，请减少商品图。');
  if(source&&sameProducts)return {initial:depthMedia(source),notice:'已带入原工作区的素材和声音设置。请重新核对口播稿、模型和时长。'};
  return {initial:{videoAssetId:input.videoAssetId,references,instruction:''},
    notice:!source?'':!sameVideo?'原片已更换，原人物、背景、声音与口播稿仍留在原工作区。':'商品图已变化，原说明和口播稿保留在原工作区，请核对新图片编号。'};
}
export function historyLabel(title:string,updatedAt:number,id:string){
  const date=new Date(updatedAt);
  const stamp=Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{hour12:false}):'';
  return [title,stamp,id.slice(0,6)].filter(Boolean).join(' · ');
}
