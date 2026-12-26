import assert from "node:assert/strict";
import { submitVideoTask, pollVideoTask, type VideoModelConfig, type VideoGenerateParams } from "../src/lib/video-adapter";
import { commerceVideoParameters } from "../src/commerce/server/video-media-parameters";
import {
  SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT, isSecureSkillWan3Dashscope,
  WAN3_DASHSCOPE_ORIGIN, WAN3_DASHSCOPE_SUBMIT,
} from "../src/lib/video-secure-skill-wan3-dashscope";

const config: VideoModelConfig = {
  id: "wan3-fixture", provider: "secure_skill", name: "Wan3", protocol_type: "secure_skill_wan3_video",
  api_endpoint: "https://token.secure-skill.com/v1", api_key: "fixture-only", model_name: "wan3.0-video",
  supports_image_input: true, price_per_use: .25, duration_seconds: 5,
  api_protocol_config: {
    adapter_contract: SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT, supports_generate_audio_toggle: true,
    resolution_options: ["480p", "720p", "1080p"], max_reference_images: 10, max_reference_audios: 5,
    supports_audio_input: true, supports_source_video: true, max_reference_videos: 1,
  },
};
const a="https://cdn.fixture.invalid/one.jpg", b="https://cdn.fixture.invalid/two.jpg";
const source="https://cdn.fixture.invalid/ref.mp4", voice="https://cdn.fixture.invalid/voice.wav";
const output="https://cdn.fixture.invalid/delivery.mp4";
const base:VideoGenerateParams={prompt:"商品特写，展示衣服纹理",duration:6,aspectRatio:"9:16",resolutionTier:"720p",
  generateAudio:true,idempotencyKey:"wan3-quote-fixture"};
