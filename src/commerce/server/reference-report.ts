import {createHash} from 'node:crypto';
import {get} from './store';
import {publicAsset,readAsset,storeAsset,WORD_DOCUMENT_TYPE} from './assets';
import {readCreativeReportFrames} from './creative-video-evidence';
import {referenceDocument} from './reference-document';
import {readAssist,type AssistSession} from './prompt-assist';

export async function exportReferenceReport(owner:string,id:string,revision:number){
 if(!id||typeof id!=='string'||!Number.isSafeInteger(revision))throw Error('请重新打开参考项目');
 const session=readAssist(owner,id);
 const evidence=session.preparation?.evidence;
 if(session.revision!==revision||session.activeJobId)throw Error('项目已更新或仍在生成，请刷新后再导出');
 if(!evidence||session.preparation?.status!=='succeeded'||session.referenceVideo?.assetId!==evidence.assetId||
    session.referenceVideo.sha256!==evidence.sha256)throw Error('请先读取当前参考视频');
 const report=await readCreativeReportFrames(owner,evidence.id);
 const source=report.manifest.source;
 if(source.assetId!==evidence.assetId||source.sha256!==evidence.sha256)throw Error('参考画面与当前原片不一致');
 const bytes=referenceDocument({...report,analysis:session.breakdown,copy:session.confirmedCopy||'',scan:evidence.transitionScan});
 const name=source.name.replace(/\.[^.]+$/,'').slice(0,94)+(session.breakdown?'-视频拆解报告.docx':'-原片画面与时间轴.docx');
 const key='member-documents/'+createHash('sha256').update(bytes).digest('hex');
 const current=()=>{
  const active=get<AssistSession>('prompt-assists',id,owner);
  return active?.revision===revision&&active.preparation?.evidence?.id===evidence.id&&
    active.referenceVideo?.assetId===source.assetId&&readAsset(source.assetId,owner)?.sha256===source.sha256;
 };
 if(!current())throw Error('参考项目已更改，请刷新后重新导出');
 return publicAsset(await storeAsset(owner,bytes,WORD_DOCUMENT_TYPE,name,'generated',undefined,undefined,key,current));
}
