import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '../../../../commerce/server/main-account-access';
import {memberCast,readPortrait,importCastSelection,readCastPreview} from '../../../../commerce/server/member-cast';
import {json,errorResponse} from '../../../../commerce/server/http';

export const runtime='nodejs';
export const dynamic='force-dynamic';

function preview(bytes:Buffer,range:string|null){
  const size=bytes.length;
  const headers=new Headers({'Content-Type':'video/mp4','Cache-Control':'private, max-age=600','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'});
  let start=0,end=size-1;
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    start=m[1]?Number(m[1]):Math.max(size-Number(m[2]),0);
    if(m[1]&&m[2])end=Math.min(end,Number(m[2]));
    if(!Number.isSafeInteger(start)||start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  }
  headers.set('Content-Length',String(end-start+1));
  return new Response(new Uint8Array(bytes.subarray(start,end+1)),{headers,status:range?206:200});
}

export async function GET(request:Request){
  try{
    const user=requireIdentity(request);
    const params=new URL(request.url).searchParams;
    if(params.has('voice'))return new Response(null,{status:410});
    if(params.has('preview')){
      await authorizeCurrentCommerceIdentity(user);
      const {bytes,sha256}=await readCastPreview(params.get('preview'));
      if(params.get('v')!==sha256.slice(0,16))return new Response(null,{status:404});
      return preview(bytes,request.headers.get('range'));
    }
    const code=params.get('portrait');
    if(code===null){
      await authorizeCurrentCommerceIdentity(user);
      return json({portraits:memberCast(user.id)});
    }
    const {bytes,portrait}=await readPortrait(code);
    if(params.get('v')!==portrait.sha256.slice(0,16))return new Response(null,{status:404});
    return new Response(new Uint8Array(bytes),{headers:{
      'Content-Type':'image/webp','Cache-Control':'private, max-age=600','X-Content-Type-Options':'nosniff'
    }});
  }catch(e){return errorResponse(e);}
}

export async function POST(request:Request){
  try{
    sameOrigin(request);
    const user=requireIdentity(request);
    await authorizeCurrentCommerceIdentity(user);
    const {code,part,sha256,withVoice,voiceHash}=await request.json();
    if(part!==undefined||typeof withVoice!=='boolean')return json({error:'请重新选择角色'},400);
    return json(await importCastSelection(user.id,code,sha256,withVoice,voiceHash));
  }catch(e){return errorResponse(e);}
}
