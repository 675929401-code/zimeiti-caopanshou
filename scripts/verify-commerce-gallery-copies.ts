/** Prepare real local discovery copies for verify-commerce-left-rail.mjs.
 * Run with a local COMMERCE_DISCOVERY_CATALOG and the same --folder=.codex-evidence/... for both.
 * Only an isolated SQLite store is written. Never submit a job or fetch remote media.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {DiscoveryCopyResult} from '../src/commerce/shared/discovery-catalog-types';

async function main(){
 const folder=path.resolve(process.argv.find(arg=>arg.startsWith('--folder='))?.slice(9)||'');
 assert.ok(folder.startsWith(path.resolve('.codex-evidence')+path.sep));
 assert.ok(process.env.COMMERCE_DISCOVERY_CATALOG&&path.isAbsolute(process.env.COMMERCE_DISCOVERY_CATALOG),'请选择本机公开案例目录');
 fs.mkdirSync(folder,{recursive:true});
 process.env.COMMERCE_DATA_DIR=fs.mkdtempSync(path.join(folder,'gallery-test-'));
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 globalThis.fetch=async()=>{throw Error('Network disabled for local template tests');};
 const {copyDiscoveryItem,discoveryCatalog,discoveryHome,setDiscoveryLiked}=await import('../src/commerce/server/discovery');
 const {queryAssetLibrary}=await import('../src/commerce/server/asset-library');
 const catalog=await discoveryCatalog();
 const owner=randomUUID(),other=randomUUID(),fixtures:DiscoveryCopyResult[]=[];
 const cards=await discoveryHome(owner,true),home=await discoveryHome(owner);
 assert.ok(cards.items.every(item=>!item.assets.length&&!Object.keys(item.snapshot).length));
 const items=cards.items.filter(row=>row.kind!=='canvas');
 assert.ok(items.length>0);
 assert.deepEqual(new Set(items.map(row=>row.id)),new Set([...catalog.order.video,...catalog.order.image]));
 const extra=items.find(row=>!home.items.some(entry=>entry.id===row.id));
 if(extra){
  await setDiscoveryLiked(owner,extra.id,true);
  assert.deepEqual((await discoveryHome(owner,true)).likedIds,[extra.id]);
  assert.deepEqual((await discoveryHome(other,true)).likedIds,[]);
 }
 for(const card of items){
  const item=catalog.items.find(entry=>entry.id===card.id)!;
  const key=randomUUID(),result=await copyDiscoveryItem(owner,item.id,key);
  assert.ok(result.kind!=='canvas');assert.equal(result.kind,item.kind);
  assert.deepEqual(result,await copyDiscoveryItem(owner,item.id,key));
  const {prompt,generation,references}=item.snapshot as {
   prompt:{text:string};generation:{aspect_ratio:string;resolution:string;duration_seconds?:number;generate_audio?:boolean};
   references:{asset_ref:string;mention_label:string}[];
  };
  const {prompt_text,metadata_json:settings,reference_elements_json:refs}=result.draft;
  assert.equal(prompt_text,prompt.text);
  assert.equal(settings.aspect_ratio,generation.aspect_ratio);
  assert.equal(settings.resolution,generation.resolution);
  if(result.kind==='video'){
   assert.equal(settings.duration,generation.duration_seconds);
   assert.equal(settings.generate_audio,generation.generate_audio);
  }
  assert.equal(refs.length,references.length);
  for(const [index,ref] of refs.entries()){
   const expected=references[index];
   assert.equal(ref.available,true);
   assert.equal(ref.sha256,item.assets.find(m=>m.assetRef===expected.asset_ref)?.sha256);
   assert.equal(ref.name,expected.mention_label);
  }
  if(refs.length){
   const params=new URLSearchParams({ids:refs.map(r=>r.assetId).join(',')});
   assert.equal(queryAssetLibrary(owner,params).total,new Set(refs.map(r=>r.assetId)).size);
   assert.equal(queryAssetLibrary(other,params).total,0);
  }
  fixtures.push(result);
 }
 fs.writeFileSync(path.join(folder,'gallery-fixtures.json'),JSON.stringify(fixtures));
 const report={total:fixtures.length,assets:fixtures.reduce((n,r)=>n+(r.kind==='canvas'?0:r.draft.reference_elements_json.length),0),
  featured:home.order.video.length,allVideos:catalog.order.video.length,isolated:true,paidCalls:0,store:path.basename(process.env.COMMERCE_DATA_DIR)};
 fs.writeFileSync(path.join(folder,'gallery-copies.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
