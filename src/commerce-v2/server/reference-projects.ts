import {createHash} from 'node:crypto';
import {get,put,list,transaction} from '../../commerce/server/store';
import {readAssist,type AssistSession} from '../../commerce/server/prompt-assist';
import {editReferenceAssist,referenceProductImages} from '../../commerce/server/prompt-assist-reference';
import {videoConstraints} from '../../commerce/shared/product-direction';
import {defaultAssistConfig} from '../../commerce/server/prompt-assist-schema';

function untouched(s:AssistSession|undefined){
  return !!s?.referenceFirst&&s.revision===1&&!s.referenceVideo&&!s.references.length&&
   !s.config.extraInstruction?.trim()&&!s.preparation&&!s.breakdownJobId&&!s.activeStage&&!s.history.length;
}

export function openReferenceProject(owner:string, projectId?:string, newRequestId?:string, approach:'shots'|'original'='shots', initialInstruction?:unknown, initialMedia?:{videoAssetId?:string;productAssetIds?:string[]},reuseBlankId?:unknown) {
 if(!['shots','original'].includes(approach))throw Error('复刻方式无效');
 if(projectId!==undefined&&(typeof projectId!=='string'||!/^[a-f0-9]{64}$/.test(projectId)))throw Error('项目编号无效');
 if(newRequestId!==undefined&&(typeof newRequestId!=='string'||!/^[a-f0-9-]{36}$/.test(newRequestId)))throw Error('新建请求编号无效');
 if(projectId&&newRequestId)throw Error('请选择一个项目操作');
 if(initialInstruction!==undefined&&(!newRequestId||typeof initialInstruction!=='string'||initialInstruction.length>4000))throw Error('初始创作要求仅可在新建项目时设置，最多 4000 字');
 if(initialMedia!==undefined){
  if(!newRequestId||!initialMedia||typeof initialMedia!=='object'||Array.isArray(initialMedia))throw Error('初始素材仅可在新建项目时设置');
  if(initialMedia.videoAssetId!==undefined&&(typeof initialMedia.videoAssetId!=='string'||!initialMedia.videoAssetId.trim()))throw Error('请选择一条参考原片');
  if(Object.keys(initialMedia).some(key=>!['videoAssetId','productAssetIds'].includes(key)))throw Error('不支持的参考素材类型');
 }
 const extraInstruction=typeof initialInstruction==='string'?initialInstruction.trim():'';
 return transaction(()=>{
  const initial=createHash('sha256').update('reference-project/v1/'+owner+(approach==='original'?'/original':'')).digest('hex');
  const id=newRequestId?createHash('sha256').update(owner+'/'+newRequestId).digest('hex'):projectId||get<{id:string}>('reference-project-current',initial,owner)?.id||initial;
  const existing=get<AssistSession>('prompt-assists',id,owner);
  // A passive revisit may reuse only a pristine draft seen in this tab.
  // A request with source material or an explicit new project stays separate.
  if(!existing&&!projectId&&newRequestId&&initialMedia===undefined&&initialInstruction===undefined&&
     typeof reuseBlankId==='string'&&/^[a-f0-9]{64}$/.test(reuseBlankId)){
    const blank=get<AssistSession>('prompt-assists',reuseBlankId,owner);
    if(blank&&untouched(blank)&&!!blank.originalApproach===(approach==='original')){
      put('reference-project-current',initial,owner,{id:blank.id});
      return blank;
    }
  }
  if(projectId&&!existing?.referenceFirst)throw Error('当前账号不可读取该项目');
  if(!existing||!!existing.originalApproach===(approach==='original'))put('reference-project-current',initial,owner,{id});
  if(existing)return readAssist(owner,id);
  const now=Date.now();
  put('reference-project-index',id,owner,{id,createdAt:now});
  const project:AssistSession={id,owner,contextId:id,fingerprint:id,revision:1,createdAt:now,updatedAt:now,references:[],videoSettings:{duration:15,resolution:'720p',aspectRatio:'9:16',generateAudio:!videoConstraints(extraInstruction).silent},analysisEdited:false,config:{...defaultAssistConfig,extraInstruction},history:[],referenceFirst:true,...(approach==='original'?{originalApproach:true}:{}),generationMode:'reference'};
  // Bind the source and product to the same project, without starting paid analysis.
  if(initialMedia?.videoAssetId)editReferenceAssist(project,{referenceVideoAssetId:initialMedia.videoAssetId});
  if(initialMedia?.productAssetIds!==undefined)project.references=referenceProductImages(owner,initialMedia.productAssetIds);
  put('prompt-assists',id,owner,project);
  return project;
 });
}
export function referenceProjects(owner:string) {
 return list<{id:string;createdAt:number}>('reference-project-index',owner).map(row=>{
  const s=get<AssistSession>('prompt-assists',row.id,owner);
  // Report only the current owner's source and progress. Browsing projects
  // must not trigger a provider status query for each one.
  return {id:row.id,untouched:untouched(s),sourceAssetId:s?.referenceVideo?.assetId,breakdownJobId:s?.breakdownJobId,
    activeStage:s?.activeStage,preparationStatus:s?.preparation?.status,originalApproach:!!s?.originalApproach,
    title:s?.referenceVideo?.fileName||s?.config.extraInstruction?.slice(0,28)||(s?.references.length?'商品图 · '+s.references.length+' 张':'未选原片'),createdAt:row.createdAt};
 });
}
