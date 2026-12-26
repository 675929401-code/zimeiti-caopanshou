import assert from 'node:assert/strict';
import {defaultDepthConfig,depthConfig,depthQuoteConfig,DEPTH_PURPOSE,DEPTH_DEFAULT_PROMPT,type DepthConfig,type DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';
import {assertDepthSpokenBinding,compileDepthInput,depthInputFingerprint} from '../src/commerce/server/depth-video-clone-claim';
import type {JobInput} from '../src/commerce/server/jobs';
import {quotePrice,quoteCost} from '../src/commerce/server/billing';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {doubaoSeedanceTaskBody} from '../src/lib/video-doubao-seedance-relay';
import {TOAPIS_VIDEO_ENDPOINT,toApisVideoBody} from '../src/lib/toapis-video-contract';
import {submitVideoTask,type VideoModelConfig,type VideoGenerateParams} from '../src/lib/video-adapter';

const raw='仅供编辑的原文_未获准发送';
const finished='  “今天，这是我的第 1 只杯子。”\n 她说："记得喝水！"  ';
const source={assetId:'source',sha256:'src',name:'clip.mp4',type:'video/mp4',bytes:120,durationSeconds:12,
 startTimestampSeconds:0,width:720,height:1280,fps:30,frameCount:360,hasAudioTrack:true};
const template:DepthConfig={...defaultDepthConfig,modelId:'video',duration:10,extraInstruction:'保持原镜头',mentions:{text:'保持原镜头',mentions:[]}};
const draft:DepthConfig={...template,spokenMode:'rewrite',spokenSource:raw,spokenScript:finished,spokenConfirmed:true};
function build(config:DepthConfig):JobInput{
 const snapshot:DepthSnapshot={sessionId:'fixture',revision:7,source,config:depthQuoteConfig(config),
  prepared:{id:'clip',version:'1',source,createdAt:1,clip:{sha256:'abc',bytes:100,durationSeconds:10,hasAudioTrack:true},
    range:{mode:'leading',start:0,end:10},facts:{audioUnderstanding:'unknown',clipBlackTail:false,sourceBlackSegments:[]}},
  references:[{id:'picture',slot:'product',name:'product.jpg',type:'image/jpeg',bytes:10,sha256:'img'},
    {id:'voice',slot:'voice',name:'tone.mp3',type:'audio/mpeg',bytes:10,sha256:'aud'}]};
 return {requestId:'fixture',kind:'video',purpose:DEPTH_PURPOSE,modelId:'video',depthQuoteId:'fixture',depthSnapshot:snapshot,
   prompt:compileDepthInput(snapshot),duration:10,generateAudio:config.generateAudio,aspectRatio:'9:16',resolution:'720p',
   references:[{id:'source',slot:'source-video'},{id:'picture',slot:'product'},{id:'voice',slot:'voice'}]};
}
for(const invalid of [{spokenMode:null},{spokenMode:'automatic'},{spokenMode:['rewrite']},{spokenScript:12},{spokenSource:{}},
 {spokenConfirmed:'true'},{spokenConfirmed:null},{spokenScript:'稿'.repeat(2001)},{spokenSource:'稿'.repeat(2001)}]){
 assert.throws(()=>depthConfig({...template,...invalid}),/口播|改写/u);
}
for(const spokenMode of ['custom','rewrite'] as const){
 const saved=depthConfig({...draft,spokenMode,spokenScript:' \r\n ',spokenConfirmed:false});
 assert.equal(saved.spokenScript,' \r\n ');
 assert.throws(()=>build(saved),/最终口播稿/u);
 assert.throws(()=>build({...draft,spokenMode,generateAudio:false}),/生成声音/u);
 const limit='稿'.repeat(2000);
 assert.equal(JSON.parse(build(depthConfig({...draft,spokenMode,spokenScript:limit,spokenSource:limit})).prompt).spokenScript,limit);
}
for(const spokenConfirmed of [false,undefined])assert.throws(()=>build({...draft,spokenConfirmed}),/确认/u);
const old=build(template),auto=build({...draft,spokenMode:'auto'});
assert.deepEqual(old,auto);
assert.deepEqual(build({...draft,spokenMode:undefined}),old);
assert.equal(JSON.parse(old.prompt).spokenScript,undefined);
assert.equal(JSON.parse(build({...template,generateAudio:false}).prompt).generateAudio,false);
assertDepthSpokenBinding(old,template);
// A frozen quote keeps the identity proof, while the model receives the validated visual directions once.
{
 const quoted=build(draft), snap=quoted.depthSnapshot!;
 const image=snap.references[0], voice=snap.references[1];
 const variant={...snap,references:[voice,{...image,id:'garden',slot:'background' as const},{...image,id:'woman',slot:'person' as const},image]};
 const render=(depthSnapshot:DepthSnapshot)=>compileCommercePrompt({
    systemPrompt:DEPTH_DEFAULT_PROMPT,knowledge:[],materialBindings:'clip.mp4 / product.jpg',configuredFields:{duration:10},
    userRequest:compileDepthInput(depthSnapshot),depthSnapshot,shortVideoModel:{maxCharacters:2000,confirmedDirectorScript:false}});
 const text=render(variant);
 assert.ok(text.endsWith('“'+finished+'”'));
 assert.ok(text.includes('@图片1 替换商品')&&text.includes('@图片2 替换人物')&&text.includes('@图片3 替换背景'));
 assert.ok(text.includes('参考音频只提供音色'));
 assert.ok(!text.includes(raw)&&!text.includes('clip.mp4')&&!text.includes('product.jpg')&&!text.includes('preparedSha256'));
 assert.equal(text.split(template.extraInstruction).length,2);
 assert.ok(quoted.prompt.includes('preparedSha256'));
 assert.ok(render(build({...template,elementMode:true,generateAudio:false}).depthSnapshot!).includes('全片静音'));
 assert.ok(render(build({...template,elementMode:true}).depthSnapshot!).includes('只替换有对应参考图的元素'));
 assert.throws(()=>render(build({...draft,spokenScript:'台词'.repeat(950)}).depthSnapshot!),/最多接收/u);
}
const wireMedia={images:['https://media.example/product.jpg'],videos:['https://media.example/clip.mp4'],audios:['https://media.example/tone.mp3']};
const ark={api_endpoint:'https://ark.cn-beijing.volces.com',protocol_type:'secure_skill_doubao_seedance',model_name:'doubao-seedance-2-5-260628',
 api_protocol_config:{provider_channel:'volcengine-ark-direct'}} as VideoModelConfig;
const toapis={api_endpoint:TOAPIS_VIDEO_ENDPOINT,protocol_type:'toapis_video',model_name:'seedance-2-5',
 api_protocol_config:{supports_source_video_input:true,max_reference_images:9,max_reference_audios:3,
 resolution_options:['720p'],duration_options:[10],aspect_ratios:['9:16']}} as VideoModelConfig;
let bodies=0;
for(const elementMode of [false,true])for(const spokenMode of ['custom','rewrite'] as const){
 const config={...draft,elementMode,spokenMode,spokenConfirmed:spokenMode==='rewrite'};
 const input=build(config),snapshot=input.depthSnapshot!,parsed=JSON.parse(input.prompt);
 assert.equal(parsed.spokenScript,finished);
 assert.equal(parsed.spokenMode,spokenMode);
 assert.equal(parsed.audioUnderstanding,'unknown');
 assert.deepEqual(parsed.sourceRange,{mode:'leading',start:0,end:10});
 assert.equal(parsed.task.includes('局部元素替换'),elementMode);
 assert.match(parsed.spokenInstruction,/勿增删.*不得沿用原片对白.*只作音色参考/u);
 assert.ok(!JSON.stringify(input).includes(raw));
 assert.ok(!('spokenSource' in snapshot.config));
 assert.equal(config.spokenSource,raw);
 assertDepthSpokenBinding(JSON.parse(JSON.stringify(input)),config);
 const changed={...config,spokenScript:'其他定稿'};
 assert.notEqual(depthInputFingerprint(build(changed)),depthInputFingerprint(input));
 assert.throws(()=>assertDepthSpokenBinding(input,changed),/重新报价/u);
 assert.throws(()=>assertDepthSpokenBinding(input,template),/重新报价/u);
 assert.throws(()=>assertDepthSpokenBinding(old,config),/重新报价/u);
 assert.throws(()=>assertDepthSpokenBinding({...input,prompt:old.prompt},config),/重新报价/u);
 assert.throws(()=>assertDepthSpokenBinding({...input,generateAudio:false},config),/重新报价/u);
 const prices={billingUnit:'output_second' as const,publicPrice:2,costPrice:1};
 assert.equal(quotePrice(input,prices),quotePrice(old,prices));
 assert.equal(quoteCost(input,prices),quoteCost(old,prices));
 const prompt=compileCommercePrompt({systemPrompt:DEPTH_DEFAULT_PROMPT,knowledge:[],materialBindings:'商品、声音、原片',
  configuredFields:{duration:10,generateAudio:input.generateAudio},userRequest:input.prompt});
 const params={prompt,duration:input.duration,aspectRatio:input.aspectRatio,resolutionTier:input.resolution,generateAudio:input.generateAudio};
 const direct=doubaoSeedanceTaskBody(ark,commerceVideoParameters(ark,params,wireMedia,false));
 const content=direct.content as {type:string;text?:string;role?:string}[];
 assert.deepEqual(content.map(x=>x.role||x.type),['text','reference_image','reference_video','reference_audio']);
 const relay=toApisVideoBody(toapis,commerceVideoParameters(toapis,params,wireMedia,false),'fixture');
 for(const [body,text] of [[direct,content[0].text],[relay,relay.prompt]] as const){
  assert.equal(body.generate_audio,true);
  assert.equal(body.duration,10);
  assert.equal(text,prompt);
  assert.equal(String(text).split(JSON.stringify(finished)).length,2);
  assert.ok(!JSON.stringify(body).includes(raw));
  bodies++;
 }
}
async function verifySubmittedBodies(){
 const savedFetch=globalThis.fetch;
 const requests:Record<string,unknown>[]=[];
 const base:VideoModelConfig={id:'offline',name:'Test',provider:'fixture',api_key:'offline-test',
  api_endpoint:'https://fixture.invalid/v1',protocol_type:'gaorui_video',price_per_use:1,
  duration_seconds:10,supports_image_input:true};
 const media={images:['https://fixture.invalid/img.jpg'],videos:['https://fixture.invalid/src.mp4'],audios:['https://fixture.invalid/tone.mp3']};
 const phrase='**原话**，保留 # 号。\\\n"第二句"';
 const shortVideoModel={maxCharacters:2000,confirmedDirectorScript:false};
 const compactInput={systemPrompt:'展示商品',materialBindings:'图1为商品',configuredFields:{duration:10},knowledge:[]};
 async function capture(model:VideoModelConfig,parameters:VideoGenerateParams){
  const before=requests.length;
  const submitted=await submitVideoTask(model,parameters);
  assert.equal(requests.length,before+1,submitted.error);
  assert.equal(submitted.taskId,'offline-job');
  return requests[before];
 }
 try{
  globalThis.fetch=async(_url,init)=>{
   assert.equal(init?.method,'POST');
   assert.equal(typeof init?.body,'string');
   requests.push(JSON.parse(String(init?.body)));
   return Response.json({task_id:'offline-job',id:'offline-job',status:'queued'});
  };
  const h3={...base,model_name:'minimax-h3',protocol_type:'secure_skill_video',provider:'secure_skill_video'};
  for(const userRequest of [JSON.stringify({spokenScript:phrase,description:'景'.repeat(1730)}),
    '景'.repeat(1730)+'\n\n# 读出符号\n'+phrase]){
   const uncompressed=compileCommercePrompt({...compactInput,userRequest});
   assert.ok(Array.from(uncompressed).length>2000);
   const prompt=compileCommercePrompt({...compactInput,userRequest,shortVideoModel});
   assert.ok(Array.from(prompt).length<=2000&&prompt.endsWith(userRequest));
   const body=await capture(h3,{prompt,duration:10,resolutionTier:'720p',imageUrl:media.images[0],aspectRatio:'9:16'});
   assert.equal(body.prompt,prompt);
  }
  const longDirector='## 剧情梗概\n'+'梗概'.repeat(1100)+'\n## 素材与职责\n图1商品\n## 镜头 / 时间轴\n'+phrase;
  const director=compileCommercePrompt({...compactInput,userRequest:longDirector,shortVideoModel:{...shortVideoModel,confirmedDirectorScript:true}});
  assert.ok(director.includes(phrase)&&!director.includes('梗概'.repeat(1100)));
  assert.throws(()=>compileCommercePrompt({...compactInput,userRequest:longDirector,shortVideoModel}),/未创建付费任务/u);
  assert.throws(()=>compileCommercePrompt({...compactInput,userRequest:JSON.stringify({spokenScript:'**'.repeat(1000)}),shortVideoModel}),/未创建付费任务/u);
  for(const model_name of ['seedance-2.0','seedance-2.5']){
   assert.throws(()=>commerceVideoParameters({...base,model_name,api_endpoint:'https://gaorui.cc/v1',
    api_protocol_config:{protocol_family:'seedance_native_content'}},{prompt:phrase,duration:10},media,false),/BEFORE_DISPATCH/u);
  }
  for(const elementMode of [false,true]){
   for(const model_name of ['seedance-2.0-fast','seedance-2.0-mini','wan3.0-video','wan3.0-video-prime']){
    const wan=model_name.startsWith('wan');
    const model:VideoModelConfig=wan?{...base,...toapis,model_name,api_protocol_config:{...toapis.api_protocol_config,max_reference_audios:0}}:{...base,model_name};
    const snapshot=build({...draft,spokenMode:'custom',spokenScript:phrase,elementMode}).depthSnapshot!;
    // Wan can synthesize audio without accepting a reference voice in this configuration.
    if(wan)snapshot.references=snapshot.references.filter(ref=>ref.slot!=='voice');
    const userRequest=compileDepthInput(snapshot);
    const prompt=compileCommercePrompt({...compactInput,systemPrompt:DEPTH_DEFAULT_PROMPT,userRequest});
    const params={prompt,generateAudio:snapshot.config.generateAudio,duration:10,aspectRatio:'9:16',resolutionTier:'720p'};
    const body=await capture(model,commerceVideoParameters(model,params,wan?{...media,audios:[]}:media,false));
    assert.equal(body[wan?'audio':'generate_audio'],true);
    assert.equal(body.duration,10);
    assert.ok(!JSON.stringify(body).includes(raw));
    if(wan){
     assert.equal(body.prompt,prompt);
     assert.deepEqual(body.video_list,[{video_url:media.videos[0]}]);
     assert.deepEqual(body.reference_images,media.images);
     assert.ok(!('audio_with_roles' in body));
     assert.ok(!('sourceBillingSeconds' in body));
    }else{
     assert.deepEqual(body.content,[
      {type:'text',text:prompt},{type:'image_url',image_url:{url:media.images[0]},role:'reference_image'},
      {type:'video_url',video_url:{url:media.videos[0]},role:'reference_video'},
      {type:'audio_url',audio_url:{url:media.audios[0]},role:'reference_audio'}]);
    }
    assert.equal(prompt.split(JSON.stringify(phrase)).length,2);
   }
  }
  assert.equal(requests.length,10);
 }finally{globalThis.fetch=savedFetch;}
 console.log(JSON.stringify({passed:true,providerBodies:bodies,interceptedSubmissions:requests.length,networkCalls:0,paidCalls:0,databaseWrites:0}));
}
verifySubmittedBodies().catch(error=>{console.error(error);process.exitCode=1;});
