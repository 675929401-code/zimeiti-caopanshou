import {requireIdentity,sameOrigin} from '@/commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '@/commerce/server/main-account-access';
import {json,errorResponse} from '@/commerce/server/http';
import {readAsset,assetBytes} from '@/commerce/server/assets';
import {readProductEvidence,evidenceLimit} from '@/commerce/server/product-evidence';
import {workspaceOwnerKey} from '@/commerce/components/commerce-agent/workspace-storage';

export const runtime='nodejs';
export const maxDuration=300;
const active=new Set<string>();
export async function POST(request:Request){
  let holder='';
  try{
    sameOrigin(request);
    const user=requireIdentity(request);
    await authorizeCurrentCommerceIdentity(user);
    if(request.headers.get('x-commerce-owner-key')!==workspaceOwnerKey(user.id))
      return json({error:'当前账号已变更，请刷新后再核对'},403);
    if(active.has(user.id)||active.size>=2)return json({error:'正在核对资料，请稍后重试'},429);
    const length=Number(request.headers.get('content-length'));
    if(!Number.isSafeInteger(length)||length<=0||length>evidenceLimit+65536)return json({error:'仅支持 48 MB 以内的单份资料'},413);
    holder=user.id;active.add(holder);
    const form=await request.formData(),id=form.get('assetId'),file=form.get('file');
    if([...form.keys()].length!==1)return json({error:'每次请选择一份资料'},400);
    let bytes:Buffer,type:string;
    if(typeof id==='string'&&id){
      const asset=readAsset(id,user.id);
      if(!asset)return json({error:'当前素材已失效，请重新选择'},404);
      if(asset.size>evidenceLimit)return json({error:'请使用 48 MB 以内的单份资料'},413);
      bytes=await assetBytes(asset);type=asset.type;
    }else if(file instanceof File){
      bytes=Buffer.from(await file.arrayBuffer());type=file.type;
    }else return json({error:'请选择自己的图片、视频或录音'},400);
    try{
      const result=await readProductEvidence(bytes,type);
      if(typeof id==='string'&&readAsset(id,user.id)?.sha256!==result.sha256)return json({error:'原素材已更换，请重新核对'},409);
      return json(result);
    }catch(error){
      const message=error instanceof Error?error.message:'';
      return json({error:/^请(选择|使用)/u.test(message)?message:'未能读取这份资料，请更换清晰文件或补录原文'},422);
    }
  }catch(error){return errorResponse(error);}
  finally{if(holder)active.delete(holder);}
}
