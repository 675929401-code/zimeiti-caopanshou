import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {manifestHash} from '../src/commerce/server/configuration-platform';
import type {CommerceReleaseManifest} from '../src/commerce/shared/configuration-types';
import {buildSnapshot,checkOrigin,collectRelease,compareInventories,freshJsonOptions,logPath,parseArgs,readInventory,type ReleaseRows} from './commerce-release-snapshot';

const id=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const short=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,22);
const secret='fixture-not-for-export';
const oldUrl='/api/commerce/shared-media/'+id(999);
function fixture(n=73):ReleaseRows{
 const items=Array.from({length:n},(_,i)=>i),routes=Array.from({length:n+9},(_,i)=>i);
 const m:CommerceReleaseManifest={schema:'commerce-config/v1',
  cardVersionIds:items.map(i=>id(100+i)),promptVersionIds:items.map(i=>id(200+i)),
  knowledgeDocumentIds:[id(350)],operationRouteIds:routes.map(i=>id(400+i)),
  defaultModels:{agent:'agent-safe',image:'image-safe',video:'video-safe'}};
 const op=(i:number)=>i>=n?'video.v'+(i-n):i<57?'director.key'+i:'image.key'+i;
 return {
  current:{releaseId:id(900),releaseVersion:367,manifest:m,manifestSha256:manifestHash(m),validation_result:{passed:true},created_by:secret},
  cards:items.map(i=>({id:id(i),stable_key:'key'+i,owner:secret})),
  cardVersions:items.map(i=>({
   id:id(100+i),card_id:id(i),version:2,executor_type:i<57?'director':'image_skill',
   prompt_version_id:id(200+i),knowledge_document_ids:i===0?[id(350)]:[],model_policy:{operationId:op(i)},
   material_slots:[{id:'product',label:'Product',cover:'/commerce/reference/item.webp'}],input_fields:[],
   quality_rules:{minimumScore:90},output_contract:{schema:'out'},display:{name:'Fixture '+i,icon:i===0?oldUrl:'/commerce/icon.png'},video_defaults:{},
   test_cases:[{id:'check-standard',kind:'standard',mode:secret,status:'passed',checkedAt:secret,assertions:[secret]}],
   status:'validated',validation_result:{canaryPassed:true},billing:secret,assets:[secret],created_by:secret,
  })).reverse(),
  prompts:items.map(i=>({id:id(200+i),prompt_key:'prompt.'+i,version:2,name:'Prompt',content:'商品细节不得编造。',source:'independent-implementation',owner:secret})),
  knowledge:[{id:id(350),knowledge_key:'facts',version:1,name:'Guide',content:'以商品图为准。',enabled:true,applicable_card_keys:['key0']}],
  routes:routes.map(i=>({id:id(400+i),operation_id:op(i),model_kind:i>=n?'video':i<57?'agent':'image',
   primary_model_id:'safe-model',fallback_model_ids:[],user_selectable:i>=n,capability_requirements:{},version:1,label:'Route',api_key:secret,creator:secret})),
 };
}
async function main(){
 const source=fixture(),bundle=buildSnapshot(source);
 assert.deepEqual(bundle.counts,{cards:73,byExecutor:{director:57,image_skill:16},routes:82,byModelKind:{agent:57,image:16,video:9},prompts:73,knowledge:1});
 assert.equal(bundle.current.releaseVersion,367);
 assert.equal(bundle.dependencies[0].routeId,id(400));
 assert.equal(bundle.dependencies[0].promptVersionId,id(200));
 assert.deepEqual(bundle.dependencies[0].knowledgeDocumentIds,[id(350)]);
 assert.deepEqual(bundle.omissions,[{cardVersionId:id(100),field:'display.icon'}]);
 assert.equal(bundle.inventory.cards[0].stableKey,'key0');
 assert.deepEqual(bundle.cardVersions[0].test_cases,[{id:'check-standard',kind:'standard'}]);
 const serialized=JSON.stringify(bundle);
 for(const forbidden of [secret,oldUrl,id(999),'api_key','validation_result','canaryPassed','created_by','"status"','"billing"','"assertions"','"checkedAt"'])assert.ok(!serialized.includes(forbidden),forbidden);
 assert.equal(bundle.compact.cards[short('key0')],short({
  executor_type:'director',prompt_version_id:id(200),knowledge_document_ids:[id(350)],model_policy:{operationId:'director.key0'},
  material_slots:[{id:'product',label:'Product',cover:'/commerce/reference/item.webp'}],input_fields:[],
  quality_rules:{minimumScore:90},output_contract:{schema:'out'},display:{name:'Fixture 0',icon:oldUrl},video_defaults:{},
 }));
 const first=readInventory(JSON.parse(serialized));
 assert.equal(first.snapshot?.sha256,bundle.sha256);
 const changed=fixture();changed.prompts[0].content='只描述看到的特征。';changed.routes[0].primary_model_id='different';
 const next=readInventory(buildSnapshot(changed));
 const compare=compareInventories(first,next);
 assert.ok('objects' in compare);assert.deepEqual(compare.objects.prompts.changed,['prompt.0']);
 assert.equal(compare.routes.changed,1);
 const legacy=compareInventories(readInventory(buildSnapshot(fixture(35)).compact),first);
 assert.equal(legacy.scope,'legacy-digests-only');assert.equal(legacy.cards.added,38);
 assert.equal(legacy.routes.added,38);
 const broken=structuredClone(bundle);broken.prompts[0].content='tampered';
 assert.throws(()=>readInventory(broken),/SNAPSHOT_HASH/);
 const invalid=(modify:(r:ReleaseRows)=>void)=>{
  const f=fixture(1);modify(f);assert.throws(()=>buildSnapshot(f),/SNAPSHOT_/);
 };
 invalid(s=>{s.current.manifestSha256='bad';});
 invalid(s=>{s.cardVersions[0].prompt_version_id=id(999);});
 invalid(s=>{s.cardVersions[0].knowledge_document_ids=[id(999)];});
 invalid(s=>{s.knowledge[0].applicable_card_keys=['unknown'];});
 invalid(s=>{s.cardVersions[0].model_policy={operationId:'missing'};});
 invalid(s=>{s.cards.length=0;});
 invalid(s=>{s.routes.pop();});
 invalid(s=>{s.routes.push(s.routes[0]);});
 invalid(s=>{s.routes[0].fallback_model_ids=['safe-model'];});
 invalid(s=>{s.cardVersions[0].display={name:'Name',icon:'https://invalid.test/private'};});
 invalid(s=>{s.cardVersions[0].material_slots=[{id:'x',cover:'/api/commerce/assets/123'}];});
 invalid(s=>{s.cardVersions[0].input_fields=[{defaultValue:{apiKey:secret}}];});
 invalid(s=>{s.routes[0].capability_requirements={secret};});
 invalid(s=>{s.cardVersions[0].display={name:'Name',openingSuggestions:[{hidden:secret}]};});
 invalid(s=>{s.cardVersions[0].input_fields=[{defaultValue:{providerCredential:secret}}];});
 invalid(s=>{s.cardVersions[0].input_fields=[{validation:{min:{test:secret}}}];});
 invalid(s=>{s.routes[0].label={hidden:secret};});
 invalid(s=>{s.knowledge[0].content='{"owner":"fixture"}';});
 for(const value of ['Bearer 1234567890','sk-1234567890123456',oldUrl,'file:///private','api_key=secret','API Key: secret','https://invalid.test','test@example.test'])invalid(s=>{s.prompts[0].content=value;});
 for(const origin of ['http://127.0.0.1:54321.attacker/', 'http://localhost:54321','http://127.0.0.1:54321/token','http://user@127.0.0.1:54321','https://example.test'])assert.throws(()=>checkOrigin(origin),/LOCAL_ONLY/);
 checkOrigin('http://127.0.0.1:54321/');
 for(const args of [[],['--local'],['--local','--expect-version','367','--apply'],['--offline','x','--out-dir','y'],['--local','--expect-version','367','--offline','x']])assert.throws(()=>parseArgs(args),/ARGUMENTS/);
 assert.throws(()=>logPath(path.resolve('src'),true),/LOG_PATH/);
 assert.throws(()=>logPath('relative',true),/LOG_PATH/);
 assert.equal(freshJsonOptions.flag,'wx');
 const f=fixture(1);
 let calls=0;
 const fake=async(table:string,params:Record<string,string>)=>{
  assert.doesNotMatch(params.select,/\*|canary|secret|validation_result|creator|billing|owner|user_id|api_key/);
  if(table==='commerce_config_releases'){
   const r=f.current;calls++;assert.equal(params.is_current,'eq.true');assert.equal(params.status,'eq.published');
   return [{id:r.releaseId,release_version:r.releaseVersion,manifest:r.manifest,manifest_sha256:r.manifestSha256}];
  }
  const rows=({commerce_cards:f.cards,commerce_card_versions:f.cardVersions,commerce_prompt_versions:f.prompts,commerce_knowledge_documents:f.knowledge,commerce_operation_routes:f.routes})[table];
  assert.ok(rows);assert.match(params.id,/^in\.\(/);return rows;
 };
 assert.equal((await collectRelease(fake,367)).sha256,buildSnapshot(f).sha256);assert.equal(calls,2);
 await assert.rejects(collectRelease(fake,366),/VERSION_CHANGED/);
 await assert.rejects(collectRelease(async(t,p)=>{
  const rows=await fake(t,p);
  if(t==='commerce_config_releases'&&calls===5)rows[0].id=id(998);
  return rows;
 },367),/RELEASE_CHANGED/);
 console.log('PASS 73 cards, 82 routes, dependency and content digests, legacy comparison, media omission, redaction, version pin, no-clobber. Simulated data only, no database, network or file writes.');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
