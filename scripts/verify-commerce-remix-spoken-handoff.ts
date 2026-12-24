import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {depthMedia,depthRoute,linkedReferencePath,linkedSource,referenceMedia,returnMedia,type InitialDepthMedia} from '../src/commerce/shared/remix-handoff';
import {depthConfig,defaultDepthConfig,depthImageIds,depthQuoteConfig,type DepthSession} from '../src/commerce/server/depth-video-clone-schema';
import {depthMentions,validateDepthMentions} from '../src/commerce/server/depth-reference-mentions';

// Execute the actual open and ownership checks in memory, with no service, wallet or database.
const source=readFileSync('src/commerce/server/depth-video-clones.ts','utf8');
const code=source.slice(source.indexOf('const uuid='),source.indexOf('export function readDepthClone'))+
 source.slice(source.indexOf('export function openDepthClone'),source.indexOf('export function editDepthClone')).replace('export ','')+
 '\nopenDepthClone;';
const sessions=new Map<string,DepthSession>();
const video=randomUUID(),product=randomUUID(),second=randomUUID(),voice=randomUUID(),person=randomUUID(),otherVideo=randomUUID();
const open=runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,{
 crypto:{randomUUID},structuredClone,defaultDepthConfig,depthConfig,depthImageIds,depthMentions,validateDepthMentions,
 transaction:(work:()=>unknown)=>work(),
 get:(_:string,id:string,owner:string)=>sessions.get(id)?.owner===owner?sessions.get(id):undefined,
 list:(_:string,owner:string)=>[...sessions.values()].filter(s=>s.owner===owner),
 put:(_:string,id:string,owner:string,s:DepthSession)=>{assert.equal(s.owner,owner);sessions.set(id,s);},
 readAsset:(id:string)=>({id,sha256:id,type:id===video||id===otherVideo?'video/mp4':id===voice?'audio/mpeg':'image/jpeg'}),
}) as typeof import('../src/commerce/server/depth-video-clones').openDepthClone;
const base:InitialDepthMedia={videoAssetId:video,instruction:'保留 @图片1 和 @图片2',references:[
 {id:product,slot:'product'},{id:second,slot:'product'},{id:person,slot:'person'},{id:voice,slot:'voice'}]};
const original='  原稿第 1 行\n下一行  ',script='  “完整台词”\n一字不删  ';
for(const elements of [false,true]){
 const from=open('owner',randomUUID(),elements,base);
 Object.assign(from.config,{spokenMode:'rewrite',spokenSource:original,spokenScript:script,spokenConfirmed:true,
   modelId:'old-model',duration:8,resolution:'1080p',aspectRatio:'16:9'});
 from.history.push('old-bill');
 const initial=depthMedia(from);
 assert.deepEqual(initial.spokenFrom,{id:from.id,revision:from.revision});
 assert.ok(!JSON.stringify(initial).includes('完整台词'));
 const input={id:randomUUID(),revision:1,videoAssetId:video,productAssetIds:[product,second],elements};
 assert.equal(returnMedia(input,from).existing,depthRoute(from.id,elements));
 assert.equal(from.config.spokenConfirmed,true);
 const context=randomUUID();
 const malicious={...initial,modelId:'fake',spokenScript:'fake',generateAudio:false,spokenConfirmed:true,config:{duration:14}};
 const direct=open('owner',context,!elements,malicious);
 assert.equal(direct.config.spokenMode,'rewrite');assert.equal(direct.config.spokenSource,original);
 assert.equal(direct.config.spokenScript,script);assert.equal(direct.config.spokenConfirmed,false);
 assert.equal(direct.config.generateAudio,true);assert.equal(Boolean(direct.config.elementMode),!elements);
 assert.equal(direct.config.modelId,'old-model');assert.equal(direct.config.duration,8);
 assert.equal(direct.config.resolution,'1080p');assert.equal(direct.config.aspectRatio,'16:9');
 assert.equal(direct.history.length,0);assert.equal(direct.activeJobId,undefined);
 assert.equal(direct.config.mentions.mentions[1].assetId,second);
 assert.throws(()=>depthQuoteConfig(direct.config),/确认/);
 direct.config.spokenConfirmed=true;
 assert.equal(open('owner',context,!elements,initial).config.spokenConfirmed,true);
 for(const approach of [true,false]){
  const target={id:input.id,referenceVideo:{assetId:video},references:[{id:product},{id:second}]};
  const path=linkedReferencePath(from,target,approach);
  assert.ok(!decodeURIComponent(path).includes('完整台词')&&!decodeURIComponent(path).includes('原稿'));
  assert.deepEqual(linkedSource(new URL(path,'https://fixture.invalid').searchParams,input.id),initial.spokenFrom);
  assert.deepEqual(structuredClone(referenceMedia(from)),{videoAssetId:video,productAssetIds:[product,second]});
  const returned=returnMedia({...input,elements:!elements},from).initial;
  assert.ok(returned);const reopened=open('owner',randomUUID(),!elements,returned);
  assert.equal(reopened.config.spokenSource,original);assert.equal(reopened.config.spokenScript,script);
  assert.equal(reopened.config.spokenConfirmed,false);
 }
 for(const change of [{videoAssetId:otherVideo},{productAssetIds:[second,product]},{productAssetIds:[product]}]){
  const changed=returnMedia({...input,...change},from).initial;
  assert.ok(changed&&!('spokenFrom' in changed));
  assert.equal(open('owner',randomUUID(),!elements,changed).config.spokenScript,undefined);
 }
 const count=sessions.size;
 assert.throws(()=>open('other',randomUUID(),!elements,initial),/不存在/);
 assert.throws(()=>open('owner',randomUUID(),!elements,{...initial,videoAssetId:otherVideo}),/变化/);
 assert.throws(()=>open('owner',randomUUID(),!elements,{...initial,references:initial.references.slice(1)}),/变化/);
 assert.throws(()=>open('owner',randomUUID(),!elements,{...initial,spokenFrom:{id:from.id,revision:2}}),/变化/);
 assert.throws(()=>open('owner',randomUUID(),!elements,{...initial,spokenFrom:{id:from.id,revision:0}}),/来源无效/);
 from.sourceSha256='stale';
 assert.throws(()=>open('owner',randomUUID(),!elements,initial),/变化/);
 from.sourceSha256=video;from.config.spokenScript='长'.repeat(2001);
 assert.throws(()=>open('owner',randomUUID(),!elements,initial),/2000/);
 assert.equal(sessions.size,count);
 from.config.spokenMode='custom';from.config.spokenScript=script;from.config.generateAudio=false;
 const custom=open('owner',randomUUID(),!elements,depthMedia(from));
 assert.equal(custom.config.spokenScript,script);assert.equal(custom.config.spokenSource,undefined);
 assert.equal(custom.config.spokenConfirmed,false);assert.equal(custom.config.generateAudio,false);
 assert.throws(()=>depthQuoteConfig(custom.config),/生成声音/);
 from.config.spokenMode='auto';
 const muted=open('owner',randomUUID(),!elements,depthMedia(from));
 assert.equal(muted.config.generateAudio,false);assert.equal(muted.config.spokenScript,undefined);
 assert.equal(muted.config.spokenSource,undefined);
}
assert.equal(open('owner',randomUUID(),false,base).config.generateAudio,true);
assert.equal(open('owner',randomUUID()).config.spokenMode,undefined);
console.log('PASS spoken handoff, both directions, linked returns, original approvals, mute, old drafts and isolation (in memory)');
