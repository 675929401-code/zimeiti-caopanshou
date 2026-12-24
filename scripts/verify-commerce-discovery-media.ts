import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {DiscoveryCatalog} from '../src/commerce/shared/discovery-catalog-types';
import {outfitTemplateId} from '../src/commerce/shared/discovery-template-slots';

// Exercise the handler against the existing local catalog, without a browser or a provider.
void (async()=>{
 process.env.COMMERCE_DISCOVERY_CATALOG ||= path.resolve('../../../运行数据/自媒体操盘手/local-data-20260902/preview-runtime/commerce-discovery/catalog.json');
 globalThis.fetch=async()=>{throw Error('案例媒体检查不允许联网');};
 const {GET}=await import('../src/app/commerce/discovery/media/[file]/route');
 const catalogPath=process.env.COMMERCE_DISCOVERY_CATALOG;
 const catalog=JSON.parse(fs.readFileSync(catalogPath,'utf8').replace(/^\ufeff/,'')) as DiscoveryCatalog;
 const videos=catalog.items.find(item=>item.id===outfitTemplateId)?.assets.filter(asset=>asset.kind==='video');
 assert(videos&&videos.length===2,'需要服装分镜案例原片与成片');
 for(const asset of videos){
  const file=path.posix.basename(asset.url);
  const bytes=fs.readFileSync(path.join(path.dirname(catalogPath),'media',file));
  const request=(headers:Record<string,string>)=>GET(new Request('http://localhost'+asset.url+'?stream=v2',{headers}),{params:Promise.resolve({file})});
  const etag='"'+asset.sha256+'"';
  for(const [range,start,end] of [['bytes=0-1',0,1],['bytes=-16384',bytes.length-16384,bytes.length-1],['bytes=256-',256,bytes.length-1]] as const){
   const res=await request({Range:range,'If-Range':etag});
   assert.equal(res.status,206);
   assert.equal(res.headers.get('Accept-Ranges'),'bytes');
   assert.equal(res.headers.get('Content-Range'),`bytes ${start}-${end}/${bytes.length}`);
   assert.equal(res.headers.get('Content-Length'),String(end-start+1));
   assert.equal(res.headers.get('ETag'),etag);
   assert.equal(res.headers.get('Content-Type'),asset.mimeType);
   assert(Buffer.from(await res.arrayBuffer()).equals(bytes.subarray(start,end+1)));
  }
  const invalid=await request({Range:'bytes='+bytes.length+'-'});
  assert.equal(invalid.status,416);
  assert.equal(invalid.headers.get('Content-Range'),'bytes */'+bytes.length);
  assert.equal(invalid.body,null);
  const changed=await request({Range:'bytes=0-1','If-Range':'"older"'});
  assert.equal(changed.status,200);
  assert.equal(changed.headers.get('Content-Range'),null);
  assert(Buffer.from(await changed.arrayBuffer()).equals(bytes));
  console.log('PASS',asset.assetRef,bytes.length,'bytes, full body, head, tail, seek, unsatisfiable');
 }
})();
