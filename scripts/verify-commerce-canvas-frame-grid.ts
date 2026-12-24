import assert from 'node:assert/strict';
import {composeFrameGrid,frameGridCell,frameGridLayout,orderedGridFrames} from '../src/commerce/components/commerce-agent/canvas-frame-grid';
import type {ExtractedFrame,FrameExtractionJob} from '../src/commerce/frame-extraction-types';

function frame(index:number):ExtractedFrame{
 return {index,assetId:'image-'+index,sourceAssetId:'clip',time:index-1,sourceTime:index-1,sourcePts:String(index-1),
  timeBase:{numerator:1,denominator:1},decodeIndex:index-1,role:'sample'};
}
const job:FrameExtractionJob={
 id:'clip-grid-14',status:'succeeded',phase:'complete',sourceAssetId:'clip',sourceSha256:'hash',
 input:{contextKey:'sheet:node:grid',requestId:'request',mode:'seconds',remainingSlots:100,assetId:'clip'},
 createdAt:1,updatedAt:2,detector:'actual-frame-pts',plannedCount:14,frames:Array.from({length:14},(_,i)=>frame(14-i))
};
assert.deepEqual(orderedGridFrames(job).map(f=>f.index),Array.from({length:14},(_,i)=>i+1));
assert.equal(job.frames[0].index,14);
assert.throws(()=>orderedGridFrames({...job,status:'failed'}));
assert.throws(()=>orderedGridFrames({...job,plannedCount:10}));
assert.throws(()=>orderedGridFrames({...job,frames:job.frames.map(f=>({...f,sourceAssetId:'other'}))}));
assert.throws(()=>orderedGridFrames({...job,frames:job.frames.map(f=>({...f,index:1}))}));
assert.throws(()=>orderedGridFrames({...job,frames:job.frames.map(f=>({...f,time:NaN}))}));
assert.throws(()=>frameGridLayout(101,{width:1,height:1}));
assert.equal(frameGridLayout(14,{width:720,height:1280}).columns,5);
assert.equal(frameGridLayout(14,{width:720,height:1280}).rows,3);
for(const size of [{width:720,height:1280},{width:1280,height:720}]){
 const short=frameGridLayout(4,size);
 assert.deepEqual([short.columns,short.rows],[2,2]);
}
let layouts=0;
for(let count=1;count<=100;count++)for(const [width,height] of [[720,1280],[1920,1080],[1000,1000],[4096,100],[100,4096]]){
 const layout=frameGridLayout(count,{width,height});
 assert.ok(layout.width<=3072&&layout.height<=3072&&layout.header>0);
 assert.ok(layout.columns*layout.rows>=count);
 for(let i=0;i<count;i++){
  const cell=frameGridCell(layout,i,{width,height});
  assert.ok(cell.x>=cell.left&&cell.y>=cell.top+layout.header);
  assert.ok(cell.x+cell.width<=cell.left+layout.cellWidth&&cell.y+cell.height<=cell.top+layout.cellHeight);
  assert.ok(cell.width>0&&cell.height>0&&Math.abs(cell.width/cell.height-width/height)<.000001);
 }
 layouts++;
}

async function verifyComposition(){
 const fetched:string[]=[],titles:string[]=[];
 let closed=0,drawn=0,missing=false;
 const old=Object.getOwnPropertyDescriptors(globalThis);
 const mock={
  document:{createElement(tag:string){
   assert.equal(tag,'canvas');
   return {
    getContext(){return {fillRect(){},fillText(s:string){titles.push(s);},drawImage(){drawn++;}};},
    toBlob(done:(blob:Blob)=>void,type:string){done(new Blob(['encoded'],{type}));}
   };
  }},
  fetch:async(url:string,init:RequestInit)=>{
   assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');
   assert.match(url,/^\/api\/commerce\/assets\/image-\d+$/);
   fetched.push(url);
   return new Response('image',{status:missing?404:200,headers:{'content-type':'image/jpeg'}});
  },
  createImageBitmap:async()=>({width:720,height:1280,close(){closed++;}})
 };
 try{
  Object.assign(globalThis,mock);
  const result=await composeFrameGrid(job,new AbortController().signal);
  assert.equal(result.file.type,'image/jpeg');
  assert.equal(fetched[0],'/api/commerce/assets/image-1');assert.equal(fetched.length,14);
  assert.deepEqual(titles.slice(0,2),['Shot 01   0.00s','Shot 02   1.00s']);
  assert.equal(titles[13],'Shot 14   13.00s');assert.equal(drawn,14);assert.equal(closed,14);
  const canceled=new AbortController();canceled.abort();
  await assert.rejects(composeFrameGrid(job,canceled.signal));assert.equal(fetched.length,14);
  missing=true;
  await assert.rejects(composeFrameGrid(job,new AbortController().signal),/第 1 帧不可用/);
  assert.equal(drawn,14);
 }finally{
  for(const key of Object.keys(mock)){
   const desc=Object.getOwnPropertyDescriptor(old,key)?.value;
   if(desc)Object.defineProperty(globalThis,key,desc);else Reflect.deleteProperty(globalThis,key);
  }
 }
}
verifyComposition().then(()=>console.log(JSON.stringify({layouts,frames:14,network:0,ok:true}))).catch(error=>{console.error(error);process.exitCode=1;});
