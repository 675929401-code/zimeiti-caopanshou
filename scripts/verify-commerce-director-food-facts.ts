import assert from 'node:assert/strict';
import {scanFacts,composeFactBrief,directorTextNeedsReview} from '../src/commerce/shared/product-facts';

const brief='@图片1只认摄影师的脸。@图片2是粉色整包。@图片3只认饼干的外形。另有一包作背景，白盘里只有三块完整饼干。开头三块沿斜线叠排。俯拍。不说口感、价格、销量或包装数量。';
const select=(s:string)=>scanFacts(s).map(r=>[r.field,r.value]);
assert.deepEqual(select(brief),[['quantity','1包']]);
assert.equal(directorTextNeedsReview(brief),false);
assert.equal(directorTextNeedsReview('竖屏近景，两块完整饼干，一块靠窗一块背光，桌面只有这两块、一包、一只白盘。'),false);
assert.deepEqual(select('@图片1只认脸，@图片3只取花纹，@角色２只负责动作，@音频1只作参考'),[]);
const ring='图一只看轮廓，图二只供核对外形。';
const wrist='表冠朝上。只有这一块表。别把壳边倒影拍成另一块。';
assert.deepEqual(select(wrist),[]);
assert.deepEqual(select('静物只拍一块腕表。表带清楚。售价一块钱。'),[['price','1元']]);
assert.deepEqual(select(wrist+'库存一块，售价一块。'),[['stock','1块'],['price','1元']]);
assert.equal(directorTextNeedsReview(wrist+'只要一块。'),true);
assert.equal(directorTextNeedsReview(wrist+'一块钱一只。'),true);
assert.equal(directorTextNeedsReview(wrist+'一块。'),true);
assert.deepEqual(select(ring),[]);
assert.deepEqual(select('一枚戒指。'+ring+'售价99元。'),[['quantity','1枚'],['price','99元']]);
assert.deepEqual(select('图片 ２ 只取布纹，图十只锁脸，图11只作参考。三只装。'),[['quantity','3只']]);
assert.deepEqual(select('图二只装，图中有2只猫，2只只要39元。'),[['quantity','2只'],['quantity','2只'],['quantity','2只'],['price','39元']]);
assert.equal(directorTextNeedsReview(ring+'下单看详情。'),false);
assert.equal(directorTextNeedsReview(ring+'下单买2只。'),true);
const priceEdit=composeFactBrief({version:1,original:ring+'售价99元。',refs:[],reads:{},choices:{price:{kind:'omit'}}});
assert.ok(priceEdit.includes(ring)&&!priceEdit.includes('99元'));
assert.deepEqual(select('@图片1 39元，@图片2 3只装'),[['price','39元'],['quantity','3只']]);
assert.deepEqual(select('图片里有3只装的礼盒，售价三块'),[['quantity','3只'],['price','3元']]);
assert.deepEqual(select('俯拍饼干，每包三块饼干，售价三块钱'),[['quantity','3块'],['price','3元']]);
assert.deepEqual(select('每盒2块巧克力，库存4块，单价5块'),[['quantity','2块'],['stock','4块'],['price','5元']]);
for(const term of ['@图片1只要三块钱','售价三块','原价39元','限购3包','数量2包','买一送一','每盒三块饼干','包装数量为3只','每份10元','库存三包','仅售3块','三块钱一包','3块','3块一个']){
  assert.equal(directorTextNeedsReview(brief+term),true,term);
}
const original='@图片1只取脸。@图片2 39元。镜头里有三块饼干，开头三块沿斜线叠排。';
const written=composeFactBrief({version:1,original,refs:[],reads:{},choices:{price:{kind:'omit'}}});
assert.ok(written.includes('@图片1只取脸')&&written.includes('@图片2')&&!written.includes('39元')&&written.includes('三块沿斜线'));
console.log('PASS: references, staged food, pack counts, prices, explicit offers and omissions');
