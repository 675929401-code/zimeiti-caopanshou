import {linkEdit} from './conversation-work-index';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {commerceFfmpegExecutable} from './commerce-ffmpeg';
import {runtimeDir,get,put,list,claim,transaction} from './store';
import {readAsset,storeAsset} from './assets';
import {clipSequence,type ClipRange} from '../../features/commerce-studio/clip-sequence';
import {validateEraseRegions,validateEraseDuration,eraseDurationLimit,type EraseTool,type EraseRegion} from '../media-edit-regions';

export type EditInput={briefId?:string;requestId:string;assetId:string;tool:'trim'|'enhance'|'watermark'|'subtitle'|'mosaic';start:number;end:number;resolution?:number;fps?:number;segments?:ClipRange[];replacementId?:string;eraseWindow?:ClipRange;box?:EraseRegion;boxes?:EraseRegion[]};
export type EditJob={id:string;owner:string;input:EditInput;status:'queued'|'running'|'succeeded'|'failed';createdAt:number;updatedAt:number;assetId?:string;error?:string;recoveryAttempts?:number;recoveredAt?:number;batch?:{id:string;index:number;count:number}};
const state=globalThis as unknown as {commerceMediaActive?:Set<string>};const active=state.commerceMediaActive||=new Set<string>();
export const edits=(owner:string)=>list<EditJob>('media-edits',owner);
const save=(value:EditJob)=>{value.updatedAt=Date.now();put('media-edits',value.id,value.owner,value);};
// Commit the entire list before dispatch. A lost response must recover the same child jobs.
export function createClipBatch(owner:string,body:{briefId?:string;requestId:string;assetId:string;segments:unknown}){
 const {requestId,assetId}=body;
 if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/.test(requestId)||typeof assetId!=='string'||assetId.length>80)throw Error('请重新确认导出参数');
 const cuts=clipSequence(body.segments);
 if(!cuts.length||cuts.some(c=>c.end-c.start<.09999))throw Error('请添加至少一个长度不小于 0.1 秒的片段');
 const fingerprint=createHash('sha256').update(JSON.stringify({assetId,cuts,briefId:body.briefId})).digest('hex');
 return transaction(()=>{
  const batch=claim(owner+':clip-batch:'+requestId,fingerprint,crypto.randomUUID());
  if(!batch.created){
   const ids=get<string[]>('clip-batches',batch.id,owner);
   if(!ids||ids.length!==cuts.length)throw Error('原导出清单不可用，请查看资产库');
   return ids.map(id=>{
    const job=get<EditJob>('media-edits',id,owner);
    if(!job)throw Error('原导出记录不完整，请查看资产库');
    return job;
   });
  }
  const source=readAsset(assetId,owner);
  if(!source?.type.startsWith('video/'))throw Error('请重新选择当前账号的原视频');
  if(edits(owner).some(j=>['queued','running'].includes(j.status)))throw Error('请等待当前剪辑任务结束后再分别导出');
  const now=Date.now();
  const jobs=cuts.map((range,index):EditJob=>({
   id:crypto.randomUUID(),owner,createdAt:now,updatedAt:now,status:'queued',
   batch:{id:batch.id,index,count:cuts.length},
   input:{tool:'trim',assetId,requestId:crypto.randomUUID(),...range,segments:[range]}
  }));
  for(const job of jobs){
    linkEdit(owner,body.briefId,'clips',[assetId],job.id);
    save(job);
  }
  put('clip-batches',batch.id,owner,jobs.map(job=>job.id));
  return jobs;
 });
}
export function createEdit(owner:string,input:EditInput){
 if(!/^[a-f0-9-]{36}$/.test(input.requestId)||!['trim','enhance','watermark','subtitle','mosaic'].includes(input.tool))throw Error('处理参数无效');
 const asset=readAsset(input.assetId,owner);if(!asset||!asset.type.startsWith('video/'))throw Error('请选择当前工作室的视频');
 const erase=input.tool==='watermark'||input.tool==='subtitle'||input.tool==='mosaic';
 if(input.eraseWindow!==undefined){if(input.tool!=='watermark'&&input.tool!=='subtitle')throw Error('该工具不支持时段擦除');input={...input,eraseWindow:clipSequence([input.eraseWindow])[0]};}
 if(input.replacementId!==undefined){
   if(input.tool!=='trim'||input.segments!==undefined||typeof input.replacementId!=='string'||input.assetId===input.replacementId)
     throw Error('替换片段需要另一条独立视频，不能同时应用剪辑列表');
   const replacement=readAsset(input.replacementId,owner);
   if(!replacement?.type.startsWith('video/'))throw Error('替换片段不存在，请重新选择');
   clipSequence([{start:input.start,end:input.end}]);
   if(input.end-input.start<.1)throw Error('替换片段至少需要 0.1 秒');
 }
 if(input.segments!==undefined){if(input.tool!=='trim')throw Error('当前工具不支持剪辑列表');input={...input,segments:clipSequence(input.segments)};}
 if(!erase&&!input.segments?.length&&(!Number.isFinite(input.start)||!Number.isFinite(input.end)||input.start<0||input.end<=input.start||input.end-input.start>300))throw Error('请选择不超过 300 秒的有效时间范围');
 if(input.tool==='enhance'&&![720,1080,1440,2160].includes(Number(input.resolution)))throw Error('请选择目标分辨率');
 if(input.fps!==undefined&&(input.tool!=='enhance'||![30,60].includes(input.fps)))throw Error('请选择支持的补帧设置');
 if(erase){const boxes=validateEraseRegions(input.tool as 'watermark'|'subtitle'|'mosaic',input.boxes??(input.box?[input.box]:undefined));input={...input,boxes,box:boxes[0],start:0,end:0};}
 return transaction(()=>{const id=crypto.randomUUID();const result=claim(`${owner}:edit:${input.requestId}`,createHash('sha256').update(JSON.stringify(input)).digest('hex'),id);if(!result.created)return get<EditJob>('media-edits',result.id,owner)!;
 if(edits(owner).filter(j=>['queued','running'].includes(j.status)).length>=2)throw Error('已有两个视频正在处理');
 const value:EditJob={id,owner,input,status:'queued',createdAt:Date.now(),updatedAt:Date.now()};
 if(input.briefId!==undefined&&input.tool!=='trim')throw Error('原草稿仅支持剪辑导出。');
 linkEdit(owner,input.briefId,input.replacementId?'replace':'clips',[input.assetId],value.id);
 save(value);return value;});
}
export function runFFmpeg(args:string[],timeout=300000,outputLimit=16000,cwd?:string,binary?:{limit:number;chunks:Buffer[]}){return new Promise<string>((resolve,reject)=>{const executable=commerceFfmpegExecutable();if(!executable){reject(Error('视频处理程序未安装'));return;}const child=spawn(executable,args,{cwd,windowsHide:true,stdio:['ignore',binary?'pipe':'ignore','pipe'],shell:false});
  if(binary&&child.stdout){
    let length=0;
    child.stdout.on('data',(chunk:Buffer)=>{
      length+=chunk.length;
      if(length>binary.limit){child.kill();reject(Error('媒体内容超过允许长度'));return;}
      binary.chunks.push(chunk);
    });
  }
  let output='';const timer=setTimeout(()=>{child.kill();reject(Error('视频处理超时'));},timeout);child.stderr!.on('data',chunk=>{output=(output+chunk.toString()).slice(-outputLimit);});child.on('error',()=>{clearTimeout(timer);reject(Error('视频处理程序无法启动'));});child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error('视频处理失败，请检查文件与选择的区域'));});});}
