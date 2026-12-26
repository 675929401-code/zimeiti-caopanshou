import assert from 'node:assert/strict';
import { directorModelReadiness } from '../src/commerce/server/director-model-readiness';
import { billingConfigFromSettingsRows } from '../src/lib/billing';
import { buildSelectedModelBillingSnapshot } from '../src/lib/llm-billing';
import type { Model } from '../src/commerce/server/models';
import { createCardFromTemplate, type InheritedDirector } from '../src/commerce/shared/card-creation';
import { isCommerceRoleTarget, showCommerceTool } from '../src/commerce/shared/commerce-scope';
import { conversationLabel, directorReplyText, readableScript } from '../src/commerce/components/commerce-agent/reply-presentation';

async function verify(){
  const nonScript = {
    version:1, state:'needs_input', sourceContentHash:'a'.repeat(64), displayText:'请补充以下信息：\n\n1. 原答',
    reply:{schema:'director-script/v2',replyType:'needs_input',skillKey:'demo',durationSeconds:15,
      spokenLanguage:'中文',generateAudio:true,questions:['① 让观众先知道','② 等角色自己发现'],script:null}
  } as const;
  const answer = {...nonScript,reply:{...nonScript.reply,questions:[...nonScript.reply.questions]}};
  assert.equal(directorReplyText(answer),'① 让观众先知道\n\n② 等角色自己发现');
  assert.equal(directorReplyText({...answer,reply:{...answer.reply,questions:['周末能用吗？']}}),'周末能用吗？');
  assert.equal(directorReplyText({...answer,reply:undefined}),answer.displayText);
  assert.equal(directorReplyText({...answer,state:'ready',displayText:'原分镜'}),'原分镜');
  assert.equal(directorReplyText(undefined),undefined);
  const id='22a7c132-0fa2-4ce1-8995-f66bd3587143';
  const rate=buildSelectedModelBillingSnapshot(id,{
    id,model_name:'gpt-6.2-astra',token_billing_enabled:true,input_cost_per_million:2,
    output_cost_per_million:10,cached_cost_per_million:.2,profit_margin:40,
  },billingConfigFromSettingsRows([]));
  assert(rate);
  const model:Model={
    id,displayName:'GPT-6.2 Astra',modelName:'gpt-6.2-astra',provider:'secure_skill',internalModelId:id,
    kind:'agent',source:'main',publicPrice:0,costPrice:0,billingUnit:'token',configHash:'a'.repeat(64),
    capabilities:{credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true},
    directorPricing:rate,
  };
  assert(directorModelReadiness(model).ready);
  for(const invalid of [{enabled:false},{directorPricing:undefined},{configHash:''},{internalModelId:'unrelated'},
    {directorPricing:{...rate,priceSnapshot:{...rate.priceSnapshot,publicModelId:'other'}}}]){
    assert(!directorModelReadiness({...model,...invalid} as Model).ready);
  }
  const base={id:'base',executor_type:'director',display:{},prompt_version_id:'base-prompt',
    material_slots:[{id:'product',label:'图片',mediaTypes:['image'],minCount:0,maxCount:9}],
    model_policy:{operationId:'director.default-director'}};
  const fields:InheritedDirector={stableKey:'own-director',sceneTask:'own-scene',name:'商品短片',category:'带货',
    description:'商品镜头',icon:'',sortOrder:3,prompt:'拍摄商品',modelId:id,offerCharacter:true,productMinimum:1};
  const steps:string[]=[];
  const created=await createCardFromTemplate(base,fields,async(path,body)=>{
    steps.push(String(body.action||path));
    if(body.card){
      const card=body.card as {modelPolicy:{operationId:string};promptVersionId:string;materialSlots:{minCount:number;id:string}[]};
      assert.equal(card.modelPolicy.operationId,'director.own-director');
      assert.equal(card.promptVersionId,'');
      assert.equal(card.materialSlots[0].minCount,1);
      assert.equal(card.materialSlots[1].id,'character');
    }
    if(path==='prompts')assert.equal(body.promptKey,'director.own-director');
    if(body.action==='bind-director-prompt')assert.equal(body.promptVersionId,'prompts');
    if(path==='routes'){
      assert.equal(body.operationId,'director.own-director');
      assert.equal(body.primaryModelId,id);
      assert.deepEqual(body.fallbackModelIds,[]);
      assert.equal(body.userSelectable,false);
    }
    return {version:{id:path}};
  });
  assert(!created.issue);
  assert.deepEqual(steps,['cards','prompts','bind-director-prompt','routes']);
  assert.equal(base.material_slots[0].minCount,0);
  assert.equal(base.material_slots.length,1);
  assert(!isCommerceRoleTarget({key:'scene.old',alternate:true}));
  assert(!showCommerceTool('site-design')&&!showCommerceTool('sheet-analysis'));
  assert(isCommerceRoleTarget({key:'director.own-director'}));
  assert.equal(conversationLabel('## **商品短片**\n 分镜'),'商品短片 分镜');
  assert.equal(conversationLabel('  '),'新聊天');
  const code=['~~~text','画面：原文','~~~','| A | B |','|---|---|','| 画面 | 主体 |'].join('\n');
  assert.equal(readableScript(code),code);
  assert.equal(readableScript('**[镜头 2 · 3–6s]**\n画面：试穿\n配乐：轻快'),'### 镜头 2 · 3–6s\n**画面**：试穿\n**配乐**：轻快');
  assert.equal(readableScript('七、后期与声音执行\n- 口播'),'### 七、后期与声音执行\n- 口播');
  console.log('PASS 独立卡片、计价身份、入口筛选和回复排版');
}
void verify();
