import assert from 'node:assert/strict';
import {assetDelivery} from '../src/commerce/server/asset-delivery';

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

type Route={GET(request:Request,context:{params:Promise<Record<string,string>>}):Promise<Response>;HEAD(request:Request,context:{params:Promise<Record<string,string>>}):Promise<Response>};
function loadRoute(file:string,stubs:Record<string,unknown>){
 const output=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 runInNewContext(output,{exports,require:(key:string)=>key.endsWith('/asset-delivery')?{assetDelivery}:stubs,Request,Response,URL});
 return exports as Route;
}
async function verifyScope(){
 const bytes=Buffer.from('12345678');
 const sample={name:'成片',type:'video/mp4',bytes};
 const req=new Request('http://example.invalid/asset?download=1',{headers:{Range:'bytes=3-6'}});
 const context={params:Promise.resolve({id:'asset',token:'public',assetRef:'still-live'})};
 let account='other',reads=0;
 const privateRoute=loadRoute('src/app/api/commerce/assets/[id]/route.ts',{
   requireIdentity:()=>({id:account}),
   readAsset:(id:string,owner:string)=>id==='asset'&&owner==='owner'?sample:undefined,
   assetBytes:()=>{reads++;return bytes;},
   errorResponse:(error:unknown)=>{throw error;}
 });
 assert.equal((await privateRoute.GET(req,context)).status,404);
 assert.equal(reads,0);
 account='owner';
 const hit=await privateRoute.GET(req,context);
 assert.equal(hit.status,206);
 assert.equal(await hit.text(),'4567');
 assert.equal(hit.headers.get('Cache-Control'),'private, no-store');
 assert.equal(reads,1);
 let revoked=true;
 const shared=loadRoute('src/app/api/commerce/v1/canvas-shares/[token]/assets/[assetRef]/route.ts',{
   shareHeaders:{'Cache-Control':'no-store, max-age=0','Referrer-Policy':'no-referrer'},
   readCanvasShareMedia:()=>sample,
   assertCanvasShareMediaActive:()=>{if(revoked)throw Error('revoked');},
   shareError:()=>new Response(null,{status:404})
 });
 assert.equal((await shared.GET(req,context)).status,404);
 revoked=false;
 const part=await shared.GET(req,context);
 assert.equal(await part.text(),'4567');
 assert.equal(part.headers.get('Referrer-Policy'),'no-referrer');
 const header=await shared.HEAD(new Request(req,{method:'HEAD'}),context);
 assert.equal(header.body,null);
 assert.equal(header.headers.get('Content-Length'),'4');
}

async function main(){
 await verifyScope();
 const bytes=Buffer.from('01234567');
 const expectName="春装'新品(样片)";
 const deliver=(range?:string,method='GET',name=expectName,type='video/mp4',data=bytes,download=true)=>{
   const req=new Request('http://example.invalid/asset'+(download?'?download=1':''),{method,headers:range===undefined?{}:{range}});
   return assetDelivery(req,{bytes:data,type,name},{'Cache-Control':'private, no-store'});
 };
 const full=deliver();
 assert.equal(full.status,200);
 assert.equal(full.headers.get('Content-Length'),'8');
 assert.match(full.headers.get('Content-Disposition')||'',/%27.*%28.*%29\.mp4$/);
 const filename=(res:Response)=>decodeURIComponent((res.headers.get('Content-Disposition')||'').split("UTF-8''")[1]);
 assert.equal(filename(full),expectName+'.mp4');
 assert.equal(await full.text(),'01234567');
 assert.equal(filename(deliver(undefined,'HEAD','实拍.JPEG','image/jpeg')),'实拍.JPEG');
 assert.equal(filename(deliver(undefined,'HEAD','配音','audio/mp4')),'配音.m4a');
 assert.equal(filename(deliver(undefined,'HEAD','剪辑/片段','video/webm')),'剪辑_片段.webm');
 assert.equal(filename(deliver(undefined,'HEAD','有错的扩展名.txt')),'有错的扩展名.txt.mp4');
 assert.equal(deliver(undefined,'HEAD',expectName,'video/mp4',bytes,false).headers.has('Content-Disposition'),false);
 for(const [range,payload,position] of [
   ['bytes=2-4','234','2-4'],['bytes=-2','67','6-7'],['bytes=4-','4567','4-7'],
   ['bytes=5-20','567','5-7'],['BYTES=0-0','0','0-0'],['bytes=-20','01234567','0-7']
 ]){
   const part=deliver(range);
   assert.equal(part.status,206);
   assert.equal(part.headers.get('Content-Length'),String(payload.length));
   assert.equal(part.headers.get('Content-Range'),'bytes '+position+'/8');
   assert.equal(await part.text(),payload);
   const head=deliver(range,'HEAD');
   assert.equal(head.status,206);
   assert.equal(head.headers.get('Content-Length'),String(payload.length));
   assert.equal(head.body,null);
 }
 for(const bad of ['bytes=-','bytes=-0','bytes=8-','bytes=90-','bytes=7-3','bytes=1-2,3-5','bytes=0-9999999999999999999999','items=0-3']){
   const res=deliver(bad);
   assert.equal(res.status,416);
   assert.equal(res.headers.get('Content-Length'),'0');
   assert.equal(res.headers.get('Content-Range'),'bytes */8');
   assert.equal(res.headers.get('Cache-Control'),'private, no-store');
   assert.equal(res.headers.get('X-Content-Type-Options'),'nosniff');
   assert.equal(res.body,null);
 }
 const large=Buffer.alloc(3*256*1024+22);
 for(let i=0;i<large.length;i++)large[i]=i%251;
 const res=deliver('bytes=18-','GET',expectName,'video/mp4',large);
 assert(Buffer.from(await res.arrayBuffer()).equals(large.subarray(18)));
 console.log('Asset delivery passed: 6 seek ranges, 8 rejected ranges, HEAD, UTF-8 filenames, 4 chunks intact');
}
void main().catch(e=>{console.error(e);process.exitCode=1;});