export async function probeEraseVideo(sourcePath:string,tool:EraseTool='watermark'){
 const info=await runFFmpeg(['-hide_banner','-nostdin','-protocol_whitelist','file,pipe','-i',sourcePath,'-map','0:v:0','-an','-frames:v','1','-vf','showinfo','-f','null','-'],20000);
 const dimensions=info.match(/\bs:(\d+)x(\d+)/),clock=info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
 if(!dimensions||!clock)throw Error('无法读取视频尺寸或时长，请上传有效的视频文件');
 const duration=Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]);
 validateEraseDuration(duration,tool);
 // FFmpeg's Duration header rounds to hundredths. Near the limit, use the
 // original video packet time base so e.g. 30.001 seconds cannot round down.
 const limit=eraseDurationLimit(tool);
 if(duration>=limit-.01){
  const timeBase=info.match(/config in time_base:\s*(\d+)\/(\d+)/);
  if(!timeBase)throw Error('无法精确核对视频时长，请重新选择素材');
  const packets=await runFFmpeg(['-hide_banner','-nostdin','-debug_ts','-protocol_whitelist','file,pipe','-i',sourcePath,'-t',String(limit+1),'-map','0:v:0','-an','-c:v','copy','-f','null','-'],20000);
  const ends=[...packets.matchAll(/demuxer\+ffmpeg ->[^\r\n]*type:video pkt_pts:(-?\d+)[^\r\n]*?duration:(\d+) duration_time:/g)].map(match=>(Number(match[1])+Number(match[2]))*Number(timeBase[1])/Number(timeBase[2]));
  if(!ends.length)throw Error('无法精确核对视频时长，请重新选择素材');
  validateEraseDuration(Math.max(duration,...ends),tool);
 }
 return {width:Number(dimensions[1]),height:Number(dimensions[2]),duration};
}

