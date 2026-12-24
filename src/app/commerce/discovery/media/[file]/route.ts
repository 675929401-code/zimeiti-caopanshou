import {discoveryMedia,DiscoveryError} from '../../../../../commerce/server/discovery';
import {parseSingleByteRange} from '../../../../../lib/http-byte-range';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{file:string}>}){
 try{
  const {file}=await params;
  const {bytes,mimeType,bytesLength,sha256}=await discoveryMedia(file,new URL(request.url).searchParams.get('preview')==='480-v1');
  const etag=`"${sha256}"`;
  const headers=new Headers({'Content-Type':mimeType,'Content-Length':String(bytesLength),'ETag':etag,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'});
  // MP4 indexes may be at the end of the file. Slice only the verified local bytes.
  if(mimeType.startsWith('video/')||mimeType.startsWith('audio/')){
   headers.set('Accept-Ranges','bytes');
   const validator=request.headers.get('if-range');
   const range=parseSingleByteRange(validator===null||validator===etag?request.headers.get('range'):null,bytesLength);
   if(range==='invalid')return new Response(null,{status:416,headers:{'Accept-Ranges':'bytes','Content-Range':'bytes */'+bytesLength,'Cache-Control':'no-store'}});
   if(range){
    headers.set('Content-Range',`bytes ${range.start}-${range.end}/${bytesLength}`);
    headers.set('Content-Length',String(range.end-range.start+1));
    return new Response(new Uint8Array(bytes.subarray(range.start,range.end+1)),{status:206,headers});
   }
  }
  return new Response(new Uint8Array(bytes),{headers});
 }catch(error){
  if(error instanceof DiscoveryError)return Response.json({error:error.message,code:error.code},{status:error.status});
  return Response.json({error:'案例媒体读取失败',code:'DISCOVERY_MEDIA_FAILED'},{status:500});
 }
}
