// Both the private library and the revocable canvas share verify ownership and
// file integrity before entering this function. Never cache file bytes here.
type Delivery={bytes:Buffer;name:string;type:string};
const suffixes:Record<string,string[]>={
 'image/jpeg':['jpg','jpeg'],'image/png':['png'],'image/webp':['webp'],
 'video/mp4':['mp4','m4v'],'video/quicktime':['mov'],'video/webm':['webm'],'video/x-matroska':['mkv'],
 'audio/mpeg':['mp3'],'audio/mp4':['m4a'],'audio/webm':['webm'],'audio/wav':['wav'],'audio/x-wav':['wav'],'audio/ogg':['ogg','oga'],
 'application/pdf':['pdf'],'application/json':['json'],'text/plain':['txt'],'text/markdown':['md','markdown'],
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':['docx'],
 'application/vnd.openxmlformats-officedocument.presentationml.presentation':['pptx'],
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['xlsx']
};

function attachment(name:string,type:string){
 // A library rename can omit the extension. Keep the display label untouched
 // and make the downloaded file usable in desktop media players.
 const safe=Buffer.from(name,'utf8').toString('utf8').replace(/[\\/:*?"<>|\p{Cc}]/gu,'_').trim().replace(/[. ]+$/u,'')||'带货作品';
 const allowed=suffixes[type];
 const filename=allowed&&!allowed.some(ext=>safe.toLowerCase().endsWith('.'+ext))?safe+'.'+allowed[0]:safe;
 const encoded=encodeURIComponent(filename).replace(/['()*]/gu,ch=>'%'+ch.charCodeAt(0).toString(16).toUpperCase());
 return "attachment; filename*=UTF-8''"+encoded;
}

function singleRange(raw:string,size:number){
 const parts=/^bytes=(\d*)-(\d*)$/i.exec(raw.trim());
 if(!parts||!parts[1]&&!parts[2])return;
 const first=Number(parts[1]),last=Number(parts[2]);
 if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last))return;
 const start=parts[1]?first:Math.max(0,size-last);
 const end=parts[1]&&parts[2]?Math.min(last,size-1):size-1;
 if(start>end||start>=size)return;
 return {start,end};
}

export function assetDelivery(request:Request,{bytes,type,name}:Delivery,policy:Record<string,string>){
 const headers:Record<string,string>={...policy,'Content-Type':type,'Accept-Ranges':'bytes',
   'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"};
 const raw=request.headers.get('range');
 const slice=raw===null?{start:0,end:bytes.length-1}:singleRange(raw,bytes.length);
 if(!slice)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+bytes.length,'Content-Length':'0'}});
 const {start,end}=slice;
 if(new URL(request.url).searchParams.has('download'))headers['Content-Disposition']=attachment(name,type);
 if(raw!==null)headers['Content-Range']='bytes '+start+'-'+end+'/'+bytes.length;
 headers['Content-Length']=String(end-start+1);
 // Yield views on demand instead of copying the entire verified video into
 // another Uint8Array for each concurrent seek. HEAD always sends no body.
 let offset=start;
 const body=request.method==='HEAD'?null:new ReadableStream<Uint8Array>({
   pull(controller){
     const next=Math.min(offset+256*1024,end+1);
     controller.enqueue(bytes.subarray(offset,next));
     offset=next;
     if(offset>end)controller.close();
   }
 });
 return new Response(body,{status:raw===null?200:206,headers});
}
