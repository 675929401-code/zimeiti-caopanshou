import assert from 'node:assert/strict';
import {reviewSpokenSpec} from '../src/commerce/shared/director-spec-review';
import type {DirectorScriptShot} from '../src/commerce/server/director-conversation-schema';

const shot=(visual:string,speech:string):DirectorScriptShot=>({id:'镜头',start:0,end:3,visual,speech,camera:'',referenceNumbers:[1],ambient:'',foley:'',music:''});
const review=(observation:string,visual:string,speech:string)=>reviewSpokenSpec({materials:[{referenceNumber:1,observation,inherit:[],exclude:[]}],shots:[shot('同一机位。',''),shot(visual,speech)]});
const page='商品 CY-37B，单瓶 365 mL，另售 480 mL。';
for(const spoken of ['四百八十毫升','四八零毫升','480 mL','４８０ｍＬ','0.48 升','零点四八升']){
  const result=review(page,'手指停在“365 mL”下方。','顾客说的是'+spoken+'吗？');
  assert.equal(result?.visible,'365 mL');
  assert.equal(result.shot,2);
  assert.match(result.suggestion,/^只改第2镜/);
}
assert.ok(review('500克，2千克','图上标出500 g','两公斤吗？'));
assert.ok(review('500克，1.5kg','图上标出500克','一千五百克吗？'));
assert.equal(review('0.5升，500mL','500毫升','半升装，五百毫升。'),undefined);
assert.equal(review('500克，250毫升','250毫升','五百克'),undefined);
assert.equal(review(page,'365 mL','三百六十五毫升'),undefined);
assert.equal(review(page,'365 mL','第480号。'),undefined);
assert.equal(review(page,'365 mL',''),undefined);
assert.equal(review(page,'没有参数','四百八十毫升'),undefined);
assert.equal(review('产品信息不全','365 mL','四百八十毫升'),undefined);
assert.equal(reviewSpokenSpec(null),undefined);
console.log(JSON.stringify({checks:16,network:0,scope:'mixed specifications, spoken numbers and unit conversions'}));
