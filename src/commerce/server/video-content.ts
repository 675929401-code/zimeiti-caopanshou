import { readGaoruiVideoProviderResult } from '@/lib/video-provider-result';

type ContentOrder = {
  kind:string; modelId:string; modelConfigHash:string; status:string; dispatchPhase:string;
  result?:Record<string,unknown>;
  providerAttestation?:{taskId?:string|null;internal:string;endpointHost:string;configHash:string;submitted:string};
};
type ContentRequest = { kind:string; modelId:string; modelConfigHash:string; taskId:string };
type ContentModel = { id:unknown; model_name:unknown; endpoint:string; configHash:string; protocol:string };

export function isProtectedVideoResult(url:string,taskId?:string) {
  return typeof taskId==='string' && /^task_[a-z0-9]{32}$/iu.test(taskId)
    && url==='https://n.lconai.com/v1/videos/'+taskId+'/content';
}

// Next can deliver the local response as chunked transfer. Count the decoded
// stream and compare against the size attested by the gateway when present.
export async function readVideoContentBody(response:Response){
  const limit=150*1024*1024;
  const size=response.headers.get('x-commerce-media-bytes')??(response.headers.has('content-encoding')?null:response.headers.get('content-length'));
  if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='video/mp4'||!response.body||
    size!==null&&(!Number.isSafeInteger(Number(size))||Number(size)<1||Number(size)>limit)){
    await response.body?.cancel();
    throw Error('成片已生成，原单暂未能保存，请重试保存。无需重新生成。');
  }
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let total=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      total+=part.value.byteLength;
      if(total>limit||size!==null&&total>Number(size))throw Error('成片大小异常');
      chunks.push(part.value);
    }
    if(!total||size!==null&&total!==Number(size))throw Error('成片下载未完成，请重试保存原结果');
    return {bytes:Buffer.concat(chunks,total),type:'video/mp4'};
  } finally {await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}

// Use the completed receipt, never a caller-supplied URL. The media reader
// pins the target, drops credentials on cross-origin redirects and checks the MP4.
export async function readOrderVideoContent(order:ContentOrder, request:ContentRequest, model:ContentModel,
  getKey:()=>string, read:typeof readGaoruiVideoProviderResult=readGaoruiVideoProviderResult){
  const proof=order.providerAttestation,taskId=request.taskId;
  const resultUrl=String(order.result?.videoUrl||order.result?.url||'');
  if(request.kind!=='video'||order.kind!=='video'||order.status!=='success'||order.dispatchPhase!=='acknowledged'
      ||!proof||!request.modelConfigHash||order.modelId!==request.modelId||order.modelConfigHash!==request.modelConfigHash
      ||proof.configHash!==order.modelConfigHash||model.configHash!==order.modelConfigHash
      ||proof.submitted!==String(model.model_name)||proof.internal!==String(model.id)
      ||proof.taskId!==taskId||order.result?.taskId!==taskId||!isProtectedVideoResult(resultUrl,taskId)
      ||proof.endpointHost!=='n.lconai.com'||model.protocol!=='newapi_video')throw Error('VIDEO_RECEIPT_MISMATCH');
  const endpoint=new URL(model.endpoint);
  if(endpoint.origin!=='https://n.lconai.com'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)
    throw Error('VIDEO_ENDPOINT_MISMATCH');
  const key=getKey();
  if(!key)throw Error('VIDEO_CREDENTIAL_UNAVAILABLE');
  return read({resultUrl,providerEndpoint:endpoint.href,providerTaskId:taskId,providerApiKey:key,
    trustedProviderResultHostname:endpoint.hostname,maxBytes:150*1024*1024,contentTimeoutMs:105000});
}
