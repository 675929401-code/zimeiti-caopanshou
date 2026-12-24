import assert from 'node:assert/strict';
import {downloadMediaRanges} from '../src/commerce/server/assets';

const signed='https://ark-acg-cn-beijing.tos-cn-beijing.volces.com/result/a%2Bb.mp4?X-Signature=dummy%2F123%2B&X-Date=example';
const firstSize=512*1024,block=1024*1024,source=Buffer.alloc(7501453);
for(let i=0;i<source.length;i++)source[i]=i%251;
const original=Object.getOwnPropertyDescriptor(AbortSignal,'timeout')!;
let latest:AbortController;
const timers:number[]=[];
const fixture=(fault='',url=signed)=>{
  const counts=new Map<number,number>();
  let current=0,peak=0,bodyAborts=0,completed=0;
  const run=()=>downloadMediaRanges(url,'video',async(target,init)=>{
    const timer=latest;
    assert.equal(target,url);
    const h=new Headers(init?.headers);
    const range=h.get('range');
    const full=()=>new Response(source,{headers:{'content-type':'video/mp4','content-length':String(source.length)}});
    if(!range){assert.equal(fault,'weak');return full();}
    const [,a,b]=range.match(/^bytes=(\d+)-(\d+)$/)!;
    const start=Number(a),end=Math.min(Number(b),source.length-1);
    counts.set(start,(counts.get(start)||0)+1);
    if(url===signed)assert.ok(init?.signal);else assert.ok(!init?.signal);
    if(start===0)assert.equal(end,firstSize-1);
    else assert.equal(h.get('if-range'),'"original"');
    const retries=counts.get(start)!;
    const first=start===0,second=start===firstSize;
    if(fault==='head'&&first&&retries===1){
      setTimeout(()=>timer.abort(),5);
      return new Promise<Response>(()=>{});
    }
    if(fault==='retry503'&&second&&retries===1){
      peak=Math.max(peak,++current);
      await Promise.resolve();
      current--;
      return new Response(null,{status:503});
    }
    if(fault==='ignore')return full();
    const changed=fault==='changed'&&second;
    const headers={
      'content-range':'bytes '+start+'-'+end+'/'+(fault==='huge'?160*block:source.length),
      'content-type':fault==='type'&&second?'video/webm':'video/mp4',
      'content-length':String(end-start+1),
      etag:changed?'"new"':fault==='weak'?'W/"old"':'"original"',
    };
    if((fault==='stall-first'&&first&&retries===1)||(fault==='stall'&&second&&retries===1)||
      (fault==='changed'&&start>firstSize)){
      // A pending body still occupies a worker. Count it until cancellation,
      // even when the other ranges finish before the timeout fires.
      peak=Math.max(peak,++current);
      if(fault!=='changed')setTimeout(()=>timer.abort(),6);
      const body=new ReadableStream<Uint8Array>({
        start(controller){controller.enqueue(source.subarray(start,start+32));},
        cancel(){bodyAborts++;current--;},
      });
      return new Response(body,{status:206,headers});
    }
    peak=Math.max(peak,++current);
    await new Promise(resolve=>setTimeout(resolve,second?8:1));
    current--;
    completed++;
    const short=fault==='short'&&second||fault==='short-first'&&first;
    return new Response(source.subarray(start,short?end:end+1),{status:206,headers});
  });
  return {run,counts,metrics:()=>({peak,bodyAborts,completed})};
};
async function main(){
  Object.defineProperty(AbortSignal,'timeout',{...original,value:(ms:number)=>{
    latest=new AbortController();timers.push(ms);return latest.signal;
  }});
  try{
    for(const fault of ['','head','stall-first','stall','retry503']){
      const test=fixture(fault),got=await test.run();
      assert.equal(got.type,'video/mp4');assert.deepEqual(got.bytes,source);
      assert.equal(test.metrics().peak,3);assert.equal(test.counts.size,8);
      if(fault.startsWith('stall'))assert.equal(test.metrics().bodyAborts,1);
      for(const [start,count] of test.counts){
        const retryFirst=(fault==='head'||fault==='stall-first')&&start===0;
        const retrySecond=(fault==='stall'||fault==='retry503')&&start===firstSize;
        assert.equal(count,retryFirst||retrySecond?2:1);
      }
    }
    for(const fault of ['weak','ignore'])assert.deepEqual((await fixture(fault).run()).bytes,source);
    for(const fault of ['short','short-first','type','changed','huge']){
      const test=fixture(fault);
      await assert.rejects(test.run(),/中断|不完整|变化|上限/);
      assert.equal(test.counts.get(0),fault==='short-first'?2:1);
      if(fault==='short')assert.equal(test.counts.get(firstSize),2);
      if(fault==='changed')assert.equal(test.metrics().bodyAborts,2);
    }
    const other=fixture('',signed.replace('.volces.com/','.volces.com.invalid/'));
    assert.deepEqual((await other.run()).bytes,source);
    assert.equal(other.metrics().peak,1);assert.equal(other.counts.size,15);
    assert.ok(timers.length&&timers.every(ms=>ms===20000));
    console.log('PASS TOS 7501453 bytes, 8 ranges, peak 3, head/body retry, peer abort, version, size, signed URL and serial fallback. No network or orders.');
  }finally{Object.defineProperty(AbortSignal,'timeout',original);}
}
void main();