const requests:{url:string;method:string;headers:Headers;body?:Record<string,unknown>;signal?:AbortSignal|null;redirect?:string}[]=[];
const task="wan3-task-123";
const acknowledgement={request_id:"different-request-id",output:{task_id:task,task_status:"PENDING"}};
let reply:unknown=acknowledgement,http=200;
const original=globalThis.fetch;
async function main(){
  globalThis.fetch=async (input,init)=>{
    requests.push({url:String(input),method:init?.method||"GET",headers:new Headers(init?.headers),
      body:init?.body?JSON.parse(String(init.body)):undefined,signal:init?.signal,redirect:init?.redirect});
    if(reply==="timeout")throw new Error("simulated lost response");
    if(reply==="malformed")return new Response("not JSON");
    return Response.json(reply,{status:http,headers:{Location:"/v1/videos/tasks/wrong-location"}});
  };
  assert.ok(isSecureSkillWan3Dashscope(config));
  assert.ok(isSecureSkillWan3Dashscope({...config,api_endpoint:WAN3_DASHSCOPE_SUBMIT}));
  assert.ok(!isSecureSkillWan3Dashscope({...config,api_endpoint:undefined}));
  assert.ok(!isSecureSkillWan3Dashscope({...config,api_protocol_config:{}}));
  for(const invalid of [
    {model_name:"wan3.0"},{protocol_type:"toapis_video"},{api_endpoint:"https://token.secure-skill.com.fixture.invalid/v1"},
    {api_endpoint:"blob:https://token.secure-skill.com/not-https"},{api_endpoint:"http://token.secure-skill.com"},{api_endpoint:"https://token.secure-skill.com:9999"},
    {api_endpoint:"https://user@token.secure-skill.com"},{api_endpoint:"https://token.secure-skill.com/?other=true"},
  ]){
    const wrong={...config,...invalid};
    assert.equal(isSecureSkillWan3Dashscope(wrong),false);
    await assert.rejects(()=>submitVideoTask(wrong,base));
    await assert.rejects(()=>pollVideoTask(wrong,task));
  }
  await assert.rejects(()=>pollVideoTask(config,"../not-a-task"));
  for(const params of [
    {imageUrl:a,sourceVideoUrl:source},{imageUrl:a,lastFrameUrl:b,audioUrls:[voice]},
    {imageUrl:a,referenceImageUrl:b},{imageUrl:a,lastFrameUrl:b,imageUrls:[a]},
    {lastFrameUrl:b},{duration:1},{duration:31},{duration:2.5},{duration:-1},{aspectRatio:"2:1"},
    {resolution:"1080p"},{resolutionTier:"4k"},{negativePrompt:"unsupported"},{prompt:" "},
    {imageUrls:["http://cdn.fixture.invalid/not-public.jpg"]},{sourceVideoUrl:"https://localhost/ref"},
    {audioUrl:"data:audio/mp3;base64,unsupported"},{imageUrls:Array.from({length:11},(_,i)=>a+i)},
    {audioUrls:Array.from({length:6},(_,i)=>voice+i)},
  ])await assert.rejects(()=>submitVideoTask(config,{...base,...params}));
  const single={...config,api_protocol_config:{...config.api_protocol_config,resolution_options:["480p"]}};
  await assert.rejects(()=>submitVideoTask(single,base),/RESOLUTION/);
  assert.equal(requests.length,0);

  const params=commerceVideoParameters(config,base,{images:[a,b],videos:[source],audios:[voice]},false);
  const ack=await submitVideoTask(config,params);
  assert.equal(ack.taskId,task);
  assert.equal(ack.status,"queued");
  const submitted=requests.at(-1)!;
  assert.equal(submitted.method,"POST");
  assert.equal(submitted.url,"https://token.secure-skill.com/api/v1/services/aigc/video-generation/video-synthesis");
  assert.equal(submitted.headers.get("X-DashScope-Async"),"enable");
  assert.equal(submitted.headers.get("Content-Type"),"application/json");
  assert.equal(submitted.headers.get("Authorization"),"Bearer fixture-only");
  for(const name of ["Idempotency-Key","X-Idempotency-Key"])assert.equal(submitted.headers.get(name),base.idempotencyKey);
  assert.ok(submitted.signal instanceof AbortSignal);
  assert.equal(submitted.redirect,"error");
  assert.deepEqual(submitted.body,{model:config.model_name,input:{prompt:base.prompt,media:[
    {type:"reference_image",url:a},{type:"reference_image",url:b},{type:"reference_video",url:source},
    {type:"reference_audio",url:voice}]},parameters:{duration:6,ratio:"9:16",resolution:"720P",audio:true,prompt_extend:false}});
  const prime={...config,model_name:"wan3.0-video-prime",api_endpoint:WAN3_DASHSCOPE_ORIGIN};
  const frames=commerceVideoParameters(prime,{...base,generateAudio:false,aspectRatio:"adaptive",resolutionTier:"1080p"},
    {images:[a,b],videos:[],audios:[]},true);
  await submitVideoTask(prime,frames);
  assert.deepEqual(requests.at(-1)?.body,{model:prime.model_name,input:{prompt:base.prompt,media:[
    {type:"first_frame",url:a},{type:"last_frame",url:b}]},parameters:{duration:6,ratio:"adaptive",resolution:"1080P",audio:false,prompt_extend:false}});
  await submitVideoTask(config,{...base,resolutionTier:"480p",referenceImageUrl:a,imageUrls:[a,b],audioUrl:voice,audioUrls:[voice]});
  assert.deepEqual(requests.at(-1)?.body?.input,{prompt:base.prompt,media:[
    {type:"reference_image",url:a},{type:"reference_image",url:b},{type:"reference_audio",url:voice}]});
  await submitVideoTask(config,base);
  assert.deepEqual(requests.at(-1)?.body?.input,{prompt:base.prompt});
  for(const dropped of ["timeout","malformed",{request_id:task},{output:{task_id:{id:task}}},{output:{task_id:"a/b"}}]){
    const before:number=requests.length;
    reply=dropped;
    const lost=await submitVideoTask(config,base);
    assert.equal(lost.submissionOutcome,"unknown");
    assert.equal(requests.length,before+1);
  }
  http=422;reply={error:{type:"invalid_request_error",message:"rejected"}};
  assert.equal((await submitVideoTask(config,base)).status,"failed");
  http=200;
  reply={output:{task_id:task,task_status:"SUCCEEDED"}};
  assert.equal((await submitVideoTask(config,base)).status,"processing");
  const prior=requests.length;
  for(const transient of [408,429,503]){
    http=transient;
    assert.equal((await pollVideoTask(prime,task)).status,"processing");
  }
  http=200;
  for(const body of [null,{status:"succeeded"},{status:"running",output:{task_status:"SUCCEEDED"},video_url:output},
    {data:{status:"succeeded",video_url:output}},{status:"succeeded",task_id:"wrong-task",video_url:output}]){
    reply=body;
    assert.equal((await pollVideoTask(config,task)).status,"processing");
  }
  reply={status:"failed",error:{message:"source invalid"}};
  assert.equal((await pollVideoTask(config,task)).status,"failed");
  for(const key of ["video_url","url","download_url"]){
    reply={task_id:task,status:"succeeded",progress:100,[key]:output};
    const done=await pollVideoTask(prime,task);
    assert.equal(done.status,"success");
    assert.equal(done.videoUrl,output);
    assert.equal(done.progress,100);
  }
  for(const poll of requests.slice(prior)){
    assert.equal(poll.method,"GET");
    assert.equal(poll.url,"https://token.secure-skill.com/v1/videos/tasks/"+task);
    assert.equal(poll.headers.get("Authorization"),"Bearer fixture-only");
    assert.ok(poll.signal instanceof AbortSignal);
  }
  reply={task_id:"legacy-id",status:"queued"};
  const old=await submitVideoTask({...config,api_protocol_config:{}},{...base,imageUrls:[a,b]});
  assert.equal(old.taskId,"legacy-id");
  assert.equal(requests.at(-1)?.url,"https://token.secure-skill.com/v1/videos/generations");
  assert.equal(requests.at(-1)?.headers.has("X-DashScope-Async"),false);
  assert.deepEqual(requests.at(-1)?.body?.media,[{type:"first_frame",url:a},{type:"reference_image",url:b}]);
  console.log(JSON.stringify({pass:true,intercepted:requests.length,networkCalls:0,paidCalls:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{globalThis.fetch=original;});
