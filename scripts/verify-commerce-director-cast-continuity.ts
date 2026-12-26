import assert from 'node:assert/strict';
import type { DirectorTurnContext } from '../src/commerce/server/director-conversation-schema';
import { directorCastContinuity } from '../src/commerce/server/director-cast-continuity';
import { parseDirectorOutput } from '../src/commerce/server/director-output';
import { compileCommercePrompt } from '../src/commerce/server/prompt-compiler';
import type { CommerceCardVersion } from '../src/commerce/shared/configuration-types';

const turn: DirectorTurnContext = {
  conversationId:'conversation', operationId:'director.turn-product', expectedScriptMessageId:null,
  settings:{skillKey:'turn-product',selections:{},spokenLanguage:'中文',durationSeconds:15,generateAudio:true},
  references:[{id:'bag',slot:'reference_1',type:'image/jpeg'}],outputProtocol:'director-script/v2',
};
const actor = {id:'店员',identity:'成年书店店员',appearance:'',wardrobe:'',relationships:'为顾客装书',continuity:'站在柜台一侧'};
const raw = JSON.stringify({
  schema:turn.outputProtocol,replyType:'script',skillKey:turn.settings.skillKey,durationSeconds:15,
  spokenLanguage:'中文',generateAudio:true,questions:[],
  script:{
    title:'书店打烊',creativeDirection:'根据实物改主意',factLedger:[{source:'user',fact:'折叠购物袋',evidence:'商家提供'}],
    story:'店员看到购物袋后收起纸袋',setting:'书店柜台',characters:[actor],
    materials:[{referenceNumber:1,observation:'方形收纳状态',inherit:['图案'],exclude:['白底']}],
    productContinuity:['只有一只购物袋'],conversionClose:'收回纸袋',
    shots:[{id:'镜头1｜改主意',start:0,end:15,visual:'店员见参考1被打开，收回纸袋',camera:'固定近景',referenceNumbers:[1],speech:'',ambient:'书店底声',foley:'翻纸声',music:''}],
    preserve:['同一只袋'],forbid:['不要字幕'],
  },
});
const validate=(text:string)=>parseDirectorOutput(text,turn.settings,turn.references,turn.outputProtocol);
const normalize=(text:string,t=turn,brief='在柜台只拍两人和一只购物袋')=>directorCastContinuity(text,t,brief);
assert.throws(()=>validate(raw),/人物外观/);
const normalized=normalize(raw);
const rechecked=validate(normalized).script!;
assert.equal(rechecked.characters![0].appearance,'保持首次出镜时的相貌');
assert.equal(rechecked.characters![0].wardrobe,'沿用首次出镜的服装');
assert.deepEqual({...JSON.parse(normalized).script,characters:[actor]},JSON.parse(raw).script);
assert.equal(normalize(normalized),normalized);
const partial=raw.replace('"appearance":""','"appearance":"短发"');
assert.equal(validate(normalize(partial)).script!.characters![0].appearance,'短发');
for (const brief of ['@图片1只参考脸','穿蓝色衬衫','按照片的造型','use the portrait for her face']) {
  assert.equal(normalize(raw,turn,brief),raw);
}
for (const patch of [
  {expectedScriptMessageId:'published'}, {outputProtocol:'director-script/v1' as const},
  {references:[{id:'base',slot:'character'}]}, {references:[{id:'base',slot:'reference_1',sceneRole:'character' as const}]},
  {settings:{...turn.settings,selections:{style:'造型'}}},
]) assert.equal(normalize(raw,{...turn,...patch}),raw);
for(const invalid of [
  raw.replace('方形收纳状态','按人像还原脸部'),raw.replace('"appearance":"",',''),
  raw.replace('"appearance":""','"appearance":null'),raw.replace('"wardrobe":""','"wardrobe":42'),
  raw.replace('"wardrobe":""','"wardrobe":"'+ ' '.repeat(1001)+'"'),raw.replace('成年书店店员',''),
  raw.replace('站在柜台一侧',''),raw.slice(0,-1),
]) {
  assert.equal(normalize(invalid),invalid);
  assert.throws(()=>validate(invalid));
}
for(const invalid of [
  raw.replace('"referenceNumbers":[1]','"referenceNumbers":[99]'),
  raw.replace('"start":0','"start":1'),raw.replace('"end":15','"end":16'),
  raw.replace('"ambient":"书店底声"','"ambient":false'),raw.replace('"relationships":"为顾客装书"','"relationships":""'),
]) assert.throws(()=>validate(normalize(invalid)));
const base={systemPrompt:'原卡正文与回稿协议',knowledge:[],userRequest:'本轮请求',materialBindings:'商品图',configuredFields:{}};
const v2=compileCommercePrompt({...base,card:{executorType:'director',outputContract:{schema:'director-script/v2'},qualityRules:[]} as unknown as CommerceCardVersion});
assert(v2.includes(base.systemPrompt)&&v2.includes('非空短句')&&v2.includes('紧凑 JSON')&&v2.includes('保留未改部分'));
assert(!compileCommercePrompt(base).includes('紧凑 JSON'));
console.log('PASS: director V2 cast continuity, original output, constrained roles, revisions, media, timeline, audio and compact instructions');