export function eraseFilters(tool:'watermark'|'subtitle'|'mosaic',boxes:EraseRegion[],width:number,height:number):string[]{
 const filters:string[]=[];
 if(tool==='mosaic'){
  const boxesM=validateEraseRegions('mosaic',boxes);
  let cur='0:v';const parts:string[]=[];
  boxesM.forEach((box,i)=>{
   const x=Math.max(0,Math.floor(box.x*width)),y=Math.max(0,Math.floor(box.y*height));
   const w=Math.max(2,Math.floor(box.width*width)),h=Math.max(2,Math.floor(box.height*height));
   const cw=Math.max(2,Math.floor(w/14)),ch=Math.max(2,Math.floor(h/14));
   const out=i===boxesM.length-1?'vout':'b'+i;
   parts.push(`[${cur}]split=2[bg${i}][fg${i}];`);
   parts.push(`[fg${i}]crop=${w}:${h}:${x}:${y},scale=${cw}:${ch}:flags=neighbor,scale=${w}:${h}:flags=neighbor[msk${i}];`);
   parts.push(`[bg${i}][msk${i}]overlay=${x}:${y}[${out}];`);
   cur=out;
  });
  return [parts.join('')];
 }
 if(tool==='watermark'&&Math.max(width,height)>2048){const factor=2048/Math.max(width,height);width=Math.max(2,Math.floor(width*factor/2)*2);height=Math.max(2,Math.floor(height*factor/2)*2);filters.push(`scale=${width}:${height}:flags=lanczos`);}
 for(const box of validateEraseRegions(tool,boxes)){
  // delogo requires a one-pixel border; edge selections retain that margin.
  const x=Math.max(1,Math.floor(box.x*width)),y=Math.max(1,Math.floor(box.y*height));
  const w=Math.min(width-x-2,Math.floor(box.width*width)),h=Math.min(height-y-2,Math.floor(box.height*height));
  if(w<2||h<2)throw Error('素材尺寸过小，所选区域无法处理');
  filters.push(`delogo=x=${x}:y=${y}:w=${w}:h=${h}`);
 }
 return filters;
}
export function recoverStaleEdit(id:string,owner:string,now=Date.now(),staleAfterMs=10*60_000){
 return transaction(()=>{
  const value=get<EditJob>('media-edits',id,owner);
  if(!value||value.status!=='running'||value.updatedAt>now-staleAfterMs)return false;
  value.status='queued';value.error=undefined;value.recoveryAttempts=Number(value.recoveryAttempts||0)+1;value.recoveredAt=now;save(value);return true;
 });
}
async function replacePicture(sourcePath:string,replacementPath:string,range:ClipRange,output:string){
 const probe=async(file:string)=>{
   const info=await runFFmpeg(['-hide_banner','-nostdin','-protocol_whitelist','file,pipe','-i',file,
     '-map','0:v:0','-frames:v','1','-an','-vf','showinfo','-f','null','-'],30000);
   const dimensions=info.match(/\bs:(\d+)x(\d+)/),clock=info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
   if(!dimensions||!clock)throw Error('无法读取视频尺寸或时长，请检查素材');
   return {width:Number(dimensions[1]),height:Number(dimensions[2]),duration:Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3])};
 };
 const original=await probe(sourcePath),take=await probe(replacementPath);
 const [{start,end}]=clipSequence([range]);
 if(original.duration>300.01||end>original.duration+.01)throw Error('所选片段超出原片时间范围');
 if(take.duration+.01<end-start)throw Error('替换视频比选定时段短，请缩短范围或更换视频');
 const size=2*Math.ceil(original.width/2)+':'+2*Math.ceil(original.height/2);
 // The original is the time base. The overlay is bounded by [start,end), and
 // only the original audio is mapped, so cuts never shift subsequent frames.
 const graph=[
   '[0:v:0]pad='+size+',setsar=1,setpts=PTS-STARTPTS[base]',
   '[1:v:0]trim=duration='+(end-start)+',scale='+size+':force_original_aspect_ratio=increase,crop='+size+',setsar=1,setpts=PTS-STARTPTS+'+start+'/TB[take]',
   "[base][take]overlay=0:0:eof_action=repeat:enable='gte(t,"+start+")*lt(t,"+end+")'[v]",
 ];
 await runFFmpeg(['-hide_banner','-nostdin','-y','-protocol_whitelist','file,pipe','-i',sourcePath,
   '-protocol_whitelist','file,pipe','-i',replacementPath,'-filter_complex',graph.join(';'),
   '-map','[v]','-map','0:a:0?','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',output]);
}

