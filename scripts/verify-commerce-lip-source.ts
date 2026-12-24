import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {commerceFfmpegExecutable} from '../src/commerce/server/commerce-ffmpeg';
import {finalizeLipWav,isOwnedLipSource,lipVoiceArgs} from '../src/commerce/server/lip-source';
import {importCommerceLipSource,lipCatalog,readLipSelection,replaceLipSelection,restoreCommerceLipSource} from '../src/features/digital-human/commerce-lip-source';

async function verify(){
  const id=randomUUID();
  const asset={id,source:'generated' as const,owner:'mine',jobId:'job',type:'video/mp4'};
  const job={id:'job',owner:'mine',status:'succeeded' as const,input:{depthSnapshot:{}},assetIds:[id]};
  assert.ok(isOwnedLipSource('mine',asset,job));
  assert.ok(!isOwnedLipSource('other',asset,job));
  assert.ok(!isOwnedLipSource('mine',{...asset,owner:'other'},job));
  assert.ok(!isOwnedLipSource('mine',asset,{...job,owner:'other'}));
  assert.ok(!isOwnedLipSource('mine',asset,{...job,id:'other-job'}));
  assert.ok(!isOwnedLipSource('mine',asset,{...job,status:'failed'}));
  assert.ok(!isOwnedLipSource('mine',asset,{...job,assetIds:[]}));
  assert.ok(!isOwnedLipSource('mine',asset,{...job,input:{}}));
  assert.ok(!isOwnedLipSource('mine',{...asset,source:'upload'},job));
  assert.throws(()=>finalizeLipWav(Buffer.alloc(500)));
  const catalog=['output_second','per_use','token'].map(billingUnit=>({capabilities:{requiresSourceVideo:true,billingUnit}}));
  catalog.push({capabilities:{requiresSourceVideo:false,billingUnit:'per_use'}});
  assert.deepEqual(lipCatalog(catalog,true),[catalog[0],catalog[3]]);
  assert.deepEqual(lipCatalog(catalog,false),catalog);

  // Optional real local fixtures are only decoded into memory. No storage, model or wallet calls.
  const [, , voiced, muted]=process.argv;
  const ffmpeg=commerceFfmpegExecutable();
  const wav=finalizeLipWav(execFileSync(ffmpeg,voiced?lipVoiceArgs(voiced):[
    '-nostdin','-hide_banner','-f','lavfi','-i','sine=frequency=320:duration=4',
    ...lipVoiceArgs('').slice(6),
  ],{stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:30*1024*1024}));
  assert.equal(wav.readUInt32LE(4),wav.length-8);
  assert.equal(wav.readUInt32LE(40),wav.length-44);
  assert.throws(()=>finalizeLipWav(Buffer.from(wav).fill(0,44)),/音轨为空/);
  const duration=(wav.length-44)/48000;
  assert.ok(duration>1);
  if(muted)assert.throws(()=>execFileSync(ffmpeg,lipVoiceArgs(muted),{stdio:'pipe',windowsHide:true}));
  const video=voiced?readFileSync(voiced):Buffer.from('test-video');
  const requests:string[]=[];
  const upload:Parameters<typeof importCommerceLipSource>[3]=async(file,slot,requestId)=>{
    requests.push(requestId);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),slot==='person'?video:wav);
    return {id:randomUUID(),category:slot==='person'?'video':'audio',width:768,height:1376,duration,url:'mock',size:file.size};
  };
  const source=(includeAudio:boolean):typeof fetch=>async(input,init)=>{
    assert.equal(input,'/api/commerce/digital-human-lip-source?assetId='+id);
    assert.equal(init?.method,'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture');
    const data=new FormData();
    data.set('video',new Blob([new Uint8Array(video)],{type:'video/mp4'}),'test.mp4');
    if(includeAudio)data.set('audio',new Blob([new Uint8Array(wav)],{type:'audio/wav'}),'test.wav');
    data.set('sha256','a'.repeat(64));
    return new Response(data);
  };
  const signal=new AbortController().signal;
  const run=(includeAudio:boolean)=>importCommerceLipSource(id,'fixture',signal,upload,source(includeAudio));
  const ready=await run(true);
  assert.equal(ready.person.category,'video');
  assert.equal(ready.audio?.category,'audio');
  const selection={userId:'owner',videoId:ready.person.id,audioId:ready.audio!.id};
  const historyEntry={state:{__NA:true},replaceState(state:{__NA:boolean},_title:string,url:string){
    this.state=state;location.href=url;
  }};
  const location={href:'https://example.invalid/commerce/toolbox/digital-human?x=1&lipSource='+id};
  const browser={history:historyEntry,location} as unknown as Pick<Window,'history'|'location'>;
  replaceLipSelection(selection,browser);
  assert.equal(new URL(location.href).search,'?x=1');
  assert.equal(historyEntry.state.__NA,true);
  assert.ok(!JSON.stringify(historyEntry.state).includes('mock'));
  const saved=readLipSelection(historyEntry.state,'owner');
  assert.deepEqual(saved,selection);
  assert.equal(readLipSelection(historyEntry.state,'other'),null);
  let restores=0;
  const reload:typeof fetch=async(input,init)=>{
    restores++;
    const url=new URL(String(input),'https://example.invalid');
    assert.equal(url.pathname,'/api/digital-human/assets');
    assert.equal(init?.method,'GET');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture');
    const ids=url.searchParams.getAll('id');
    assert.deepEqual(ids,ids.length===2?[selection.videoId,selection.audioId]:[selection.videoId]);
    return Response.json({assets:ids.length===2?[ready.audio,ready.person]:[ready.person]});
  };
  assert.deepEqual(await restoreCommerceLipSource(saved!,'owner','fixture',signal,reload),ready);
  assert.equal((await restoreCommerceLipSource({...selection,audioId:''},'owner','fixture',signal,reload)).audio,null);
  await assert.rejects(restoreCommerceLipSource(selection,'other','fixture',signal,reload));
  await assert.rejects(restoreCommerceLipSource(selection,'owner','fixture',signal,async()=>new Response(null,{status:404})));
  await assert.rejects(restoreCommerceLipSource(selection,'owner','fixture',signal,async()=>Response.json({assets:[ready.person]})));
  assert.equal(restores,2);
  assert.equal(requests.length,2);
  replaceLipSelection(null,browser);
  assert.equal(readLipSelection(historyEntry.state,'owner'),null);
  assert.deepEqual(historyEntry.state,{__NA:true});
  await run(true);
  assert.deepEqual(requests.slice(0,2),requests.slice(2,4));
  assert.notEqual(requests[0],requests[1]);
  assert.equal((await run(false)).audio,null);
  await assert.rejects(importCommerceLipSource('invalid','fixture',signal,upload,source(true)));
  await assert.rejects(importCommerceLipSource(id,'fixture',signal,upload,async()=>new Response(null,{status:403})),/当前账号/);
  await assert.rejects(importCommerceLipSource(id,'fixture',AbortSignal.abort(),upload,source(true)));
  assert.equal(requests.length,5);
  console.log({verified:'owner, receipt, WAV, original video, replacement audio, replay, failure and cancellation',duration,mutedTest:!!muted});
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
