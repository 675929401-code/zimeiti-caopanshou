import {createHash} from 'node:crypto';
import {db, get, put, transaction} from './store';
import {readAsset} from './assets';

export type CaptionInput={
  assetId:string; srt:string; highlight:string; language:string; target:string; bilingual:boolean;
};
type CaptionVersion=CaptionInput&{id:string;name:string;sourceHash?:string;savedAt:number};
const bucket='member-caption-versions';
const idFormat=/^[0-9a-f]{64}$/;
function media(owner:string,id:string){
  const asset=id?readAsset(id,owner):undefined;
  return asset&&/^(video|audio)\//.test(asset.type)?asset:undefined;
}

// Save unfinished edits too. Strict timecode validation belongs to subtitle export.
export function saveCaptions(owner:string,input:CaptionInput){
  if(!input||typeof input.assetId!=='string'||input.assetId.length>80||
    typeof input.srt!=='string'||!input.srt.trim()||input.srt.length>500000||
    typeof input.highlight!=='string'||input.highlight.length>80||typeof input.bilingual!=='boolean'||
    !['auto','zh','en','th','vi'].includes(input.language)||!['中文','英文','泰语','越南语'].includes(input.target)){
    throw Error('请检查字幕内容、语言和高亮词，字幕最多 50 万个字符');
  }
  const {assetId,srt,highlight,language,target,bilingual}=input;
  return transaction(()=>{
    const source=media(owner,assetId);
    if(assetId&&!source)throw Error('当前音视频已不可用，请重新选择或仅保存字幕文本');
    const data={assetId,srt,highlight,language,target,bilingual,sourceHash:source?.sha256};
    const id=createHash('sha256').update(JSON.stringify([owner,data])).digest('hex');
    const previous=get<CaptionVersion>(bucket,id,owner);
    if(previous)return {id,savedAt:previous.savedAt};
    const savedAt=Date.now();
    const name=(source?.name||srt.split(/\r?\n/).find(t=>t.trim()&&!/^\d+$/.test(t.trim())&&!t.includes('-->'))||'字幕').slice(0,80);
    put(bucket,id,owner,{...data,id,name,savedAt});
    return {id,savedAt};
  });
}

export function captionVersions(owner:string,assetId:string){
  if(assetId&&!media(owner,assetId))throw Error('当前音视频不可用');
  const filter=assetId?" AND json_extract(value,'$.assetId')=?":"";
  // Avoid loading up to 500 complete transcripts just to populate the selector.
  return db().prepare(`SELECT id,updated AS savedAt,json_extract(value,'$.name') AS name,
    substr(json_extract(value,'$.srt'),1,100) AS sample FROM records
    WHERE bucket=? AND owner=?${filter} ORDER BY updated DESC,id DESC LIMIT 50`)
    .all(bucket,owner,...(assetId?[assetId]:[])).map(row=>({
      id:String(row.id),savedAt:Number(row.savedAt),name:String(row.name),
      sample:String(row.sample).split(/\r?\n/).find(t=>t.trim()&&!/^\d+$/.test(t.trim())&&!t.includes('-->'))?.slice(0,24)||''
    }));
}

export function restoreCaptions(owner:string,id:string,assetId:string){
  const saved=idFormat.test(id)?get<CaptionVersion>(bucket,id,owner):undefined;
  if(!saved||(assetId&&assetId!==saved.assetId))throw Error('当前账号或成片没有这份字幕草稿');
  const source=media(owner,saved.assetId);
  const missing=!!saved.assetId&&(!source||source.sha256!==saved.sourceHash);
  if(assetId&&missing)throw Error('成片已变更，请从智能字幕单独找回字幕文字');
  const {srt,highlight,language,target,bilingual}=saved;
  return {id,missing,name:saved.name,draft:{srt,highlight,language,target,bilingual,assetId:missing?'':saved.assetId}};
}
