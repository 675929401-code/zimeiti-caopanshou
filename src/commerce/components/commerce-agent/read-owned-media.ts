export async function readOwnedMedia<T>(url:string,signal:AbortSignal):Promise<T>{
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  let response:Response,result;
  try{
   response=await fetch(url,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   result=await response.json();
  }catch{
   signal.throwIfAborted();
   if(attempt===0)continue;
   throw Error('暂时无法读取素材，请检查连接后重试。');
  }
  if(response.ok)return result;
  if(response.status!==429||attempt>=2)throw Error(result.error||'素材读取失败');
  const seconds=Number(response.headers.get('Retry-After')||result.retryAfter||2);
  const delay=Number.isFinite(seconds)?Math.max(1,Math.min(60,seconds)):2;
  await new Promise<void>((resolve,reject)=>{
   const stop=()=>{clearTimeout(timer);reject(signal.reason);};
   const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},delay*1000+200);
   signal.addEventListener('abort',stop,{once:true});
   if(signal.aborted)stop();
  });
 }
}
