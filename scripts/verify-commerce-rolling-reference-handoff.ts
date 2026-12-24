import assert from 'node:assert/strict';
import {preflightRollingJob,rollingSegmentInput} from '../src/commerce/server/rolling-video';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {checkedVideoPlan,freezeRollingContext,readRollingContext,resolveVideoFiles} from '../src/commerce/server/video-reference-dispatch';
import {assertVideoReferenceCapabilities,assertRollingTailFrameCapacity} from '../src/commerce/server/video-reference-capabilities';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {doubaoSeedanceTaskBody} from '../src/lib/video-doubao-seedance-relay';
import type {JobInput} from '../src/commerce/server/jobs';
import type {VideoModelConfig} from '../src/lib/video-adapter';

async function main(){
  globalThis.fetch=async()=>{throw Error('offline only');};
  const config={api_endpoint:'https://token.secure-skill.com',protocol_type:'secure_skill_doubao_seedance',model_name:'doubao-seedance-2-5-260628'} as VideoModelConfig;
  const capabilities={maxReferenceFiles:12,maxReferenceImages:9,supportsImageInput:true,supportsAudioInput:true,maxReferenceAudios:3};
  const refs=['character','reference','character','sound','reference','character'].map((slot,i)=>({slot,id:'media-'+i}));
  const info=(ref:{slot:string;id:string})=>({...ref,name:'same-filename',type:ref.slot==='sound'?'audio/wav':'image/png',url:'https://fixture.invalid/'+ref.id});
  const labels='@角色1 配角，@角色2 主角，@角色3 主管，@图片1 商品，@图片2 环境，@声音1 节奏';
  const shots=Array.from({length:6},(_,i)=>'**[镜头'+(i+1)+'：'+i*15+'-'+(i+1)*15+'s｜阶段'+i+']**\n\n"动作TOKEN_'+i+'，@角色2 使用 @图片1"');
  const prompt=['## 剧情梗概','原稿','## 素材与职责',labels,'## 主体与全片设定','服饰保持','## 镜头 / 时间轴',...shots,'## 始终禁止','换装'].join('\n\n');
  const input:JobInput={kind:'video',modelId:'fixture',requestId:'original',duration:90,prompt,references:refs,aspectRatio:'9:16',resolution:'720P',generateAudio:true};
  const base=freezeRollingContext({systemPrompt:'全片共用指令',knowledge:[],director:true,named:true});
  const frozen=readRollingContext(base,false);
  assert.equal(frozen.named,true);
  const previous=compileCommercePrompt({systemPrompt:'旧任务',knowledge:[],materialBindings:labels,configuredFields:{duration:90},userRequest:prompt});
  assert.doesNotMatch(readRollingContext(previous,true).systemPrompt,/TOKEN_|90/);
  assert.throws(()=>readRollingContext('无分隔的旧数据',true));
  assert.throws(()=>checkedVideoPlan([],'@角色1'));
  assert.throws(()=>checkedVideoPlan(refs.map(info),'@声音2'));
  assert.throws(()=>assertRollingTailFrameCapacity(capabilities,[info(refs[0])],[{slot:'first-frame'}]));
  assert.throws(()=>assertVideoReferenceCapabilities(capabilities,refs.map(info),[...refs,{slot:'last-frame'}]));
  await assert.rejects(resolveVideoFiles([refs[0],refs[0]],async r=>info(r)),/重复/);
  let count=0;
  for(const seconds of [15,30]){
    const plan=Array<number>(90/seconds).fill(seconds);
    const parent={id:'offline',input:{...input,rollingPlan:{segments:plan}}};
    const preview=preflightRollingJob(parent);
    assert.throws(()=>rollingSegmentInput(parent,1),/尾帧/);
    assert.throws(()=>preflightRollingJob({input:{...parent.input,duration:75}}),/时长/);
    assert.throws(()=>preflightRollingJob({input:{...parent.input,prompt:prompt.replace('15-30s','16-30s')}}),/时间轴/);
    assert.throws(()=>preflightRollingJob({input:{...parent.input,prompt:prompt.replace('镜头2：','镜头2缺失')}}),/正文|时间轴/);
    const edited=['素材 '+labels,'[镜头1 | 0-30s | 开头]','表演与台词','甲先到场','镜头2｜30-60s｜转折','乙随后到','镜头3｜60-90s｜收束','丙离开','保持与禁止','不能换脸'].join('\n');
    const middle=preflightRollingJob({input:{...parent.input,prompt:edited}})[30/seconds];
    assert.match(middle,/乙随后到/);assert.match(middle,/不能换脸/);assert.doesNotMatch(middle,/甲先到场|丙离开/);
    for(const i of plan.keys()){
      const child=rollingSegmentInput(parent,i,i?'tail-'+i:undefined);
      assert.equal(child.prompt,preview[i]);
      const files=child.references!.map(info);
      assertVideoReferenceCapabilities(capabilities,files,child.references);
      const named=checkedVideoPlan(files,child.prompt);
      assert.deepEqual(named.native.slice(0,6),['@图片1','@图片2','@图片3','@音频1','@图片4','@图片5']);
      if(i)assert.throws(()=>checkedVideoPlan(files,'@图片3'));
      const compiled=compileCommercePrompt({...frozen,userRequest:named.prompt,materialBindings:'',configuredFields:{duration:child.duration}});
      assert.match(compiled,/@图片3 主角/);assert.match(compiled,/@音频1 节奏/);assert.doesNotMatch(compiled,/@角色|@声音/);
      for(const k of shots.keys())assert.equal(compiled.includes('动作TOKEN_'+k),Math.floor(k*15/seconds)===i);
      const media=await resolveVideoFiles(files,async r=>r);
      const params=commerceVideoParameters(config,{prompt:compiled,duration:child.duration,aspectRatio:child.aspectRatio,resolutionTier:'720p',generateAudio:child.generateAudio},media,
        files.some(r=>r.slot==='first-frame'||r.slot==='last-frame'));
      const wire=doubaoSeedanceTaskBody(config,params);
      const content=wire.content as Array<{role:string;image_url?:{url:string};audio_url?:{url:string}}>;
      assert.deepEqual(content.filter(o=>o.role==='reference_image').map(o=>o.image_url?.url),files.filter(o=>o.type==='image/png').map(o=>o.url));
      assert.deepEqual(content.filter(o=>o.role==='reference_audio').map(o=>o.audio_url?.url),[info(refs[3]).url]);
      assert.equal(wire.duration,seconds);assert.equal(wire.generate_audio,true);
      assert.equal(content.some(o=>o.role==='last_frame'),false);
      count++;
    }
  }
  console.log({passed:count,originalInputs:refs.length,plans:['3x30','6x15'],network:0,orders:0});
}
main().catch(error=>{console.error(error);process.exitCode=1;});
