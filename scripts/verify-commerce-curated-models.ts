import {priceReadiness} from '../src/commerce/server/prequote-model-selection';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {toPublicModelId} from '../src/lib/public-model-dto';
import {getImageModelCapabilities} from '../src/lib/image-model-capabilities';
import {validateImageOutputSettings} from '../src/commerce/image-input-contract';
import {commerceImageRates,commerceUnitRate} from '../src/commerce/server/main-site-model-pricing';
import {
  assertCuratedMainCatalogExecutionReady,
  classifyCommerceCuratedModel,
  commerceCuratedProfilesForModels,
  curatedMainCatalogExecutionReadiness,
  curatedModelPriority,
  isCuratedConfigurationSelectable,
  usesCuratedMainCatalogDirectExecution,
} from '../src/commerce/server/commerce-curated-model-profiles';
import {modelMatchesIdentifier,type Kind,type Model} from '../src/commerce/server/models';

const fixture=(kind:Kind,id:string,displayName:string,modelName?:string,provider?:string):Model=>({
  id,internalModelId:id,displayName,modelName,provider,kind,source:'main',publicPrice:1,costPrice:0.5,
  billingUnit:'per_use',configHash:'a'.repeat(64),capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true},
});

async function source(file:string){return fs.readFile(path.resolve(file),'utf8');}

