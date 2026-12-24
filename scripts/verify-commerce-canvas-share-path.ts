import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import type {CanvasDocument} from '../src/commerce/shared/canvas-schema';

async function main(){
  const fixture=path.resolve('.codex-evidence/commerce-share-'+Date.now());
  await fs.mkdir(fixture,{recursive:true});
  process.env.COMMERCE_DATA_DIR=fixture;
  process.env.COMMERCE_PUBLIC_ORIGIN='http://127.0.0.1:5000';
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  process.env.COMMERCE_CANVAS_SHARE_TTL_SECONDS='60';
  const originalFetch=globalThis.fetch;
  let requests=0;
  globalThis.fetch=async()=>{requests++;throw Error('external request blocked');};
  try{
    const {storeAsset,assetBytes,readAsset}=await import('../src/commerce/server/assets');
    const {saveCanvas}=await import('../src/commerce/server/canvas-storage');
    const {get}=await import('../src/commerce/server/store');
    const service=await import('../src/commerce/server/canvas-sharing');
    const id=randomUUID(),owner=randomUUID(),recipient=randomUUID();
    const bytes=await sharp({create:{width:180,height:200,channels:3,background:'#1177de'}}).png().toBuffer();
    const image=await storeAsset(owner,bytes,'image/png','sample.png');
    const draft={id,ownerId:owner,title:'单次授权验收',expectedRevision:0,edges:[],groups:[],nodes:[
      {id:randomUUID(),type:'commerce',position:{x:5,y:5},data:{label:'图片',kind:'image',prompt:'',mode:'input',assetIds:[image.id]}},
      {id:randomUUID(),type:'commerce',position:{x:285,y:5},data:{label:'文案',kind:'text',prompt:'仅保留商品轮廓',mode:'input'}},
    ]};
    const original=saveCanvas(owner,draft);
    await assert.rejects(()=>service.publishCanvasShare(recipient,id,1));
    await assert.rejects(()=>service.publishCanvasShare(owner,id,2));
    const {share}=await service.publishCanvasShare(owner,id,original.revision);
    assert.equal(share.status,'active');
    assert.equal((await service.publishCanvasShare(owner,id,1)).share.id,share.id);
    const pathOf=(url:string)=>new URL(url).pathname.split('/').at(-1)!;
    const token=pathOf(share.url);
    const preview=service.readPublicCanvasShare(token);
    assert.equal(preview.public_assets.length,1);
    assert.equal(preview.graph.nodes.length,2);
    const ref=preview.public_assets[0].assetRef;
    assert.notEqual(ref,image.id);
    assert.deepEqual((await service.readCanvasShareMedia(token,ref)).bytes,bytes);
    const received=await service.acceptCanvasShare(recipient,token);
    assert.equal(received.status,'accepted');
    assert.equal(received.openUrl,'/commerce/canvas?open='+received.canvasId);
    assert.equal((await service.acceptCanvasShare(recipient,token)).canvasId,received.canvasId);
    assert.notEqual(received.canvasId,id);
    const copy=get<CanvasDocument>('canvases',received.canvasId!,recipient)!;
    const copyImage=copy.nodes.find(n=>n.data.kind==='image')!.data.assetIds![0];
    assert.notEqual(copyImage,image.id);
    assert.ok(!readAsset(copyImage,owner));
    const next=saveCanvas(owner,{...draft,expectedRevision:1,title:'新版本'});
    const update=await service.publishCanvasShare(owner,id,next.revision);
    assert.throws(()=>service.readPublicCanvasShare(token));
    await assert.rejects(()=>service.readCanvasShareMedia(token,ref));
    const current=pathOf(update.share.url);
    assert.equal(service.readPublicCanvasShare(current).title,'新版本');
    assert.throws(()=>service.revokeCanvasShare(recipient,id));
    service.revokeCanvasShare(owner,id);
    assert.throws(()=>service.readPublicCanvasShare(current));
    await assert.rejects(()=>service.acceptCanvasShare(randomUUID(),current));
    assert.deepEqual(await assetBytes(readAsset(copyImage,recipient)!),bytes);
    const short=await service.publishCanvasShare(owner,id,next.revision);
    const now=Date.now;
    try{
      Date.now=()=>short.share.expiresAt+1;
      assert.throws(()=>service.readPublicCanvasShare(pathOf(short.share.url)));
      assert.equal(service.readCanvasShare(owner,id).share?.status,'expired');
    }finally{Date.now=now;}
    assert.equal(requests,0);
    console.log(JSON.stringify({isolatedAccounts:2,mediaCopied:true,deduplicated:true,openUrl:true,replaced:true,revoked:true,expired:true,requests,fixture}));
  }finally{globalThis.fetch=originalFetch;}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
