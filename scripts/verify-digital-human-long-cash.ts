import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

// Execute the real planner, quote and wallet reader. Only fake data is supplied.
// No network, live credentials, storage writes or provider calls are available.
function isolated<T>(file:string,deps:Record<string,unknown>={}):T{
  const exports={};
  const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText;
  runInNewContext(js,{exports,require:(name:string)=>{
    assert.ok(Object.hasOwn(deps,name),'Unexpected dependency '+name);
    return deps[name];
  }},{filename:file});
  return exports as T;
}

type Row=Record<string,unknown>;
class LongError extends Error {
  constructor(public code:string,message:string,public status=503){super(message);}
}
const input={userId:'owner',clientRequestId:'digital-long-0123456789abcdef',publicModelId:'public',
  personAssetId:'video',audioAssetId:'audio',durationChoice:'preserve_audio',resolution:'720p'};
let prior:Row|null=null, created:Row={}, reservationCount=0, walletReads=0;
let total='6.09', failure='',duration=125;
const warehouse={getSupabaseAdminClient:()=>({from(table:string){
  assert.ok(['video_models','video_channel_health','digital_human_long_jobs','users','video_tasks'].includes(table));
  const filters:Row={};
  return {
    select(){return this;},
    eq(key:string,value:unknown){
      filters[key]=value;
      if(table==='video_models'&&key==='protocol_type')return {data:[{id:'model'}],error:null};
      return this;
    },
    maybeSingle(){
      if(table==='video_channel_health')return {data:{},error:null};
      assert.equal(table,'digital_human_long_jobs');
      assert.equal(filters.user_id,input.userId);
      assert.equal(filters.client_request_id,input.clientRequestId);
      if(failure==='offline')throw Error('offline');
      return {data:prior,error:failure==='lookup'};
    },
    single(){
      assert.equal(table,'users');assert.equal(filters.id,input.userId);walletReads++;
      return {data:{cash_balance:total},error:failure==='wallet'};
    },
    not(){return this;},order(){return this;},
    range(){
      assert.equal(table,'video_tasks');assert.equal(filters.user_id,input.userId);
      return {error:failure==='holds',data:[{billing_reserved_yuan:'6.00',billing_unit:'token',billing_state:'reserved'}]};
    },
  };
}})};
const db='@/storage/database/supabase-client';
const service=isolated<typeof import('../src/lib/digital-human-long-create')>('src/lib/digital-human-long-create.ts',{
  'server-only':{},'node:crypto':crypto,[db]:warehouse,
  '@/features/digital-human/long-video-segmentation':isolated('src/features/digital-human/long-video-segmentation.ts'),
  '@/lib/available-cash-for-charge':isolated('src/lib/available-cash-for-charge.ts',{[db]:warehouse}),
  '@/lib/digital-human-assets':{ownedDigitalHumanAsset:(owner:string,id:string)=>{
    assert.equal(owner,input.userId);return {id,category:id==='video'?'video':'audio',duration};
  }},
  '@/lib/digital-video-dispatch':{digitalModelHash:()=> 'hash',digitalProviderKey:()=> 'provider'},
  '@/lib/digital-human-long-repository':{DigitalHumanLongError:LongError,
    reserveLongDigitalHumanJob:(parent:Row,segments:Row[])=>{
      reservationCount++;created=parent;assert.equal(segments.length,2);return {created:true,state:'queued'};
    }},
  '@/lib/public-model-dto':{findModelByPublicId:()=>({id:'model'})},
  '@/lib/provider-secret':{resolveProviderSecret:()=>''},
  '@/lib/video-channel-health-release':{isReleaseVerifiedVideoChannelHealth:()=>true},
  '@/lib/video-model-capabilities':{resolveVideoCharge:()=>({supported:true,resolution:'720p',billingUnit:'output_second',publicPrice:0.04,costPrice:0.01})},
  '@/lib/video-model-surface':{isDigitalHumanWorkspaceModel:()=>true},
  '@/lib/model-activation-gate':{inspectVideoModelActivationReadiness:()=>({ready:true})},
});
async function verify(){
  const run=()=>service.createLongDigitalHumanJob(input);
  duration=115;
  await assert.rejects(run,{status:422,code:'DIGITAL_HUMAN_LONG_NOT_REQUIRED'});
  duration=125;
  await assert.rejects(run,{status:402,code:'INSUFFICIENT_CASH_BALANCE',message:/0\.09.*5\.00/u});
  for(failure of ['lookup','offline','wallet','holds']){
    await assert.rejects(run,{status:503});
  }
  failure='';assert.equal(reservationCount,0);
  total='11.00';
  const accepted=await run();
  assert.equal(accepted.quotedPriceYuan,5);assert.equal(accepted.segmentCount,2);assert.equal(accepted.replayed,false);
  assert.equal(created.lockedCostYuan,1.25);assert.equal(created.billingExempt,false);
  assert.equal(reservationCount,1);
  const saved={id:created.id,user_id:input.userId,client_request_id:input.clientRequestId,
    request_fingerprint:created.requestFingerprint,provider_key:created.providerKey,model_hash:created.modelHash,state:'processing'};
  prior=saved;
  const previousReads=walletReads;
  failure='wallet';total='0.00';
  const replay=await run();
  assert.equal(replay.taskId,accepted.taskId);assert.equal(replay.replayed,true);assert.equal(replay.status,'processing');
  for(const key of ['id','user_id','client_request_id','request_fingerprint','provider_key','model_hash']){
    prior={...saved,[key]:'different'};
    await assert.rejects(run,{status:409,code:'VIDEO_REQUEST_IDEMPOTENCY_CONFLICT'});
  }
  prior=saved;duration=130;
  await assert.rejects(run,{status:409,code:'VIDEO_REQUEST_IDEMPOTENCY_CONFLICT'});
  assert.equal(walletReads,previousReads);assert.equal(reservationCount,1);
  console.log('PASS long digital human: 115s boundary, held cash, exact price, unavailable reads, owner/fingerprint replay and conflicts. No paid calls.');
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
