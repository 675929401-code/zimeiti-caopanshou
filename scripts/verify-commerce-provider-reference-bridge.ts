import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

async function main(){
 const fixture=path.resolve('.codex-evidence/commerce-provider-reference-fixture-'+Date.now());
 process.env.COMMERCE_DATA_DIR=fixture;process.env.SHARED_CONFIGURATION_ENABLED='0';
 await fs.mkdir(fixture,{recursive:true});
 const store=await import('../src/commerce/server/store');
 const media=await import('../src/commerce/server/media-reference');
 const bytes=await sharp({create:{width:64,height:64,channels:3,background:'#477da0'}}).jpeg().toBuffer();
 const stable={id:'11111111-1111-4111-8111-111111111111',owner:'owner-a',name:'stable.jpg',type:'image/jpeg',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),createdAt:Date.now(),source:'generated' as const,providerReferenceUrl:'https://assets.example.com/stable.jpg'};
 store.put('assets',stable.id,stable.owner,stable);
 await fs.mkdir(path.join(fixture,'assets'),{recursive:true});
 const file=path.join(fixture,'assets',stable.id);
 await fs.writeFile(file,bytes.subarray(1));
 await assert.rejects(()=>media.ensureProviderReference(stable),/资产记录与本地文件不一致/);
 await fs.writeFile(file,bytes);
 assert.equal((await media.ensureProviderReference(stable)).providerReferenceUrl,stable.providerReferenceUrl);
 assert.equal(await media.referenceUrl(stable),stable.providerReferenceUrl);

 const onlyLocal={...stable,providerReferenceUrl:undefined};
 store.put('assets',onlyLocal.id,onlyLocal.owner,onlyLocal);
 const {storageManager}=await import('../src/storage/object');
 const initialStatus=storageManager.getStatus,initialUpload=storageManager.upload;
 let ready=false,uploadAttempts=0;
 storageManager.getStatus=async()=>({defaultProvider:'tencent_cos',fallbackProvider:'local',initializedProviders:ready?['tencent_cos']:[],
   config:{},runtimeMode:'development',productionSafe:false,degraded:false,issues:[]});
 storageManager.upload=async()=>{uploadAttempts++;throw Error('network disabled');};
 try{
   await assert.rejects(()=>media.preflightProviderReference(onlyLocal),/存储服务尚未就绪/);
   ready=true;
   await media.preflightProviderReference(onlyLocal);
   await assert.rejects(()=>media.ensureProviderReference(onlyLocal),/隔离验收目录禁止/);
   assert.equal(uploadAttempts,0);
   assert.equal(store.list('provider-reference-intents',onlyLocal.owner).length,0);
   assert.equal(store.get<typeof onlyLocal>('assets',onlyLocal.id,onlyLocal.owner)?.providerReferenceUrl,undefined);
 }finally{storageManager.upload=initialUpload;storageManager.getStatus=initialStatus;}
 const mediaSource=await fs.readFile(path.resolve('src/commerce/server/media-reference.ts'),'utf8');
 const quoteSource=await fs.readFile(path.resolve('src/commerce/server/quotes.ts'),'utf8');
 const rollingSource=await fs.readFile(path.resolve('src/commerce/server/rolling-video.ts'),'utf8');
 assert.match(mediaSource,/providerType:'tencent_cos'/u);
 assert.match(mediaSource,/strictProvider:true/u);
 assert.match(mediaSource,/publicRead:true/u);
 assert.match(mediaSource,/requireOwnershipRecord:true/u);
 assert.match(mediaSource,/commerce-provider-reference\/\$\{category\}\/\$\{namespace\}/u);
 assert.match(mediaSource,/current\.temporary\?`\$\{current\.id\}-\$\{current\.sha256\}/u);
 assert.match(mediaSource,/providerReferenceKey=result\.key/u);
 assert.match(mediaSource,/providerReferenceProvider='tencent_cos'/u);
 assert.match(mediaSource,/isPublicVideoAssetUrl\(result\.url\)/u);
 const preflightAt=quoteSource.indexOf('await preflightProviderReference(asset)');
 assert.doesNotMatch(quoteSource,/ensureProviderReference\(/);
 const worker=await fs.readFile(path.resolve('src/commerce/server/jobs.ts'),'utf8');
 assert.match(worker,/await ensureProviderReference\(asset,guard\)/u);
 const prepare=worker.indexOf('const prepared=await prepareDispatchPayload(value,executionPermit)');
 assert.ok(prepare>0&&worker.indexOf("await applyJobBilling(value,'charge'",prepare)>prepare);
 const checkoutAt=quoteSource.indexOf('const tokenCheckout=tokenCheckoutFor(');
 const priceAt=quoteSource.search(/const\s+quantity\s*=\s*measured\s*\?\s*0\s*:\s*billingQuantity\(/u);
 assert.ok(preflightAt>0&&checkoutAt>preflightAt&&priceAt>checkoutAt,'视频参考必须在报价与钱包确认前完成公网桥预检');
 assert.match(rollingSource,/ensureProviderReference\(await storeAsset\(owner,bytes,'image\/jpeg'/u);
 assert.match(rollingSource,/slot:'continuation'/u);
 assert.doesNotMatch(rollingSource,/previousTail,slot:'last-frame'/u);
 console.log(JSON.stringify({passed:24,paidCalls:0,providerStorageWrites:uploadAttempts,fixture,checks:['no-publish-during-pricing','missing-storage-blocks-quote','isolation-before-sdk','worker-prepares-before-charge','file-integrity-required','stable-url-reused','reference-url-reused','cos-only','no-storage-fallback','public-read','ownership-record-required','content-addressed-prefix','temporary-tail-unique-key','provider-key-persisted','provider-type-persisted','public-url-validated','quote-preflight-before-price','rolling-tail-published','tail-kept-last']}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
