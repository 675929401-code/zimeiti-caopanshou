import type {UIAsset} from '@/commerce/components/commerce-agent/runtime-ui';

export function selectedAssets(rows:UIAsset[],ids:string[]){
  const chosen=new Set(ids);
  return rows.filter(a=>chosen.has(a.id));
}

/** Pin the exact visible selection while the folder dialog is open. */
export function folderTransfer(ids:string[],visible:{id:string}[],groups:{id:string}[],target:string,name:string){
  const current=new Set(visible.map(a=>a.id));
  if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!current.has(id)))throw Error('所选素材已变化，请关闭后重新选择');
  if(target==='new'){
    const clean=name.trim();
    if(!clean||clean.length>60)throw Error('文件夹名称需要 1 到 60 个字符');
    return {url:'/api/commerce/v1/asset-groups',body:{assetIds:ids,name:clean,kind:'普通'}};
  }
  if(!groups.some(g=>g.id===target))throw Error('请选择目标文件夹');
  return {url:'/api/commerce/v1/asset-groups/'+encodeURIComponent(target)+'/attach-assets',body:{assetIds:ids}};
}

export function archiveEntry(index:number,name:string){
  const base=name.replace(/[\\/:*?"<>|\u0000-\u001F]/g,'_').trim().replace(/[. ]+$/,'')||'素材';
  return String(index+1).padStart(3,'0')+'-'+base;
}

export async function downloadSelection(items:UIAsset[],signal:AbortSignal){
  const entries:Record<string,Uint8Array>={};
  let remaining=160*1024*1024;
  if(!items.length)throw Error('请先选择素材');
  const limit='已选文件超过 160 MB，请分批下载';
  if(items.reduce((sum,a)=>sum+(a.size||0),0)>remaining)throw Error(limit);
  for(const [i,item] of items.entries()){
    const res=await fetch('/api/commerce/assets/'+encodeURIComponent(item.id)+'?download=1',{signal,cache:'no-store',redirect:'error'});
    if(!res.ok||/^(text\/html|application\/json)/i.test(res.headers.get('content-type')||''))throw Error('无法读取「'+item.name+'」，请重新选择');
    if(Number(res.headers.get('content-length'))>remaining)throw Error(limit);
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(!bytes.length)throw Error('「'+item.name+'」文件为空');
    if((remaining-=bytes.length)<0)throw Error(limit);
    entries[archiveEntry(i,item.name)]=bytes;
  }
  const {zipSync}=await import('fflate');
  signal.throwIfAborted();
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([new Uint8Array(zipSync(entries,{level:0}))],{type:'application/zip'}));
  link.href=url;link.download='我的资产.zip';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
