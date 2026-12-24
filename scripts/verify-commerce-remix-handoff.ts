import assert from 'node:assert/strict';
import {depthMedia,depthRoute,historyLabel,linkedReferencePath,linkedSource,referenceMedia,returnMedia,type RemixSource} from '../src/commerce/shared/remix-handoff';
const s:RemixSource={id:'00000000-1111-2222-3333-444444444444',revision:7,sourceAssetId:'video',references:[
 {slot:'person',id:'person'},{slot:'product',id:'product'},{slot:'voice',id:'voice'},{slot:'background',id:'background'}
],config:{extraInstruction:'@图片1 保留原包装'}};
const project={id:'a'.repeat(64),referenceVideo:{assetId:'video'},references:[{id:'product'}]};
assert.deepEqual(referenceMedia(s),{videoAssetId:'video',productAssetIds:['product']});
assert.deepEqual(depthMedia(s).references,s.references);
for(const original of [false,true]){
 const path=linkedReferencePath(s,project,original);
 assert.ok(!path.includes('person')&&!path.includes('voice')&&!path.includes('图片'));
 const params=new URL(path,'https://example.com').searchParams;
 assert.equal(params.get('mode'),original?'original':'shots');
 assert.deepEqual(linkedSource(params,project.id),{id:s.id,revision:7});
 params.set('projectId','b'.repeat(64));
 assert.equal(linkedSource(params,'b'.repeat(64)),undefined);
 assert.equal(linkedSource(params,project.id),undefined);
}
for(const source of [undefined,s]){
 const path=linkedReferencePath(source,{...project,referenceVideo:{assetId:'different'}},true);
 assert.equal(linkedSource(new URL(path,'https://example.com').searchParams,project.id),undefined);
}
const input={id:project.id,revision:1,videoAssetId:'video',productAssetIds:['product'],elements:false};
assert.equal(returnMedia(input,s).existing,depthRoute(s.id,false));
assert.equal(returnMedia({...input,elements:true},s).initial?.instruction,s.config.extraInstruction);
assert.deepEqual(returnMedia({...input,elements:true},s).initial?.references.map(r=>r.id).sort(),['background','person','product','voice']);
assert.equal(returnMedia({...input,productAssetIds:['other']},s).initial?.instruction,'');
assert.deepEqual(returnMedia({...input,videoAssetId:'other'},s).initial?.references,[{id:'product',slot:'product'}]);
assert.throws(()=>returnMedia({...input,productAssetIds:['person']},s),/重复/);
assert.throws(()=>returnMedia({...input,productAssetIds:Array.from({length:8},(_,i)=>String(i))},s),/超过/);
assert.deepEqual(returnMedia(input).initial?.references,[{id:'product',slot:'product'}]);
assert.notEqual(historyLabel('trim-L17',1,'abcdef'),historyLabel('trim-L17',1,'abcd99'));
console.log('四种复刻方式交接、回程、旧稿区分与素材隔离通过');
