import type {HumanAsset} from './client-state';

type Upload=(file:File,slot:'person'|'audio',requestId:string)=>Promise<HumanAsset|undefined>;
const assetIdPattern=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
const historyKey='commerceLipSourceV1';
export type LipSourceSelection={userId:string;videoId:string;audioId:string};

export function readLipSelection(state:unknown,userId:string):LipSourceSelection|null{
  if(!state||typeof state!=='object'||!userId)return null;
  const saved=(state as Record<string,unknown>)[historyKey] as LipSourceSelection|undefined;
  if(!saved||saved.userId!==userId||typeof saved.videoId!=='string'||!assetIdPattern.test(saved.videoId)||
     typeof saved.audioId!=='string'||(saved.audioId&&(!assetIdPattern.test(saved.audioId)||saved.audioId===saved.videoId)))return null;
  return {userId,videoId:saved.videoId,audioId:saved.audioId};
}

// Limit the selection to this browser history entry. Signed URLs and credentials
// are never copied into history, and Next's own routing state is preserved.
export function replaceLipSelection(selection:LipSourceSelection|null,browser:Pick<Window,'location'|'history'>=window){
  const url=new URL(browser.location.href);
  const state={...browser.history.state};
  if(!selection&&!(historyKey in state)&&!url.searchParams.has('lipSource'))return;
  if(selection)state[historyKey]={userId:selection.userId,videoId:selection.videoId,audioId:selection.audioId};
  else delete state[historyKey];
  url.searchParams.delete('lipSource');
  browser.history.replaceState(state,'',url.href);
}

export async function restoreCommerceLipSource(
  saved:LipSourceSelection,userId:string,token:string,signal:AbortSignal,fetcher:typeof fetch=fetch,
){
  const selection=readLipSelection({[historyKey]:saved},userId);
  if(!token||!selection)throw Error('当前账号无法恢复这组素材。');
  const query=new URLSearchParams({id:selection.videoId});
  if(selection.audioId)query.append('id',selection.audioId);
  const response=await fetcher('/api/digital-human/assets?'+query,{
    method:'GET',headers:{Authorization:'Bearer '+token},credentials:'same-origin',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(30_000)]),
  });
  if(!response.ok)throw Error('无法恢复原素材，请核对登录账号或从复刻成片重新打开。');
  const {assets}=await response.json() as {assets:HumanAsset[]};
  signal.throwIfAborted();
  const restore=(id:string,category:'video'|'audio')=>{
    const item=Array.isArray(assets)?assets.find(asset=>asset?.id===id):undefined;
    if(item?.category!==category||!item.url||!Number.isFinite(item.duration)||item.duration<=0||!Number.isSafeInteger(item.size)||item.size<=0){
      throw Error('原素材已失效，请从复刻成片重新打开。');
    }
    return item;
  };
  return {person:restore(selection.videoId,'video'),audio:selection.audioId?restore(selection.audioId,'audio'):null};
}

// This policy only affects video retalking inside Commerce. Independent
// digital-human projects and photo-to-video retain their existing catalog.
export function lipCatalog<T extends {capabilities:Record<string,unknown>}>(models:T[],commerce:boolean){
  return commerce?models.filter(model=>model.capabilities.requiresSourceVideo!==true||model.capabilities.billingUnit==='output_second'):models;
}

export async function importCommerceLipSource(
  assetId:string, token:string, signal:AbortSignal, upload:Upload, fetcher:typeof fetch=fetch,
){
  if(!token||!assetIdPattern.test(assetId)){
    throw Error('请从复刻任务的已完成成片打开视频改口型。');
  }
  const response=await fetcher('/api/commerce/digital-human-lip-source?assetId='+encodeURIComponent(assetId),{
    method:'POST',headers:{Authorization:'Bearer '+token},credentials:'same-origin',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(90_000)]),
  });
  if(!response.ok){
    if(response.status===401||response.status===403)throw Error('登录状态已变化，请从当前账号的复刻任务重新打开。');
    const body=await response.json().catch(()=>null);
    throw Error(typeof body?.error==='string'?body.error:'暂时无法读取成片，请稍后重试。');
  }
  const form=await response.formData();
  const video=form.get('video'),voice=form.get('audio'),hash=form.get('sha256');
  if(!(video instanceof File)||video.type!=='video/mp4'||!video.size||typeof hash!=='string'||!/^[a-f0-9]{64}$/u.test(hash)){
    throw Error('复刻成片读回失败，请重试。');
  }
  if(voice!==null&&(!(voice instanceof File)||voice.type!=='audio/wav'||!voice.size))throw Error('原声音频读回失败，请重试。');
  const stableId='commerce-lip-v1-'+assetId+'-'+hash.slice(0,24);
  signal.throwIfAborted();
  const person=await upload(video,'person',stableId+'-video');
  signal.throwIfAborted();
  if(person?.category!=='video')throw Error('视频素材未导入，请重试。');
  const audio=voice?await upload(voice,'audio',stableId+'-audio'):null;
  signal.throwIfAborted();
  if(voice && audio?.category!=='audio')throw Error('原声未导入，请重试。');
  return {person,audio:audio||null};
}