async function main(){
  let passed=0;
  const check=(name:string,work:()=>void)=>{work();passed+=1;console.log(`PASS ${name}`);};
  const claude=fixture('agent','3a998bfc-aab4-4f8f-9128-b27498894a7b','Claude Sonnet 4.6','claude-sonnet-4-6');
  const sol=fixture('agent','9b177ccc-4afc-4d49-96bb-fdd01f09bf89','GPT-5.6-Sol','gpt-5.6-sol');
  const sol61=fixture('agent','76b48548-6542-4908-a9f7-10835d2528bb','GPT-6.1 Sol','gpt-6.1-sol');
  const seedream=fixture('image','cover-model-seedream-5-pro','豆包 Seedream 5.0 Pro','doubao-seedream-5-0-pro-260628','volcengine');
  const seedream55=fixture('image','pending-cover-model-7066e4fb-d986-4d6d-a173-3a7e94c34abc','豆包 Seedream 5.5','doubao-seedream-5-5-261028','lconai');
  check('豆包 5.5 绑定到经过参考图实调的主站渠道，且保留与 5.0 分开的模型身份',()=>{
    assert.equal(classifyCommerceCuratedModel(seedream55),'image-seedream-5-5');
    assert.equal(classifyCommerceCuratedModel({...seedream55,modelName:seedream.modelName}),null);
    assert.equal(classifyCommerceCuratedModel({...seedream55,provider:'volcengine'}),null);
    assert.equal(curatedMainCatalogExecutionReadiness(seedream55).ready,true);
  });
  const gpt2=fixture('image','gpt-image-2-chA-1','GPT Image 2','gpt-image-2','openai_compat');
  const sunburst=fixture('image','pending-cover-model-1789125082114-2ea1a1e15b37','GPT Image 2.5 Sunburst','gpt-image-2.5-sunburst','openai_compat');
  const flare=fixture('image','pending-cover-model-1789125219296-147da9a502d5','GPT Image 2.5 Flare','gpt-image-2.5-flare','openai_compat');
  const banana=fixture('image','gemini-3-1-flash-image-chA','Nano Banana 2','gemini-3.1-flash-image','secure_skill_chat');

  check('Claude 与 GPT 文本渠道按稳定身份匹配',()=>{
    assert.equal(classifyCommerceCuratedModel(claude),'agent-claude-sonnet-4-6');
    assert.equal(classifyCommerceCuratedModel(sol),'agent-gpt-5-6-sol');
    assert.equal(classifyCommerceCuratedModel(sol61),'agent-gpt-6-1-sol');
    assert.equal(isCuratedConfigurationSelectable('agent',toPublicModelId('llm',sol61.id)),true);
    assert.equal(classifyCommerceCuratedModel({...sol61,id:'b2d69050-308f-4aa0-bc98-418a0c2a3f5f',internalModelId:'b2d69050-308f-4aa0-bc98-418a0c2a3f5f'}),null);
    assert.equal(classifyCommerceCuratedModel(fixture('agent','different-max-channel','Claude Max','claude-sonnet-4-6')),null);
    assert.equal(classifyCommerceCuratedModel(fixture('agent','different-story-channel','Sol 长输出','gpt-5.6-sol')),null);
  });
  check('管理员可为编导选中模型池中启用的 Claude Opus 5.5',()=>{
    const id='3af4f2e6-a51f-44f6-ad17-9e6412147c81';
    const opus=fixture('agent',id,'Claude Opus 5.5','claude-opus-5-5');
    assert.equal(classifyCommerceCuratedModel(opus),'agent-claude-opus-5-5');
    assert.equal(isCuratedConfigurationSelectable('agent',toPublicModelId('llm',id)),true);
    assert.equal(classifyCommerceCuratedModel({...opus,modelName:'claude-sonnet-5-5'}),null);
    assert.equal(curatedMainCatalogExecutionReadiness({...opus,capabilities:{...opus.capabilities,credentialsConfigured:false}}).ready,false);
  });
  check('生图白名单绑定当前稳定内部身份',()=>{
    assert.deepEqual([seedream,gpt2,sunburst,banana].map(classifyCommerceCuratedModel),[
      'image-seedream-5-pro','image-gpt-image-2','image-gpt-image-2-5','image-nano-banana-2',
    ]);
  });
  check('已发布图片场景锁定的 Flash 图像模型须同时匹配目录身份、供应商和协议就绪状态',()=>{
    const bound=fixture('image','pending-cover-model-1789087566193-f4a5f4f1190f','Gemini 3.1 Flash Image','gemini-3.1-flash-image','lconai');
    assert.equal(classifyCommerceCuratedModel(bound),'image-gemini-3-1-flash');
    assert.equal(isCuratedConfigurationSelectable('image',toPublicModelId('cover',bound.id)),true);
    assert.equal(classifyCommerceCuratedModel({...bound,provider:'other'}),null);
    assert.equal(classifyCommerceCuratedModel({...bound,modelName:'gemini-3-pro-image'}),null);
    assert.equal(curatedMainCatalogExecutionReadiness({...bound,capabilities:{...bound.capabilities,protocolConfigured:false}}).ready,false);
  });
  check('已发布的 Lconai Flash 固定 4K SKU 能按原渠道身份报价，低分辨率仍拒绝',()=>{
    const protocol = {
      fixed_resolution_sku:true, resolution_options:['4K'], default_resolution:'4K',
      resolution_cost_prices:{'4K':0.16}, resolution_prices:{'4K':0.26},
    };
    const published = fixture('image','pending-cover-model-1789087566193-f4a5f4f1190f','Gemini 3.1 Flash Image','gemini-3.1-flash-image-4k','lconai');
    const resolution = getImageModelCapabilities({model_name:published.modelName,provider:published.provider,
      resolution_options:protocol.resolution_options,default_resolution:protocol.default_resolution});
    const image = {...published, capabilities:{...published.capabilities,...resolution},
      imageRates:commerceImageRates({api_protocol_config:protocol})};
    assert.equal(assertCuratedMainCatalogExecutionReady(image),'image-gemini-3-1-flash');
    assert.equal(classifyCommerceCuratedModel({...image,provider:'other'}),null);
    assert.equal(classifyCommerceCuratedModel({...image,id:'different-cover-channel',internalModelId:'different-cover-channel'}),null);
    assert.deepEqual(resolution.resolutionOptions,['4K']);
    assert.doesNotThrow(()=>validateImageOutputSettings(image.capabilities,'1:1','4K'));
    assert.throws(()=>validateImageOutputSettings(image.capabilities,'1:1','2K'),/分辨率/u);
    assert.equal(commerceUnitRate({kind:'image',resolution:'4K'},image,'sale'),0.26);
    assert.equal(commerceUnitRate({kind:'image',resolution:'4K'},image,'cost'),0.16);
  });
  check('同族 Flare 只作内部候补且不可由用户选择',()=>{
    assert.equal(classifyCommerceCuratedModel(flare),'image-gpt-image-2-5-flare-fallback');
    assert.equal(isCuratedConfigurationSelectable('image',flare.id),false);
  });
  check('Gemini 旗舰严格要求官方 gemini-3-pro-image 身份',()=>{
    assert.equal(classifyCommerceCuratedModel(fixture('image','legacy-gemini','Gemini 3.0','gemini-3.0-pro-image','lconai')),null);
    assert.equal(classifyCommerceCuratedModel(fixture('image','legacy-banana-pro','Nano Banana Pro','nano-banana-pro','lconai')),null);
    assert.equal(classifyCommerceCuratedModel(fixture('image','future-official','Gemini 3 Pro','gemini-3-pro-image','lconai')),null);
    assert.equal(isCuratedConfigurationSelectable('image','future-official'),false);
    assert.equal(classifyCommerceCuratedModel(fixture('image','pending-cover-model-1619d332-34dd-4628-9b5d-67d12f705b4a','gpt-image-2.6-sunburst','gpt-image-2.6-sunburst','toapis_images')),'image-gpt-image-2-6');
    assert.equal(classifyCommerceCuratedModel(fixture('image','pending-cover-model-e66e3c23-68b3-4516-8c00-2b6aa682672d','gemini-nano-banana-2.1','gemini-nano-banana-2.1','secure_skill_images')),'image-nano-banana-2-1');
    assert.equal(classifyCommerceCuratedModel(fixture('image','pending-cover-model-cfde692c-1f4a-4160-b8cd-9a4e8c8fbad5','gemini-3-pro-image','gemini-3-pro-image','secure_skill_images')),'image-gemini-3-pro-flagship');
  });
  check('公开模型 ID 由稳定内部 ID 动态派生而非硬编码',()=>{
    const publicClaude=toPublicModelId('llm',claude.id),publicSunburst=toPublicModelId('cover',sunburst.id);
    assert.equal(isCuratedConfigurationSelectable('agent',publicClaude),true);
    assert.equal(isCuratedConfigurationSelectable('image',publicSunburst),true);
    assert.equal(modelMatchesIdentifier({...claude,id:publicClaude},claude.id),true);
    assert.equal(modelMatchesIdentifier({...sunburst,id:publicSunburst},sunburst.id),true);
  });
  check('稳定 ID 若被重绑到错误 modelName 会被拒绝',()=>{
    assert.equal(classifyCommerceCuratedModel({...sunburst,modelName:'gpt-image-2.5-flare'}),null);
    assert.equal(classifyCommerceCuratedModel({...claude,modelName:'claude-sonnet-4-6-max'}),null);
  });
  check('用户只看到一个 GPT Image 2.5 产品项并看到 Gemini 待接入画像',()=>{
    const profiles=commerceCuratedProfilesForModels('image',[seedream,gpt2,sunburst,flare,banana]);
    assert.equal(profiles.find(item=>item.id==='image-gpt-image-2-5')?.userVisible,true);
    assert.equal(profiles.find(item=>item.id==='image-gpt-image-2-5-flare-fallback')?.userVisible,false);
    assert.equal(profiles.find(item=>item.id==='image-gemini-3-pro-flagship')?.status,'missing');
    assert.equal(profiles.find(item=>item.id==='image-gemini-3-pro-flagship')?.boundModelId,null);
    assert.doesNotMatch(profiles.filter(item=>item.userVisible).map(item=>item.statusMessage).join('\n'),/canary|验收/u);
  });
  check('默认优先级固定为 Claude；生图按是否有参考图固定排序',()=>{
    assert.ok(curatedModelPriority('agent-claude-sonnet-4-6')>curatedModelPriority('agent-gpt-5-6-sol'));
    assert.ok(curatedModelPriority('image-seedream-5-pro',0)>curatedModelPriority('image-gpt-image-2-5',0));
    assert.ok(curatedModelPriority('image-gpt-image-2-5',1)>curatedModelPriority('image-gpt-image-2',1));
    assert.ok(curatedModelPriority('image-gpt-image-2',1)>curatedModelPriority('image-nano-banana-2',1));
  });
  check('已启用主站白名单对话与生图模型无需额外 Commerce acceptance',()=>{
    for(const model of [claude,sol,seedream,gpt2,sunburst,banana]){
      assert.equal(curatedMainCatalogExecutionReadiness(model).ready,true);
      assert.doesNotThrow(()=>assertCuratedMainCatalogExecutionReady(model));
    }
    assert.equal(usesCuratedMainCatalogDirectExecution('agent'),true);
    assert.equal(usesCuratedMainCatalogDirectExecution('image'),true);
    assert.equal(usesCuratedMainCatalogDirectExecution('video'),false);
  });
  check('缺凭据、接口、协议或配置哈希时目录直通保持关闭',()=>{
    assert.equal(curatedMainCatalogExecutionReadiness({...claude,capabilities:{...claude.capabilities,credentialsConfigured:false}}).ready,false);
    assert.equal(curatedMainCatalogExecutionReadiness({...claude,capabilities:{...claude.capabilities,endpointConfigured:false}}).ready,false);
    assert.equal(curatedMainCatalogExecutionReadiness({...claude,capabilities:{...claude.capabilities,protocolConfigured:false}}).ready,false);
    assert.equal(curatedMainCatalogExecutionReadiness({...claude,configHash:''}).ready,false);
    assert.equal(curatedMainCatalogExecutionReadiness(flare).ready,false);
  });
  check('未精确绑定的视频模型不会进入 curated 目录直通',()=>{
    const seedance=fixture('video','seedance-pending','Seedance 2.5','doubao-seedance-2-5','secure_video');
    const h3=fixture('video','h3-ref2va-pending','MiniMax H3 Ref2VA','minimax-h3-ref2va','autodl');
    assert.equal(curatedMainCatalogExecutionReadiness(seedance).ready,false);
    assert.equal(curatedMainCatalogExecutionReadiness(h3).ready,false);
  });

  const [api,routing,quotes,jobs,gateway,configuration,workflows,agentPlans,detailSets,profilesSource]=await Promise.all([
    source('src/app/api/commerce/models/route.ts'),source('src/commerce/server/operation-routing.ts'),
    source('src/commerce/server/quotes.ts'),source('src/commerce/server/jobs.ts'),
    source('src/app/api/commerce-model-gateway/route.ts'),source('src/commerce/server/configuration-platform.ts'),
    source('src/commerce/server/workflows.ts'),source('src/commerce/server/agent-plans.ts'),
    source('src/commerce/server/detail-sets.ts'),source('src/commerce/server/commerce-curated-model-profiles.ts'),
  ]);
  check('参考视频按量报价仅对视频模型生效',()=>{
    const tokenRates={token_sale_prices_per_million:{'720p:reference_video':5,'720p:no_reference_video':3},
      token_cost_prices_per_million:{'720p:reference_video':4,'720p:no_reference_video':2}};
    for(const m of [claude,seedream])assert.equal(priceReadiness({...m,tokenRates,billingUnit:'token'},true).ready,false);
    const video={...fixture('video','video','测试视频'),tokenRates,billingUnit:'token' as const};
    assert.equal(priceReadiness(video).ready,false);
    assert.equal(priceReadiness(video,true).ready,true);
  });
  check('API 保持目录选择与付费生成准入分离',()=>{
    assert.match(api,/selectionAvailable/u);assert.match(api,/configurationSelectable/u);assert.match(api,/generationReady/u);
    assert.match(api,/commerceCuratedProfilesForModels/u);assert.match(api,/internalModelId:________/u);
    assert.match(api,/curatedMainCatalogExecutionReadiness/u);
    assert.match(api,/configurationReady:!lockedIssue&&!releaseIssue/u);assert.match(api,/lockedIds\.some\(id=>modelMatchesIdentifier\(model,id\)\)/u);assert.match(api,/const pricing=priceReadiness\(m,directVideoDirectory\|\|depthClone\)/u);
    assert.match(api,/usesCuratedMainCatalogDirectExecution\(kind\)\?policy\?\.userSelectable!==false/u);
    assert.match(api,/:curatedCandidates;/u);
  });
  const checkoutStorage = await source('src/commerce/server/checkout-receipt.ts');
  check('路由与报价拒绝白名单外模型并绑定公开模型快照',()=>{
    assert.match(checkoutStorage,/put\(quotes,quote\.id,quote\.owner,quote\)/u);
    const jobCreate=jobs.slice(jobs.indexOf('export async function createJob'));
    assert.match(routing,/所选模型不在带货 Agent 已审核白名单/u);
    assert.match(routing,/modelMatchesIdentifier\(requested,id\)/u);
    assert.match(quotes,/所选模型未通过带货 Agent 白名单身份核对/u);
    assert.ok(quotes.includes("quote.input.kind==='video'?{id:quote.modelId}"));
    assert.match(quotes,/model\.id !== quote\.modelId/u);
    assert.match(quotes,/required: sharedConfigurationRequired/u);assert.match(quotes,/if\(sharedConfigurationRequired\)assertPublishedCommercePaidJobsReady/u);
    assert.match(quotes,/if \(published && !catalogDirect && !standardVideoSelection\) await requireCommerceModelAcceptance/u);
    assert.match(quotes,/const published = currentPublishedCommerceConfiguration\(\)/u);
    assert.match(jobs,/classifyCommerceCuratedModel/u);
    assert.match(jobs,/sharedConfigurationRequired=!adminCanary&&!cardCanary&&!input\.rollingChild/u);
    assert.match(jobs,/if\(catalogDirect\)assertCuratedMainCatalogExecutionReady\(model\)/u);
    assert.match(jobs,/const published=currentPublishedCommerceConfiguration\(\)/u);
    const readyIndex = quotes.indexOf('if(catalogDirect)assertCuratedMainCatalogExecutionReady(model)');
    const saveIndex = quotes.indexOf('saveCheckout(quote,prior)');
    assert.ok(readyIndex >= 0 && saveIndex > readyIndex, '报价须在模型就绪检查通过后保存');
    assert.ok(jobCreate.indexOf('if(catalogDirect)assertCuratedMainCatalogExecutionReady(model)')<jobCreate.indexOf('return transaction(()=>'));
    assert.doesNotMatch(quotes,/if \(published && catalogDirect\) await requireCommerceModelAcceptance/u);
  });
  check('详情、计划与画布重试保留目录直通，并核验视频和固定文本的发布绑定',()=>{
    assert.match(detailSets,/assertCuratedMainCatalogExecutionReady\(model\)/u);
    assert.doesNotMatch(detailSets,/profitAmount:[^\r\n]*\.\.\.\(published\?/u);
    assert.match(agentPlans,/const needsPublishedVideo=value\.selected\.some/u);
    assert.match(agentPlans,/published=needsPublishedVideo\?currentPublishedCommerceConfiguration\(\):undefined/u);
    assert.match(workflows,/needsPublishedRoute=candidates\.some[^\r\n]*kind==='video'[^\r\n]*kind==='text'[^\r\n]*mode==='generate'/u);
    assert.match(workflows,/if\(needsPublishedRoute\)assertPublishedCommercePaidJobsReady\(\)/u);
    assert.match(workflows,/if\(fixedCanvasTextRoute\(route\)\)\{\s*if\(!currentPublishedCommerceConfiguration\(\)\|\|!fixedAssistModel\(model\)\)throw[^\r\n]*\s*await requireCommerceModelAcceptance\(model\)/u);
    assert.equal(workflows.match(/await verifyCanvasModel\(route,model(?:,true)?\)/gu)?.length,4,'报价、确认、重试和执行前都必须核验画布模型');
    assert.match(jobs,/fixedCanvas=!!canvasBill\?\.releaseId&&!!canvasBill.quoteId&&canvasBill.clientRequestId===input.requestId&&fixedCanvasTextRoute\(route,input.purpose\)/u);
    assert.match(workflows,/const direct=usesCuratedMainCatalogDirectExecution\(model.kind\);\s*if\(direct\)assertCuratedMainCatalogExecutionReady\(model\)/u);
    assert.match(workflows,/if\(published&&!catalogDirect\)await requireCommerceModelAcceptance/u);
    assert.match(workflows,/if\(route.selection==='user-selection'&&usesStandardVideoModelCatalog\(route\)\)\{\s*assertStandardVideoModelReady\(model,existingOrder\)/u);
    assert.match(jobs,/value.historySurface==='canvas'&&value.route\?\.selection==='user-selection'&&usesStandardVideoModelCatalog\(value.route\)\)assertStandardVideoModelReady\(current,true\)/u);
    assert.doesNotMatch(profilesSource,/pendingMessage:'[^']*(?:canary|验收)/u);
  });
  check('内部网关提供精确身份且公开模型 API 剥离内部字段',()=>{
    assert.match(gateway,/internalModelId:String\(config\?\.id\|\|''\)/u);
    assert.match(gateway,/modelName:String\(config\?\.model_name\|\|''\)/u);
    assert.match(gateway,/credentialsConfigured/u);
    assert.match(gateway,/endpointConfigured/u);
    assert.match(gateway,/protocolConfigured/u);
    assert.match(configuration,/isCuratedConfigurationSelectable/u);
  });
  console.log(JSON.stringify({passed,networkCalls:0,paidCalls:0,databaseWrites:0}));
}

main().catch(error=>{console.error(error);process.exitCode=1;});
