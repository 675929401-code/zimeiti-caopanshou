import assert from 'node:assert/strict';
import {createImageReferenceDocument,reconcileImageReferenceDocument} from '../src/commerce/shared/image-reference-mentions';
import {homeTransferPlan} from '../src/features/commerce-studio/home-transfer';
import {commerceSkills,expertCatalog} from '../src/features/commerce-studio/member-skills';
import {scenarioPath} from '../src/features/commerce-studio/routes';
import {marketPath,resolveMarketEntry} from '../src/features/commerce-studio/skill-market-navigation';

const items=['character','reference','character','background','reference'].map((slot,i)=>({
  slot,name:'clipboard.png',id:'instance-'+i,type:'image/png',
}));
const refs=items.map(item=>({instanceId:item.id,assetId:null,name:item.name,slot:'reference'}));
const text='@图片3 做主角，@图片1 配角。仅售 @图片2 ，@图片4 背景，@图片5 道具。重复 @图片3';
const doc=createImageReferenceDocument(text,refs,['reference']);
assert.equal(homeTransferPlan(items,doc,'video').text,'@角色2 做主角，@角色1 配角。仅售 @图片1 ，@图片2 背景，@图片3 道具。重复 @角色2');
assert.deepEqual(homeTransferPlan(items,doc,'depth').labels,['@图片3','@图片1','@图片4','@图片5','@图片2']);
assert.deepEqual(homeTransferPlan(items,doc,'detail').slots,['person','reference','person','background','reference']);
assert.equal(homeTransferPlan(items,doc,'detail').text,text);
const moved=reconcileImageReferenceDocument(doc,refs.slice().reverse(),['reference']);
assert.match(homeTransferPlan(items.slice().reverse(),moved,'video').text,/^@角色1 做主角，@角色2 配角。仅售 @图片3/);
const missing=reconcileImageReferenceDocument(doc,refs.slice(1),['reference']);
assert.throws(()=>homeTransferPlan(items.slice(1),missing,'video'),/引用/);
assert.equal(scenarioPath.drama,'/toolbox/video-generation?group=short-drama');
assert.equal(scenarioPath.replicate,'/toolbox/depth-video-clone');
for(const tab of ['experts','installed-experts'] as const){
  assert.equal(resolveMarketEntry(new URL(marketPath(tab),'https://example.invalid')).view,tab);
}
for(const expert of expertCatalog)for(const id of expert.skills)assert.ok(commerceSkills.some(item=>item.id===id));
console.log('OK: home handoff, mixed references, reordering, missing assets, routes and expert catalogs');
