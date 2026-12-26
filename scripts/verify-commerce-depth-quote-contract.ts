import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {billingQuantity,quoteCost,quotePrice} from '../src/commerce/server/billing';
import {DEPTH_MODEL_CAPABILITY_REQUIREMENTS,DEPTH_PURPOSE,depthConfig,depthModelDurationOptions,validateDepthModel,type DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';
import {depthSourceSizeIssue,depthSettingsIssue,depthOptionHint,depthResolutions} from '../src/commerce/shared/depth-model-choice';
import {depthMemberUrl,depthMemberIssues,depthMemberModels} from '../src/commerce/shared/depth-member-catalog';
import {classifyDepthCloneModel,depthCloneProfilesForModels,validateSourceVideoDimensions} from '../src/commerce/server/depth-video-clone-model-profiles';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {gaoruiSeedanceNativeBody} from '../src/lib/gaorui-seedance-native-contract';
import type {VideoModelConfig} from '../src/lib/video-adapter';
import {toPublicModelId} from '../src/lib/public-model-dto';
import type {Model} from '../src/commerce/server/models';
import {resolveOperation} from '../src/commerce/server/operation-routing';
import {selectPrequoteModel,standardVideoModelReadiness,usesStandardVideoModelCatalog} from '../src/commerce/server/prequote-model-selection';

async function source(file:string){return fs.readFile(path.resolve(file),'utf8');}

async function main(){
 let passed=0;
 const check=(name:string,work:()=>void)=>{work();passed+=1;console.log(`PASS ${name}`);};
 const [server,claim,ui,workspace,routing,jobs,modelsApi,gateway,configuration,profilesSource]=await Promise.all([
  source('src/commerce/server/depth-video-clones.ts'),
  source('src/commerce/server/depth-video-clone-claim.ts'),
  source('src/commerce/components/commerce-agent/depth-video-clone-studio.tsx'),
  source('src/commerce/components/commerce-agent/workspace.tsx'),
  source('src/commerce/server/operation-routing.ts'),
  source('src/commerce/server/jobs.ts'),
  source('src/app/api/commerce/models/route.ts'),
  source('src/app/api/commerce-model-gateway/route.ts'),
   source('src/commerce/server/configuration-admin.ts'),
   source('src/commerce/server/depth-video-clone-model-profiles.ts'),
 ]);

 const {remixMethods}=await import('../src/commerce/components/commerce-agent/remix-start');
 const home=await source('src/features/commerce-studio/home.tsx'), chooser=await source('src/commerce/components/commerce-agent/remix-start.tsx');
 const model={publicPrice:2,costPrice:1,billingUnit:'per_use' as const};
 const planned={kind:'video' as const,duration:15,rollingPlan:{segments:[5,5,5]}};
 check('滚动生成按段计费',()=>{assert.equal(billingQuantity(planned,model),3);assert.equal(quoteCost(planned,model),3);assert.equal(quotePrice(planned,model),6);});
 check('按输出秒计费不重复乘段',()=>assert.equal(billingQuantity(planned,{billingUnit:'output_second'}),15));
 const snapshot={sessionId:'session',revision:1,source:{assetId:'source',sha256:'a',name:'source.mp4',type:'video/mp4',bytes:10,durationSeconds:20,startTimestampSeconds:0,width:1080,height:1920,fps:30,frameCount:600,hasAudioTrack:true},prepared:{id:'prepared',version:'v1',source:{} as never,clip:{sha256:'b',bytes:10,durationSeconds:10,hasAudioTrack:true},range:{mode:'leading' as const,start:0 as const,end:10},facts:{audioUnderstanding:'unknown' as const,sourceBlackSegments:[],clipBlackTail:false},createdAt:1},references:[{id:'person',slot:'person' as const,sha256:'c',name:'person.jpg',type:'image/jpeg',bytes:10}],config:{modelId:'model',duration:10,aspectRatio:'9:16',resolution:'720p',generateAudio:false,extraInstruction:'',mentions:{text:'',mentions:[]}}} as DepthSnapshot;snapshot.prepared.source=snapshot.source;
 const compatibleModel={id:'model',displayName:'Seedance fixture',kind:'video' as const,source:'main' as const,publicPrice:2,costPrice:1,billingUnit:'per_use' as const,configHash:'hash',capabilities:{available:true,executionSupported:true,supportsSourceVideoInput:true,supportsImageInput:true,maxReferenceImages:9,supportsAudioInput:true,maxReferenceAudios:3,supportsGenerateAudioToggle:true,durationMode:'discrete',nativeDurations:[4,5,6,7,8,9,10,11,12,13,14,15],aspectRatios:['9:16'],resolutionOptions:['720p']}} satisfies Model;
 check('按原片、商品及声音三个角色各传一次',()=>{
  const cfg={protocol_type:'gaorui_video',model_name:'seedance-2.0-fast'} as VideoModelConfig;
  const media={images:['https://example.com/product.png'],videos:['https://example.com/source.mp4'],audios:['https://example.com/speech.wav']};
  const base={prompt:'保留原片运镜',duration:4,aspectRatio:'9:16',generateAudio:true};
  assert.throws(()=>gaoruiSeedanceNativeBody(cfg,{...base,imageUrl:media.images[0],imageUrls:media.images,sourceVideoUrl:media.videos[0],audioUrl:media.audios[0],audioUrls:media.audios}),/INPUT_MODE_CONFLICT/);
  const body=gaoruiSeedanceNativeBody(cfg,commerceVideoParameters(cfg,base,media,false));
  assert.deepEqual(body.content.flatMap(row=>'role' in row?[row.role]:[]),['reference_image','reference_video','reference_audio']);
  assert.throws(()=>commerceVideoParameters(cfg,base,media,true),/BEFORE_DISPATCH/);
  const framed=commerceVideoParameters(cfg,base,{images:[...media.images,'https://example.com/end.png'],audios:[],videos:[]},true);
  assert.deepEqual(gaoruiSeedanceNativeBody(cfg,framed).content.flatMap(row=>'role' in row?[row.role]:[]),['first_frame','last_frame']);
  const fastSizeModel={...compatibleModel,id:toPublicModelId('video','gaorui-seedance-2-0-fast-video'),capabilities:{...compatibleModel.capabilities,supportsAudioInput:true,maxReferenceAudios:1}};
 check('Seedance Fast 按源片像素在报价前阻止不合规参考',()=>{
   const sized=(width:number,height:number)=>({...snapshot,source:{...snapshot.source,width,height}});
   assert.throws(()=>validateDepthModel(fastSizeModel,sized(512,288)),/512×288/u);
   assert.throws(()=>validateDepthModel(fastSizeModel,sized(480,640)),/总像素/u);
   assert.throws(()=>validateDepthModel(fastSizeModel,sized(4000,4000)),/总像素/u);
   assert.throws(()=>validateDepthModel(fastSizeModel,sized(1800,500)),/宽高比/u);
   validateDepthModel(fastSizeModel,sized(1280,720));
   validateDepthModel(fastSizeModel,sized(720,1280));
 });
 const fast={...compatibleModel,id:toPublicModelId('video','gaorui-seedance-2-0-fast-video')};
  assert.equal(classifyDepthCloneModel(fast),'seedance-2-0-fast');
  assert.equal(classifyDepthCloneModel({...fast,capabilities:{...fast.capabilities,supportsGenerateAudioToggle:false}}),null);
 });
 check('主站模型按真实能力通过深度复刻门禁',()=>assert.doesNotThrow(()=>validateDepthModel(compatibleModel,snapshot)));
 check('深度复刻只允许模型原生时长',()=>{assert.deepEqual(depthModelDurationOptions(compatibleModel.capabilities,12.8),[4,5,6,7,8,9,10,11,12]);assert.throws(()=>validateDepthModel({...compatibleModel,capabilities:{...compatibleModel.capabilities,nativeDurations:[5,15]}},snapshot),/原生时长/u);});
 check('深度复刻拒绝伪源视频模型',()=>assert.throws(()=>validateDepthModel({...compatibleModel,capabilities:{...compatibleModel.capabilities,supportsSourceVideoInput:false}},snapshot),/不支持源视频/u));
 check('深度复刻拒绝未验证声音开关',()=>assert.throws(()=>validateDepthModel({...compatibleModel,capabilities:{...compatibleModel.capabilities,supportsGenerateAudioToggle:false}},snapshot),/声音开关/u));
 check('深度复刻声音参考只在开声时核对音频能力',()=>{
  const voice={...snapshot,references:[...snapshot.references,{id:'voice',slot:'voice' as const,sha256:'d',name:'voice.mp3',type:'audio/mpeg',bytes:10}]};
  const noAudio={...compatibleModel,capabilities:{...compatibleModel.capabilities,supportsAudioInput:false}};
  assert.throws(()=>validateDepthModel(noAudio,{...voice,config:{...voice.config,generateAudio:true}}),/声音参考/u);
  assert.doesNotThrow(()=>validateDepthModel(noAudio,{...voice,config:{...voice.config,generateAudio:false}}));
  assert.equal(voice.references.at(-1)?.id,'voice');
 });
 check('深度复刻接受对标画幅并允许环境图作为替换素材',()=>{assert.equal(depthConfig({...snapshot.config,aspectRatio:'21:9'}).aspectRatio,'21:9');assert.match(server,/activeRefs=s\.config\.generateAudio===false\?s\.references\.filter\(r=>r\.slot!=='voice'\):s\.references/u);assert.match(server,/validateDepthRemix\(s\.config,activeRefs,true\)/u);assert.doesNotMatch(server,/slot==='person'\|\|r\.slot==='product'/u);assert.match(ui,/hasRequiredReplacement=imageIds\.length>0/u);});
 check('深度复刻只按已审核模型家族与真实能力绑定',()=>{const seedance={...compatibleModel,displayName:'Seedance 2.5',modelName:'doubao-seedance-2-5-260628'};assert.equal(classifyDepthCloneModel(seedance),'benchmark-seedance-2-5');assert.equal(classifyDepthCloneModel({...compatibleModel,displayName:'Omni Video Edit',modelName:'omni-video-edit'}),null);assert.equal(classifyDepthCloneModel({...compatibleModel,displayName:'Wan 3.0',modelName:'wan3.0-video'}),null);assert.equal(classifyDepthCloneModel({...compatibleModel,displayName:'MiniMax H3 多图',modelName:'MiniMax-H3',capabilities:{...compatibleModel.capabilities,supportsSourceVideoInput:false,maxReferenceImages:9}}),null);const h3Ref2va={...compatibleModel,displayName:'MiniMax H3 Ref2VA',modelName:'MiniMax-H3-Ref2VA',capabilities:{...compatibleModel.capabilities,maxReferenceImages:9,maxReferenceVideos:3,maxReferenceAudios:3,maxReferenceFiles:12,audioRequiresVisualReference:true}};assert.equal(classifyDepthCloneModel(h3Ref2va),'value-minimax-h3-ref2va');assert.equal(classifyDepthCloneModel({...h3Ref2va,capabilities:{...h3Ref2va.capabilities,maxReferenceFiles:11}}),null);});
 check('模型画像公开官方边界但不冒充分段执行',()=>{const values=depthCloneProfilesForModels([]);assert.deepEqual(values.map(value=>value.id),['benchmark-seedance-2-5','value-minimax-h3-ref2va']);assert.ok(values.every(value=>value.status==='missing'&&!value.durationPolicy.executionConnected));assert.deepEqual(values[0].durationPolicy.examples.find(value=>value.sourceSeconds===70)?.segmentSeconds,[20,20,15,15]);assert.deepEqual(values[1].durationPolicy.examples.find(value=>value.sourceSeconds===70)?.segmentSeconds,[14,14,14,14,14]);});
 check('深度复刻禁用语义错误的通用滚动生成',()=>{assert.doesNotMatch(server,/planSegments|rollingPlan/u);assert.match(jobs,/input\.purpose!==DEPTH_PURPOSE/u);});
 check('深度复刻报价先加载发布配置并检查付费就绪',()=>{assert.match(server,/quoteDepthClone[^\{]*\{await primePublishedCommerceConfiguration/u);assert.match(server,/assertPublishedCommercePaidJobsReady\(\)/u);});
 check('深度复刻报价强制模型哈希与当前专项验收',()=>{assert.match(server,/if\(!model\.configHash\)throw Error\('深度复刻模型配置哈希缺失/u);assert.match(server,/requireCommerceDepthCloneAcceptance\(model\)/u);});
 check('深度复刻报价保存发布与模型快照',()=>{assert.match(server,/modelId:model\.id,modelConfigHash:model\.configHash/u);assert.match(server,/releaseId:published\.releaseId,releaseVersion:published\.releaseVersion,manifestSha256:published\.manifestSha256/u);assert.match(claim,/modelConfigHash:string/u);});
 check('确认阶段重新核对发布版本模型与专项验收',()=>{assert.match(server,/confirmDepthClone[\s\S]*force:Boolean\(q\.releaseId\)/u);assert.match(server,/model\.configHash!==q\.modelConfigHash/u);assert.match(server,/depthRouteFingerprint\(q\.input\)!==q\.routeFingerprint/u);assert.match(server,/if\(published\)await requireCommerceDepthCloneAcceptance\(model\)/u);});
 check('报价只公开应付金额不泄露成本',()=>{assert.match(server,/return \{id:q\.id,modelName:memberModelTitle\(q\.modelName,model\.modelName\),payableTotal:q\.payableTotal,currency:'CNY'/u);assert.doesNotMatch(server,/return \{id:q\.id[^\n]+unitCost/u);});
 check('售价与零元门禁继续生效',()=>{assert.match(server,/payableTotal<estimatedTotalCost/u);assert.match(server,/explicitlyFree!==true/u);});
 check('普通视频可选用已配置目录模型，深度复刻仍使用专项发布路由',()=>{
   const cache=(globalThis as unknown as {commerceConfigurationCache:{value?:unknown}}).commerceConfigurationCache;
   const previous=cache.value;
   const shared=process.env.SHARED_CONFIGURATION_ENABLED;
   const primary='gaorui-seedance-2-0-fast-video';
   const fallback='gaorui-seedance-2-0-mini';
   const legacy=toPublicModelId('video','magi-2-ssa');
   process.env.SHARED_CONFIGURATION_ENABLED='1';
   const policy={modelKind:'video',version:2,label:'视频生成',primaryModelId:primary,fallbackModelIds:[fallback,legacy],capabilityRequirements:{},userSelectable:true};
   cache.value={cards:[],defaultModels:{video:primary},routes:[{...policy,operationId:'video.generate'},{...policy,operationId:DEPTH_PURPOSE}]};
   try {
     const wanId=toPublicModelId('video','wan3.0-video');
     const wan:Model={id:wanId,kind:'video',source:'main',modelName:'wan3.0-video',displayName:'Wan 3.0',
       configHash:'a'.repeat(64),costPrice:1,publicPrice:2,billingUnit:'output_second',capabilities:{available:true,executionSupported:true}};
     const standard=resolveOperation({kind:'video',modelId:wanId});
     assert.ok(usesStandardVideoModelCatalog(standard));
     assert.equal(selectPrequoteModel(standard,[wan],{requireStandardVideoCatalog:true}).model.id,wanId);
     for(const row of [{...wan,billingUnit:'per_use' as const},{...wan,billingUnit:'token' as const},{...wan,source:'custom' as const},{...wan,modelName:'unknown-model'},{...wan,configHash:''},
       {...wan,publicPrice:0},{...wan,capabilities:{...wan.capabilities,executionSupported:false}}]){
       assert.equal(standardVideoModelReadiness(row).ready,false);
       assert.throws(()=>selectPrequoteModel(standard,[row],{requireStandardVideoCatalog:true}),/此功能没有可报价的模型/u);
     }
     for (const modelId of [primary,toPublicModelId('video',primary),toPublicModelId('video',fallback),legacy]) {
       const depth=resolveOperation({kind:'video',purpose:DEPTH_PURPOSE,modelId});
       assert.equal(depth.modelId,modelId);
       assert.equal(usesStandardVideoModelCatalog(depth),false);
     }
     assert.throws(()=>resolveOperation({kind:'video',purpose:DEPTH_PURPOSE,modelId:wanId}),/尚未发布用于此功能/u);
     assert.throws(()=>resolveOperation({kind:'video',purpose:DEPTH_PURPOSE,modelId:toPublicModelId('video',legacy)}),/尚未发布用于此功能/u);
   } finally {
     cache.value=previous;
     if(shared===undefined)delete process.env.SHARED_CONFIGURATION_ENABLED;
     else process.env.SHARED_CONFIGURATION_ENABLED=shared;
   }
 });
 check('深度复刻发布路由固定要求源视频图片与声音开关',()=>{assert.deepEqual(DEPTH_MODEL_CAPABILITY_REQUIREMENTS,{supportsSourceVideoInput:true,supportsImageInput:true,supportsGenerateAudioToggle:true});assert.match(routing,/capabilityRequirements: DEPTH_MODEL_CAPABILITY_REQUIREMENTS/u);assert.match(configuration,/fixedOperationRequirements/u);});
 check('模型目录按深度复刻画像标注不兼容原因',()=>{assert.match(modelsApi,/operationId===DEPTH_PURPOSE/u);assert.match(modelsApi,/classifyDepthCloneModel/u);assert.match(modelsApi,/depthCloneProfilesForModels/u);assert.match(modelsApi,/未绑定已审核的源视频复刻方案/u);assert.match(modelsApi,/不支持源视频复刻/u);assert.match(modelsApi,/声音开关传输尚未验证/u);assert.doesNotMatch(profilesSource,/label:\s*['"][^'"]*(高瑞|渠道|豆包|对标复刻|性价比)/u);
   assert.deepEqual(depthCloneProfilesForModels([]).map(({id,label,role})=>({id,label,role})),[
     {id:'benchmark-seedance-2-5',label:'Seedance 2.5',role:'benchmark'},
     {id:'value-minimax-h3-ref2va',label:'MiniMax H3 Ref2VA',role:'value'},
   ]);});
 check('声音开关能力由真实适配器派生且不进入配置哈希',()=>{assert.match(gateway,/supportsCommerceGenerateAudioToggle/u);assert.match(gateway,/secure_skill_doubao_seedance/u);const hashExpression=gateway.match(/const configHash =[^\n]+/u)?.[0]||'';assert.doesNotMatch(hashExpression,/supportsGenerateAudioToggle/u);});
 check('复刻前后台按同一发布目录及素材数量读取模型',()=>{
   const url=new URL(depthMemberUrl({images:2,voice:true,aspectRatio:'9:16',resolution:'720p',duration:10,
     source:{width:720,height:1280,durationSeconds:15.04}}),'http://localhost');
   assert.equal(url.pathname,'/api/commerce/models');
   assert.deepEqual(Object.fromEntries(url.searchParams),{kind:'video',operationId:DEPTH_PURPOSE,surface:'remix',sourceVideos:'1',
     referenceImages:'2',referenceAudios:'1',generateAudioToggle:'1',aspectRatio:'9:16',resolution:'720p',duration:'10',
     sourceWidth:'720',sourceHeight:'1280',sourceSeconds:'15.04'});
   assert.match(ui,/depthMemberUrl\(catalogInput\)/);
 });
 check('复刻候选按原片实际大小拦截，和报价共用一条规则',()=>{
   const small={width:400,height:400};
   const reason=depthSourceSizeIssue('seedance-2-0-fast',small);
   assert.match(reason,/400×400/u);
   assert.throws(()=>validateSourceVideoDimensions('seedance-2-0-fast',400,400),{message:reason});
   assert.equal(depthSourceSizeIssue('seedance-2-0-fast',{width:720,height:1280}),'');
   assert.equal(depthSourceSizeIssue('seedance-2-0-fast',undefined),'');
   assert.equal(depthSourceSizeIssue('value-minimax-h3-ref2va',small),'');
   const input={images:1,voice:false,aspectRatio:'9:16',resolution:'720p',duration:5,source:{...small,durationSeconds:15}};
   assert.equal(depthMemberIssues({id:'fast',displayName:'Fast',depthCloneProfileId:'seedance-2-0-fast',capabilities:{}},input,true).material,reason);
   assert.match(ui,/depthMemberIssues\(model,catalogInput,config.generateAudio\)/);
   assert.match(ui,/materialIssues\.get\(chosenModel\.id\)/u);
 });
 check('复刻菜单过滤不符合素材与规格的模型，保留调整设置的入口',()=>{
   const model={generationReady:true,capabilities:{resolutionOptions:['720p'],aspectRatios:['9:16']},memberPrice:'¥0.2/秒'};
   const saved={resolution:'480p',aspectRatio:'9:16',duration:10};
   const issue=depthSettingsIssue(model,saved,[10]);
   assert.match(issue,/720p/);
   assert.equal(depthOptionHint(model,'480p','',issue),issue);
   assert.equal(depthOptionHint(model,'480p','',issue,false),issue);
   const fits={...saved,resolution:'720p'};
   assert.equal(depthSettingsIssue(model,fits,[10]),'');
   assert.equal(depthOptionHint(model,'720p','',''),'¥0.2/秒');
   assert.match(depthSettingsIssue(model,{...fits,aspectRatio:'1:1'},[10]),/画幅/u);
   assert.match(depthSettingsIssue(model,fits,[4,5]),/时长/u);
   assert.equal(depthSettingsIssue(model,{...fits,duration:null},[10]),'');
   assert.match(ui,/!materialIssues\.get\(m\.id\)&&!settingsIssues\.get\(m\.id\)/u);
   assert.match(ui,/const profileModels=models\.filter/u);
   assert.match(ui,/images:imageIds\.length,voice:hasVoice/u);
   assert.match(ui,/loadedCatalog===catalogUrl\?catalogModels:\[\]/u);
   assert.match(ui,/nativeDurations\.length\?options\.nativeDurations/u);
   assert.match(ui,/document\.addEventListener\('visibilitychange',refresh\)/u);
   assert.match(ui,/setInterval\(refresh,30000\)/u);
 });
 check('复刻候选分档报价缺失时不回退默认价，双向按秒单价和暂停原因正确',()=>{
   const model={generationReady:true,capabilities:{billsInputVideoSeconds:true,resolutionOptions:['480p','720p','1080p']},
     memberBilling:{resolutionPrices:{'720p':0.9,'1080p':0},inputVideoPriceFactor:0.6},memberPrice:'¥0.9/秒'};
   assert.deepEqual(depthResolutions(model),['720p']);
   assert.equal(depthOptionHint(model,'720p','',''),'成片 ¥0.90/秒，原片 ¥0.54/秒');
   assert.doesNotMatch(depthOptionHint(model,'480p','',''),/¥/u);
   const pending={...model,generationReady:false,acceptancePending:true};
   assert.equal(depthOptionHint(pending,'720p','',''),'请重新选择可用模型');
   assert.equal(depthOptionHint({...pending,readinessMessage:'上游额度不足，暂停生成'},'720p','',''),'请重新选择可用模型');
   assert.equal(depthOptionHint({...model,fundingPending:true},'720p','',''),'待核额度');
   assert.doesNotMatch(ui,/pausedModels|复刻暂未开放|上游额度不足/u);
   const ready={...model,id:'ready',displayName:'Ready',depthCloneProfileId:'fast',memberBilling:{...model.memberBilling,unit:'output_second'}};
   assert.deepEqual(depthMemberModels({models:[ready,{...ready,acceptancePending:true},{...ready,fundingPending:true},
     {...ready,id:'checking'},{...ready,generationReady:false},{...ready,modeCompatible:false},{...ready,selectionCompatible:false},
     {...ready,depthCloneProfileId:null},{...ready,memberPrice:''}],depthFundingPendingIds:['checking']}),[ready]);
   assert.match(ui,/depthMemberModels\(catalog\)/);
   assert.match(ui,/candidates\.find\(m=>m\.depthCloneProfileId==='seedance-2-0-fast'\)/);
 });
 check('切换模型不重写画幅、分辨率、时长或分镜时间表',()=>{
   const picker=ui.slice(ui.indexOf('function selectModel('),ui.indexOf('const imageIds=depthImageIds('));
   assert.ok(picker.includes('change({...config,modelId})'));
   assert.doesNotMatch(picker,/duration:|resolution:|aspectRatio:|shotTiming:/);
   assert.equal(ui.split('不可用，请重选').length-1,3);
 });
 check('深度复刻页面只呈现已审核画像与长视频边界',()=>{assert.match(ui,/上传或从素材库选择原视频/u);for(const role of ['product','person','background','voice'])assert.match(ui,new RegExp(`'${role}'`));assert.match(ui,/aria-label="深度复刻模型"/u);assert.match(ui,/aria-label="深度复刻时长"/u);assert.match(ui,/benchmark-seedance-2-5/u);assert.match(ui,/value-minimax-h3-ref2va/u);assert.match(ui,/boundProfiles=profiles\.filter\(profile=>profileModels\.some/u);
   // The pool can contain multiple eligible models with no static profile.
   // The picker and the details panel must cover the same model IDs.
   const details=ui.slice(ui.indexOf('className="ca-depth-model-list"'),ui.indexOf('{chosenModel&&!selectedProfile'));
   assert.match(details,/profileModels\.map\(model=>/u);
   assert.match(details,/boundProfiles\.find\(item=>item\.boundModelId===model\.id\)/u);
   assert.match(details,/profile\?\.label\|\|model\.displayName/u);
   assert.match(details,/disabled=\{disabled\|\|!modelSelectable\}/u);
   assert.match(details,/selectModel\(model\.id\)/u);
   assert.match(ui,/m\.generationReady&&!m\.fundingPending&&!materialIssues\.get\(m\.id\)/u);
   assert.match(ui,/模型能力与长视频边界/u);assert.match(ui,/selectedProfile\.durationPolicy\.examples\.map/u);assert.match(ui,/selectedProfile\.durationPolicy\.note/u);assert.match(ui,/modelSelectable&&!config\.modelId/);assert.doesNotMatch(ui,/<strong>Seedance 2.5<\/strong>|<strong>MiniMax H3 Ref2VA<\/strong>/u);assert.match(ui,/此工具仅显示支持原片参考的模型/u);assert.doesNotMatch(ui,/当前生成准入|生成验收中|正确模型尚未接通/u);assert.match(ui,/disabled=\{!canGenerate\}/u);});
 check('首页复刻菜单支持空白进入和携带素材选择四种去向',()=>{
  assert.deepEqual(remixMethods.map(([name,,,route])=>[name,route]),[
   ['深度复刻','/toolbox/depth-video-clone'],['分镜复刻','/toolbox/depth-video-clone?mode=shots'],
   ['元素替换','/toolbox/depth-video-clone?mode=elements'],['超越复刻','/toolbox/depth-video-clone?mode=original'],
  ]);
  assert.ok(home.includes("id==='replicate'&&(p.prompt.trim()||p.hasAssets)"));
  assert.ok(home.includes("p.choose('replicate',mode)")&&home.includes('remixMethods.map'));
  assert.ok(workspace.includes("chooser?path+'?choose=1'")&&workspace.includes("method==='depth'?path:")&&workspace.includes("path+'?mode='+method"));
  assert.ok(ui.includes('showMethodsOnEntry')&&chooser.includes('go(methods[index][3])'));
  assert.equal(workspace.split('首页 → 爆款裂变 → 深度复刻').length-1,2);
  assert.doesNotMatch(workspace,/复刻原视频|className="ca-depth-entry"/u);
 });
 check('复刻按秒报价成功交付后扣款，按用量报价保留预留上限',()=>{
  assert.match(ui,/本次报价 ¥\{quote\.payableTotal\.toFixed\(4\)\}/u);
  assert.match(ui,/确认报价并生成/u);
  assert.match(ui,/成片成功交付后按报价从主站现金钱包扣款，生成失败不扣款/u);
  assert.match(ui,/quote\.maxChargeYuan\?'确认后从主站现金钱包预留上限金额/u);
  assert.match(ui,/确认上限 ¥\{quote\.maxChargeYuan\.toFixed\(2\)\} 并生成/u);
  assert.doesNotMatch(ui,/按锁定报价预扣|确认支付 ¥|供应商实际用量结算|参考费用/u);
 });

 console.log(JSON.stringify({passed,networkCalls:0,paidCalls:0,databaseWrites:0}));
}

main().catch((error)=>{console.error(error);process.exitCode=1;});