export async function runEdit(id:string,owner:string){
 if(active.has(id))return;
 const value=transaction(()=>{
  const current=get<EditJob>('media-edits',id,owner);
  if(!current||current.status!=='queued')return undefined;
  if(current.batch&&edits(owner).filter(j=>j.status==='running').length>=2)return undefined;
  current.status='running';save(current);return current;
 });
 if(!value)return;
 active.add(id);let output='';try{const source=readAsset(value.input.assetId,owner);if(!source)throw Error('源视频已删除');const sourcePath=path.join(runtimeDir(),'assets',source.id);const directory=path.join(runtimeDir(),'media-work');await fs.mkdir(directory,{recursive:true});output=path.join(directory,id+'.mp4');const input=value.input;const filters:string[]=[];
 if(input.tool==='enhance'&&input.fps)filters.push('tpad=stop_mode=clone:stop_duration=0.25','framerate=fps='+input.fps);
 if(input.tool==='enhance')filters.push(`hqdn3d=1.5:1.5:3:3,scale=-2:${input.resolution}:flags=lanczos,unsharp=5:5:0.5`);
 const erase=input.tool==='watermark'||input.tool==='subtitle'||input.tool==='mosaic';
 if(erase){const info=await probeEraseVideo(sourcePath,input.tool as EraseTool);if(input.eraseWindow&&input.eraseWindow.end>info.duration+.01)throw Error('擦除时段超出原片时长');const window=input.eraseWindow;filters.push(...eraseFilters(input.tool as 'watermark'|'subtitle'|'mosaic',input.boxes??(input.box?[input.box]:[]),info.width,info.height).map(filter=>window&&filter.startsWith('delogo=')?filter+":enable='between(t,"+window.start+','+window.end+")'":filter));}
 if(input.tool==='trim'&&input.replacementId){
  const take=readAsset(input.replacementId,owner);
  if(!take?.type.startsWith('video/'))throw Error('替换片段不可用，原片已保留');
  await replacePicture(sourcePath,path.join(runtimeDir(),'assets',take.id),input,output);
 }
 else if(input.tool==='trim'&&input.segments?.length){
  const sequence=clipSequence(input.segments);
  const info=await runFFmpeg(['-hide_banner','-nostdin','-protocol_whitelist','file,pipe','-i',sourcePath,'-map','0:v:0','-frames:v','1','-an','-f','null','-'],20000);
  const clock=info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/),audio=/Stream #0:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio:/.test(info);
  if(!clock)throw Error('无法读取源视频时长');
  const length=Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]);
  if(sequence.some(clip=>clip.end>length+.01))throw Error('剪辑片段超出原片时长');
  const graph:string[]=[],inputs:string[]=[];
  sequence.forEach(({start,end},i)=>{
    graph.push('[0:v:0]trim=start='+start+':end='+end+',setpts=PTS-STARTPTS[v'+i+']');
    if(audio)graph.push('[0:a:0]atrim=start='+start+':end='+end+',asetpts=PTS-STARTPTS[a'+i+']');
    inputs.push('[v'+i+']'+(audio?'[a'+i+']':''));
  });
  graph.push(inputs.join('')+'concat=n='+sequence.length+':v=1:a='+(audio?'1[v][a]':'0[v]'));
  await runFFmpeg(['-hide_banner','-nostdin','-y','-protocol_whitelist','file,pipe','-i',sourcePath,'-filter_complex',graph.join(';'),'-map','[v]',...(audio?['-map','[a]']:[]),'-map_metadata','-1','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',output]);
 }
 else if(input.tool==='mosaic'){await runFFmpeg(['-hide_banner','-nostdin','-y','-protocol_whitelist','file,pipe','-i',sourcePath,'-filter_complex',filters.join(','),'-map','[vout]','-map','0:a?','-map_metadata','-1','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',output]);}
 else{await runFFmpeg(['-hide_banner','-nostdin','-y','-protocol_whitelist','file,pipe',...(erase?[]:['-ss',String(input.start)]),'-i',sourcePath,...(erase?[]:['-t',String(input.end-input.start)]),'-map','0:v:0','-map','0:a?','-map_metadata','-1',...(filters.length?['-vf',filters.join(',')]:[]),'-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',...(input.tool==='subtitle'?['-t',String(eraseDurationLimit(input.tool))]:[]),output]);}
 const result=await storeAsset(owner,await fs.readFile(output),'video/mp4',`${value.batch?'切片-'+(value.batch.index+1)+'-'+input.start+'s-'+input.end+'s':input.tool}-${source.name.replace(/\.[^.]+$/,'')}.mp4`,'generated',id,undefined,`media-edit:${id}`);value.assetId=result.id;value.status='succeeded';save(value);
 }catch(error){value.status='failed';value.error=error instanceof Error?error.message:'视频处理失败';save(value);}finally{active.delete(id);if(output)await fs.unlink(output).catch(()=>{});}}
