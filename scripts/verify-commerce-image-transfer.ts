import assert from 'node:assert/strict';
import {downloadMediaRanges} from '../src/commerce/server/assets';

async function main(){
  const url='https://example.invalid/asset';
  const bytes=Buffer.alloc(2*1024*1024+85);
  for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
  const fixture=(kind:'video'|'image',error='')=>{
    const calls:string[]=[];
    const type=kind==='image'?'image/png':'video/mp4';
    const run=()=>downloadMediaRanges(url,kind,async(target,init)=>{
      assert.equal(target,url);
      const h=new Headers(init?.headers),range=h.get('range');
      calls.push(range||'full');
      const full=()=>new Response(bytes,{headers:{'content-type':type}});
      if(!range||error==='ignore')return full();
      if(error==='no-range')return new Response(null,{status:416});
      const [,a,b]=range.match(/^bytes=(\d+)-(\d+)$/)!;
      const start=Number(a),end=Math.min(Number(b),bytes.length-1);
      if(start)assert.equal(h.get('if-range'),'"original"');
      if(kind==='image')assert(init?.signal);
      else assert(!init?.signal);
      const data=bytes.subarray(start,end+(error==='short'||(error==='short-tail'&&start===1048576)?0:1));
      return new Response(data,{status:206,headers:{
        'content-type':start&&error==='type'?'image/jpeg':type,
        etag:error==='weak'?'W/"original"':start&&error==='version'?'"changed"':'"original"',
        'content-range':'bytes '+start+'-'+(error==='end'?end-1:end)+'/'+bytes.length
      }});
    });
    return {calls,run};
  };
  for(const kind of ['image','video'] as const){
    const t=fixture(kind);
    assert.deepEqual((await t.run()).bytes,bytes);
    assert.equal(t.calls.length,kind==='image'?3:5);
    assert.equal(t.calls[0],kind==='image'?'bytes=0-1048575':'bytes=0-524287');
  }
  for(const condition of ['weak','ignore','no-range']){
    const t=fixture('image',condition);
    assert.deepEqual((await t.run()).bytes,bytes);
    assert.equal(t.calls.length,condition==='ignore'?1:2);
  }
  for(const condition of ['version','type','short','end']){
    await assert.rejects(fixture('image',condition).run(),/分段|不完整/);
  }
  // Out-of-order parts must be assembled in byte order. An interrupted
  // second block must not download the verified first or third block again.
  const multi=Buffer.alloc(6*1024*1024+91);
  for(let i=0;i<multi.length;i++)multi[i]=i%251;
  const runs=new Map<number,number>(),finished:number[]=[];
  let inFlight=0,peak=0;
  const recovered=await downloadMediaRanges(url,'image',async(target,init)=>{
    assert.equal(target,url);
    const h=new Headers(init?.headers);
    const [,a,b]=h.get('range')!.match(/^bytes=(\d+)-(\d+)$/)!;
    const start=Number(a),end=Math.min(Number(b),multi.length-1),index=start/1048576;
    runs.set(index,(runs.get(index)||0)+1);
    if(index)assert.equal(h.get('if-range'),'"fixed"');
    assert(init?.signal);
    peak=Math.max(peak,++inFlight);
    await new Promise(resolve=>setTimeout(resolve,index===1?18:2));
    inFlight--;
    finished.push(index);
    const truncate=index===1&&runs.get(index)===1;
    return new Response(multi.subarray(start,truncate?end:end+1),{status:206,headers:{
      'content-type':'image/png',etag:'"fixed"','content-range':'bytes '+start+'-'+end+'/'+multi.length
    }});
  });
  assert.deepEqual(recovered.bytes,multi);
  assert.equal(peak,3);
  assert.equal(runs.size,7);
  assert.equal(finished[0],0);assert.notEqual(finished[1],1);
  for(const [index,n] of runs)assert.equal(n,index===1?2:1);
  const broken=fixture('image','short-tail');
  await assert.rejects(broken.run(),/中断|不完整/);
  assert.equal(broken.calls.filter(c=>c.includes('1048576-')).length,2);
  assert.equal(broken.calls.filter(c=>c.startsWith('bytes=0-')).length,1);
  console.log(JSON.stringify({imageAndVideoCases:11,partConcurrency:peak,assembled:multi.length,passed:true,networkCalls:0,paidCalls:0}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
