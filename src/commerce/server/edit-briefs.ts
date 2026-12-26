import {isMemberConversationId} from '../shared/member-conversation';
import {get,list,put,transaction} from './store';
import {publicAsset,readAsset} from './assets';
import {remixCutLimit,type RemixCut} from '../shared/remix-cut-list';

export type MixSettings={
 targetDuration:number;aspectRatio:'9:16'|'16:9'|'1:1';preserveSourceAudio:boolean;bgmVolume:number;
 clipMode:'automatic'|'manual';clipDrafts:RemixCut[];
};
export type EditBrief={
 id:string;thread?:string;kind:'mix'|'clips'|'replace';note:string;sources:string[];music?:string;settings?:MixSettings;
};
type Saved=EditBrief&{savedAt:number};
const bucket='commerce-edit-briefs';
function key(owner:string,id:string){
 if(typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))throw Error('剪辑草稿编号无效');
 return owner+':'+id;
}
function asset(owner:string,id:string,kind:'video'|'audio'){
 const value=typeof id==='string'&&id.length<81&&readAsset(id,owner);
 if(!value||!value.type.startsWith(kind+'/'))throw Error(kind==='video'?'视频不存在或当前账号无法读取，请重新选择':'配乐已不可用，请重新选择音频');
 return publicAsset(value);
}
function cleanSettings(s:MixSettings,ids:string[]):MixSettings{
 const {targetDuration,aspectRatio,preserveSourceAudio,bgmVolume,clipMode,clipDrafts}=s;
 if(!Number.isFinite(targetDuration)||targetDuration<2||targetDuration>60||!['9:16','16:9','1:1'].includes(aspectRatio)||
    !Number.isFinite(bgmVolume)||bgmVolume<0||bgmVolume>1||typeof preserveSourceAudio!=='boolean'||
    !['manual','automatic'].includes(clipMode)||!Array.isArray(clipDrafts)||clipDrafts.length>remixCutLimit)throw Error('请核对混剪设置');
 return {targetDuration,aspectRatio,preserveSourceAudio,bgmVolume,clipMode,clipDrafts:clipDrafts.map(c=>{
  if(!c||!ids.includes(c.assetId)||[c.start,c.duration].some(n=>typeof n!=='string'||n.length>24||(n!==''&&(!Number.isFinite(Number(n))||Number(n)<0))))throw Error('请核对混剪片段的素材和时间');
  return {assetId:c.assetId,start:c.start,duration:c.duration};
 })};
}
export function saveEditBrief(owner:string,input:EditBrief){
 if(!input||!['mix','clips','replace'].includes(input.kind)||typeof input.note!=='string'||input.note.length>(input.kind==='replace'?600:12000))throw Error('请检查剪辑要求和工作区');
 const {id,kind,note,sources,music}=input;
 const storageKey=key(owner,id),mix=kind==='mix';
 if(!Array.isArray(sources)||sources.length>(mix?3:1)||new Set(sources).size!==sources.length||(!mix&&(music||input.settings)))throw Error('请核对工作区支持的素材数量与类型');
 if(input.thread!==undefined&&!isMemberConversationId(input.thread))throw Error('原对话编号无效');
 const clean:EditBrief={id,kind,note,sources,...(input.thread?{thread:input.thread}:{}),...(music?{music}:{}),...(input.settings?{settings:cleanSettings(input.settings,sources)}:{})};
 return transaction(()=>{
  sources.forEach(v=>asset(owner,v,'video'));
  if(music)asset(owner,music,'audio');
  const previous=get<Saved>(bucket,storageKey,owner);
  if(previous){
   if(JSON.stringify({...clean,savedAt:previous.savedAt})!==JSON.stringify(previous))throw Error('原草稿已保存，请另存新版本');
   return previous;
  }
  const saved={...clean,savedAt:Date.now()};
  put(bucket,storageKey,owner,saved);
  return saved;
 });
}
export function readEditBrief(owner:string,id:string){
 const value=get<Saved>(bucket,key(owner,id),owner);
 if(!value)throw Error('当前账号无法读取这份剪辑草稿');
 return {...value,assets:value.sources.map(v=>asset(owner,v,'video')),bgm:value.music?asset(owner,value.music,'audio'):undefined};
}
export function recentMixBriefs(owner:string){
 return list<Saved>(bucket,owner).filter(v=>v.kind==='mix').slice(0,30).map(v=>({
  id:v.id,savedAt:v.savedAt,count:v.sources.length,title:v.note.slice(0,36)||readAsset(v.sources[0]||'',owner)?.name||'混剪草稿'
 }));
}
