import assert from 'node:assert/strict';
import { isProtectedVideoResult,readOrderVideoContent,readVideoContentBody } from '../src/commerce/server/video-content';

async function run(){
 const taskId='task_'+'e'.repeat(32), url='https://n.lconai.com/v1/videos/'+taskId+'/content';
 const query={kind:'video',modelId:'configured',modelConfigHash:'unit-test-config',taskId};
 const proof={submitted:'example',internal:'r1',taskId,endpointHost:'n.lconai.com',configHash:query.modelConfigHash};
 const order={...query,status:'success',dispatchPhase:'acknowledged',providerAttestation:proof,result:{taskId,videoUrl:url}};
 const model={id:'r1',model_name:'example',configHash:query.modelConfigHash,protocol:'newapi_video',endpoint:'https://n.lconai.com/v1'};
 const calls={secrets:0,reads:0};
 const verify=(receipt:Parameters<typeof readOrderVideoContent>[0],input=query,entry=model)=>readOrderVideoContent(receipt,input,entry,
   ()=>{calls.secrets++;return 'test-only';},async options=>{
     assert.equal(options.resultUrl,url);assert.equal(options.providerTaskId,taskId);
     assert.equal(options.providerEndpoint,model.endpoint);assert.equal(options.providerApiKey,'test-only');
     calls.reads++;return {buffer:Buffer.from('stub'),contentType:'video/mp4'};
   });
 await verify(order);
 for(const bad of [url+'?file=1',url.replace('https:','http:'),url.replace('n.lconai.com','invalid.test'),url.replace(taskId,'a')]){
   assert.equal(isProtectedVideoResult(bad,taskId),false);
   await assert.rejects(verify({...order,result:{taskId,videoUrl:bad}}));
 }
 for(const extra of [{status:'processing'},{kind:'image'},{modelConfigHash:'changed'},{dispatchPhase:'request_sent'},
    {modelId:'changed'},{providerAttestation:{...proof,taskId:'other'}},{providerAttestation:{...proof,submitted:'other'}}]){
   await assert.rejects(verify({...order,...extra}));
 }
 await assert.rejects(verify(order,{...query,taskId:'changed'}));
 await assert.rejects(verify(order,query,{...model,protocol:'custom'}));
 await assert.rejects(verify(order,query,{...model,endpoint:'https://invalid.test'}));
 assert.deepEqual(calls,{secrets:1,reads:1});
 const headers={'Content-Type':'video/mp4'};
 const chunked=await readVideoContentBody(new Response('sample',{headers}));
 assert.equal(chunked.bytes.toString(),'sample');
 await assert.rejects(readVideoContentBody(new Response('sample',{headers:{...headers,'X-Commerce-Media-Bytes':'10'}})));
 await assert.rejects(readVideoContentBody(new Response('sample',{headers:{...headers,'Content-Length':'2'}})));
 await assert.rejects(readVideoContentBody(new Response('sample',{status:401})));
 console.log({saved:1,refused:14,networkCalls:0});
}
void run();
