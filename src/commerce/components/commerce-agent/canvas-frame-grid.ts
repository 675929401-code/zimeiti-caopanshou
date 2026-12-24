import {MAX_FRAME_RESULTS,type ExtractedFrame,type FrameExtractionJob} from '../../frame-extraction-types';

type Size={width:number;height:number};
const maxSide=3072;
const maxBytes=8*1024*1024;

export function orderedGridFrames(job:FrameExtractionJob):ExtractedFrame[]{
 const frames=job.frames;
 if(job.status!=='succeeded'||!job.sourceAssetId||job.input.assetId!==job.sourceAssetId||
    !frames.length||frames.length>MAX_FRAME_RESULTS||job.plannedCount!==frames.length||
    new Set(frames.map(f=>f.index)).size!==frames.length||
    frames.some(f=>!f.assetId||f.sourceAssetId!==job.sourceAssetId||!Number.isSafeInteger(f.index)||
     f.index<1||f.index>frames.length||!Number.isFinite(f.time)||f.time<0))
  throw Error('原片抽帧记录不完整，请核对原任务。');
 // A single-frame shot may legitimately have identical start and end frames.
 return [...frames].sort((a,b)=>a.time-b.time||a.index-b.index);
}

export function frameGridLayout(count:number,first:Size){
 if(!Number.isInteger(count)||count<1||count>MAX_FRAME_RESULTS||
    ![first.width,first.height].every(v=>Number.isFinite(v)&&v>0))throw Error('抽帧尺寸或数量无效。');
 // Prefer an almost-square sheet. Portrait video needs more columns than landscape.
 const ratio=Math.min(2.4,Math.max(.4,first.width/first.height));
 // Compact short clips so blank slots cannot look like missing shots.
 const columns=count===4?2:Math.min(count,Math.max(1,Math.round(Math.sqrt(count/ratio))));
 const rows=Math.ceil(count/columns);
 const cellWidth=Math.floor(Math.min(896,896*ratio,maxSide/columns,maxSide/rows/(1/ratio+.1)));
 const header=Math.floor(.1*cellWidth);
 const cellHeight=Math.floor(cellWidth/ratio)+header;
 return {columns,rows,header,cellWidth,cellHeight,width:cellWidth*columns,height:cellHeight*rows};
}

export function frameGridCell(grid:ReturnType<typeof frameGridLayout>,offset:number,source:Size){
 const left=offset%grid.columns*grid.cellWidth,top=Math.floor(offset/grid.columns)*grid.cellHeight;
 const width=grid.cellWidth-2,height=grid.cellHeight-grid.header-2;
 const scale=Math.min(width/source.width,height/source.height);
 const w=source.width*scale,h=source.height*scale;
 return {left,top,x:left+1+(width-w)/2,y:top+grid.header+1+(height-h)/2,width:w,height:h};
}

async function loadFrame(frame:ExtractedFrame,signal:AbortSignal){
 const response=await fetch('/api/commerce/assets/'+encodeURIComponent(frame.assetId),{
  credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal
 });
 if(!response.ok||!/^image\/(?:jpeg|png|webp)\b/i.test(response.headers.get('content-type')||''))
  throw Error('第 '+frame.index+' 帧不可用，请核对原任务的图片资产。');
 return createImageBitmap(await response.blob());
}

function encode(sheet:HTMLCanvasElement,quality:number){
 return new Promise<Blob>((resolve,reject)=>sheet.toBlob(blob=>{
  if(blob?.size&&blob.type==='image/jpeg')resolve(blob);
  else reject(Error('无法保存分镜图，请重新操作。'));
 },'image/jpeg',quality));
}

// Draw one local image at a time, releasing the decoded frame immediately. The
// only allocated output canvas is bounded even for the longest allowed source.
export async function composeFrameGrid(job:FrameExtractionJob,signal:AbortSignal){
 const frames=orderedGridFrames(job);
 const sheet=document.createElement('canvas');
 let grid:ReturnType<typeof frameGridLayout>|undefined;
 try{
  for(const [i,frame] of frames.entries()){
   signal.throwIfAborted();
   const bitmap=await loadFrame(frame,signal);
   try{
    if(!grid){
     grid=frameGridLayout(frames.length,bitmap);
     sheet.width=grid.width;sheet.height=grid.height;
    }
    const ctx=sheet.getContext('2d',{alpha:false});
    if(!ctx)throw Error('当前浏览器无法拼接分镜图。');
    if(!i){ctx.fillStyle='#fff';ctx.fillRect(0,0,grid.width,grid.height);}
    const cell=frameGridCell(grid,i,bitmap);
    ctx.fillStyle='#15181e';ctx.textBaseline='middle';
    ctx.font='600 '+Math.floor(grid.header*.65)+'px sans-serif';
    const title='Shot '+String(i+1).padStart(2,'0')+'   '+frame.time.toFixed(2)+'s';
    ctx.fillText(title,cell.left+4,cell.top+grid.header/2,grid.cellWidth-8);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,cell.x,cell.y,cell.width,cell.height);
   }finally{bitmap.close();}
  }
  signal.throwIfAborted();
  let blob=await encode(sheet,.92);
  if(blob.size>maxBytes)blob=await encode(sheet,.78);
  if(blob.size>maxBytes)throw Error('分镜图超过 8 MB，请缩短原片后再试。');
  signal.throwIfAborted();
  return {file:new File([blob],'分镜图-'+frames.length+'格-'+job.id.slice(0,8)+'.jpg',{type:blob.type}),frames};
 }finally{sheet.width=0;sheet.height=0;}
}
