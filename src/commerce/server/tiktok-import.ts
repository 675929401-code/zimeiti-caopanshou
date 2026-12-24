import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {safeFetch,type SafeFetchOptions} from '@/lib/safe-fetch';
import {validateUploadBuffer} from '@/lib/file-upload-security';
import {runtimeDir} from './store';
import {readIdempotentAsset,publicAsset,storeAsset,assertAssetIntegrity} from './assets';
import {runFFmpeg} from './media-tools';

const limit=120*1024*1024;
const pageHosts=new Set(['www.tiktok.com','tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com']);
const mediaHosts=/(^|\.)(tiktokcdn\.com|tiktokv\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com)$/i;
const workId=(url:URL)=>url.pathname.match(/^\/(?:@[^/]+\/video|v)\/(\d{15,23})(?:\.html)?\/?$/u)?.[1];
const mediaLink=(url:URL)=>mediaHosts.test(url.hostname)||url.hostname==='www.tiktok.com'&&/^\/aweme\/v1\/play\//u.test(url.pathname);
function checked(value:string) {
 let url:URL;
 try{url=new URL(value);}catch{throw Error('请输入完整的 TikTok 链接');}
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||value.length>6500)
  throw Error('请使用 HTTPS 公开作品链接');
 return url;
}
export function publicTikTokLink(input:string){
 const links=input.match(/https:\/\/[^\s，。；、<>"]+/gu)||[];
 if(links.length!==1)throw Error('每次请提供一条 TikTok 作品链接。');
 const url=checked(links[0]);
 if(mediaLink(url))return url;
 if(!pageHosts.has(url.hostname)||!(workId(url)||
    (['vm.tiktok.com','vt.tiktok.com'].includes(url.hostname)&&/^\/[a-z0-9_-]{5,64}\/?$/i.test(url.pathname))||
    /^\/t\/[a-z0-9_-]{5,64}\/?$/i.test(url.pathname)))throw Error('请选择 TikTok 作品页或分享短链。');
 return url;
}

export function publicVideoDownload(html:string,id:string){
 // Only accept an explicit public download for this work. Do not turn
 // preview/playback links or other entries on the page into downloads.
 const embedded=html.match(/<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/iu)?.[1];
 if(embedded){
  let parsed;
  try{parsed=JSON.parse(embedded);}catch{throw Error('无法识别此页面的公开作品信息。');}
  const item=parsed?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
  if(String(item?.id)!==id||item?.privateItem||item?.secret||item?.video?.downloadAddr===undefined||
     item?.itemControl?.canDownload===false||item?.video?.downloadAddr?.length===0)
    throw Error('作品没有开放下载，请上传有权使用的原片。');
  const raw=item.video.downloadAddr;
  const target=checked(typeof raw==='string'?raw:raw?.UrlList?.[0]||'');
  if(mediaLink(target))return target;
 }
 throw Error('该作品没有可用的公开下载地址，请上传有权使用的原片。');
}

type ReadPublic=(url:string,options:SafeFetchOptions)=>Promise<{url:string;buffer:Buffer;status:number;headers:Headers}>;
export async function importTikTok(owner:string,link:string,read:ReadPublic=safeFetch){
 const from=publicTikTokLink(link);
 const transport={networkPolicy:'system-dns-pinned' as const,allowedPorts:[443],maxRedirects:4};
 let id=workId(from),address=from;
 if(!mediaLink(from)){
  const page=await read(from.href,{...transport,timeoutMs:12000,maxBytes:6*1024*1024,allowedContentTypes:['text/html','application/xhtml+xml']});
  const final=checked(page.url);
  if(!pageHosts.has(final.hostname)||!workId(final)||id&&id!==workId(final))
    throw Error('分享链接没有指向原作品，请使用完整公开链接。');
  id=workId(final)!;
  address=publicVideoDownload(page.buffer.toString('utf8'),id);
 }
 const data=await read(address.href,{...transport,timeoutMs:50000,maxBytes:limit,allowedContentTypes:['video/mp4','application/mp4','application/octet-stream']});
 const size=data.headers.get('content-length');
 if(data.status!==200||!mediaLink(checked(data.url))||!data.buffer.length||data.buffer.length>limit||
    data.headers.has('content-range')||(size!==null&&Number(size)!==data.buffer.length)||
    validateUploadBuffer(data.buffer,'video/mp4').contentType!=='video/mp4')throw Error('未获取完整 MP4，请上传原片。');
 const hash=createHash('sha256').update(data.buffer).digest('hex');
 const key='commerce-tiktok/v1/'+hash;
 const prior=readIdempotentAsset(owner,key);
 if(prior){await assertAssetIntegrity(prior);return publicAsset(prior);}
 const directory=await fs.mkdtemp(path.join(runtimeDir(),'public-video-'));
 try{
  const file=path.join(directory,'input.mp4');
  await fs.writeFile(file,data.buffer);
  const info=await runFFmpeg(['-hide_banner','-nostdin','-v','info','-xerror','-protocol_whitelist','file,pipe','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2',
   '-threads','2','-i',file,'-map','0:v:0','-map','0:a?','-f','null','-'],75000);
  if(!/\bframe=\s*[1-9]\d*/u.test(info))throw Error('视频没有可读取的画面。');
 } finally {await fs.rm(directory,{recursive:true,force:true});}
 const stored=await storeAsset(owner,data.buffer,'video/mp4','TikTok-'+(id||hash.slice(0,12))+'.mp4','upload',undefined,undefined,key);
 return publicAsset(stored);
}
