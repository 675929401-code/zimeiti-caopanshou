import type {Model} from './models';
import {assertMainGatewayReady} from './models';
import {isWanInputMetered} from './video-source-billing';

type Status='sufficient'|'insufficient'|'unknown';
type Entry={line:string;cost:number;checkedAt:number;status:Status;until:number;retryAt:number;pending?:Promise<Status>};
// Share evidence and in-flight checks across the server's separately bundled routes.
// Never store credentials, actual balances, quote IDs or user data.
const shared=globalThis as typeof globalThis&{commerceVideoFundingProbes?:Map<string,Entry>};
const probes=shared.commerceVideoFundingProbes??=new Map<string,Entry>();
const fundingTimeoutMs=5500,directoryWaitMs=600,lowEvidenceMs=300_000;

async function probe(model:Model,cost:number):Promise<Status>{
  const {key,origin}=await assertMainGatewayReady();
  try {
    const response=await fetch(new URL('/api/commerce-model-gateway?action=check-video-funding',origin),{
      method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(fundingTimeoutMs),
      headers:{Authorization:'Bearer '+key,'X-Commerce-Model':model.id,
        'X-Commerce-Config':model.configHash,'X-Commerce-Estimated-Cost':String(cost)}
    });
    if(!response.ok)return 'unknown';
    const body=await response.json();
    if(body?.check!=='video-funding')return 'unknown';
    if(body.insufficient===true)return 'insufficient';
    return body.insufficient===false&&body.status==='sufficient'?'sufficient':'unknown';
  } catch { return 'unknown'; }
}

function entryFor(model:Model,cost:number){
  const line=model.id+':'+model.configHash,key=line+':'+cost,now=Date.now();
  for(const [id,item] of probes)if(!item.pending&&item.until<=now)probes.delete(id);
  const previous=probes.get(key);
  if(previous)return previous;
  const entry:Entry={line,cost,status:'unknown',checkedAt:0,until:now+fundingTimeoutMs,retryAt:0};
  if(probes.size<64)probes.set(key,entry);
  return entry;
}

function knownLow(entry:Entry,now:number){
  // A shortfall at a cheaper tier also excludes a more expensive request.
  // The reverse is not true: a short clip can still be affordable.
  for(const item of probes.values()){
    if(item.line===entry.line&&item.cost<=entry.cost&&item.status==='insufficient'&&item.until>now)return true;
  }
  return false;
}

function record(entry:Entry,status:Status,started:number):Status{
  const now=Date.now();
  if(status!=='unknown'){
    // A positive refresh clears stale lower thresholds. Late replies cannot
    // reverse a newer decision on the same account and configuration.
    for(const item of probes.values()){
      if(item.line!==entry.line||item.checkedAt>started)continue;
      if(status==='sufficient'?item.cost>entry.cost:item.cost<entry.cost)continue;
      item.status=status;
      item.checkedAt=started;
      item.until=now+(status==='insufficient'?lowEvidenceMs:5000);
      item.retryAt=now+(status==='insufficient'?30_000:5000);
    }
  }else if(entry.checkedAt<=started){
    entry.retryAt=now+2000;
    if(entry.until<=now){entry.status='unknown';entry.until=entry.retryAt;}
  }
  if(knownLow(entry,now))return 'insufficient';
  return entry.checkedAt>started&&entry.until>now?entry.status:status;
}

// New quotes check the exact cost independently. A network failure alone is
// never a reason to refuse a quote, or to clear a recent confirmed shortfall.
export async function checkVideoQuoteFunding(model:Model,cost:number){
  if(model.kind!=='video'||model.source!=='main'||!isWanInputMetered(model)||!Number.isFinite(cost)||cost<=0)return;
  const entry=entryFor(model,cost),started=Date.now();
  const status=await probe(model,cost);
  const resolved=record(entry,status,started);
  if(status==='insufficient'||resolved==='insufficient')throw Error('当前视频渠道额度不足，尚未扣款。请换用其他可用线路，无需给个人钱包充值。');
}

// The authenticated catalog omits protocol. The gateway independently verifies
// the ID, configuration hash and actual protocol. Other channels are unaffected.
export async function videoDirectoryFunding(model:Model,minimumSeconds:number,sourceSeconds=0,outputCost?:number|null,resolution?:string|null):Promise<Status|'not-applicable'>{
  const toApis=model.protocol==='toapis_video'||(model.protocol===undefined&&model.provider?.toLowerCase()==='toapis'
    &&model.capabilities?.billsInputVideoSeconds===true&&(['wan3.0-video','wan3.0-video-prime'].includes(model.modelName||'')
      ||model.capabilities.happyWanReference===true&&['happywan','happywan-prime'].includes(model.modelName||'')));
  if(!toApis||model.kind!=='video'||model.source!=='main'||model.billingUnit!=='output_second'||!isWanInputMetered(model))return 'not-applicable';
  const rates=Object.values(model.secondRates?.cost||{});
  if(!model.configHash||!rates.length||rates.some(rate=>!Number.isFinite(rate)||rate<=0)
    ||!Number.isInteger(minimumSeconds)||minimumSeconds<1)return 'unknown';
  const factor=model.capabilities?.happyWanReference===true?model.capabilities.inputVideoPriceFactor:1;
  if((factor!==1&&factor!==0.6)||!Number.isInteger(sourceSeconds)||sourceSeconds<0)return 'unknown';
  // The editor knows the requested duration and resolution. Never certify
  // a long, high-resolution clip using the cheapest short clip's threshold.
  const rate=resolution?model.secondRates?.cost?.[resolution]:Math.min(...rates);
  if(rate==null||!Number.isFinite(rate)||rate<=0)return 'unknown';
  const minimum=outputCost!=null&&Number.isFinite(outputCost)&&outputCost>0
    ?outputCost:rate*(minimumSeconds+sourceSeconds*factor);
  const entry=entryFor(model,minimum),now=Date.now();
  const fallback=knownLow(entry,now)?'insufficient':'unknown';
  if(entry.retryAt>now&&entry.until>now)return fallback==='insufficient'?fallback:entry.status;
  if(!probes.has(entry.line+':'+minimum))return fallback;
  if(!entry.pending){
    entry.pending=probe(model,minimum).catch(()=>'unknown' as const)
      .then(status=>record(entry,status,now)).finally(()=>{entry.pending=undefined;});
  }
  // Bound the directory response, not the probe. Its eventual result is used
  // by subsequent requests. Each surface decides how to handle a pending check.
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(knownLow(entry,Date.now())?'insufficient':'unknown'),directoryWaitMs);
    void entry.pending!.then(status=>{clearTimeout(timer);resolve(status);});
  });
}
