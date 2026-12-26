export type EraseTool = 'watermark' | 'subtitle' | 'mosaic';
export type EraseRegion = {x:number;y:number;width:number;height:number};
export const ERASE_MAX_DURATION = 30;
export const eraseDurationLimit = (tool:EraseTool) => tool==='subtitle' ? 180 : ERASE_MAX_DURATION;
export const ERASE_MIN_EDGE = .03;
export const ERASE_MAX_AREA = .5;
export const ERASE_MAX_REGIONS = 4;
export type RegionHandle='move'|'nw'|'ne'|'sw'|'se';
const bound=(value:number,min:number,max:number)=>Math.round(Math.max(min,Math.min(max,value))*10000)/10000;
export function drawEraseRegion(x:number,y:number,dx:number,dy:number):EraseRegion{
 const endX=bound(x+dx,0,1),endY=bound(y+dy,0,1);
 const width=bound(Math.abs(endX-x),ERASE_MIN_EDGE,1),height=bound(Math.abs(endY-y),ERASE_MIN_EDGE,1);
 return {x:bound(Math.min(x,endX),0,1-width),y:bound(Math.min(y,endY),0,1-height),width,height};
}
export function moveEraseRegion(box:EraseRegion,handle:RegionHandle,dx:number,dy:number):EraseRegion{
 if(handle==='move')return {...box,x:bound(box.x+dx,0,1-box.width),y:bound(box.y+dy,0,1-box.height)};
 const right=box.x+box.width,bottom=box.y+box.height;
 const x=handle.endsWith('w')?bound(box.x+dx,0,right-ERASE_MIN_EDGE):box.x;
 const y=handle.startsWith('n')?bound(box.y+dy,0,bottom-ERASE_MIN_EDGE):box.y;
 const x2=handle.endsWith('e')?bound(right+dx,x+ERASE_MIN_EDGE,1):right;
 const y2=handle.startsWith('s')?bound(bottom+dy,y+ERASE_MIN_EDGE,1):bottom;
 return {x,y,width:bound(x2-x,ERASE_MIN_EDGE,1-x),height:bound(y2-y,ERASE_MIN_EDGE,1-y)};
}
export const defaultEraseRegion = (tool:EraseTool):EraseRegion => tool==='watermark'
 ? {x:.78,y:.04,width:.18,height:.10} : tool==='mosaic' ? {x:.38,y:.18,width:.24,height:.30} : {x:.08,y:.74,width:.84,height:.20};

export function validateEraseRegions(tool:EraseTool, value:unknown):EraseRegion[] {
 if(!Array.isArray(value)||value.length<1||value.length>ERASE_MAX_REGIONS)throw Error('请选择 1 至 '+ERASE_MAX_REGIONS+' 个'+(tool==='mosaic'?'打码':'擦除')+'区域');
 const regions=value.map(item=>{
  if(!item||typeof item!=='object')throw Error('请选择有效的擦除区域');
  const {x,y,width,height}=item as EraseRegion;
  if([x,y,width,height].some(v=>typeof v!=='number'||!Number.isFinite(v))||x<0||y<0||x+width>1+1e-9||y+height>1+1e-9)throw Error('擦除区域必须位于画面内，坐标范围为 0 至 1');
  if(width<ERASE_MIN_EDGE-1e-9||height<ERASE_MIN_EDGE-1e-9)throw Error('擦除区域的宽、高均不能小于画面的 3%');
  return {x,y,width,height};
 });
 // Match the public UI: overlapping rectangles are counted separately.
 if(regions.reduce((sum,region)=>sum+region.width*region.height,0)>ERASE_MAX_AREA+1e-9)throw Error('擦除区域总面积不能超过画面的 50%');
 return regions;
}

export function validateEraseDuration(duration:number,tool:EraseTool='watermark'):void {
 if(!Number.isFinite(duration)||duration<=0)throw Error('无法读取视频时长，请上传有效的视频文件');
 if(duration>eraseDurationLimit(tool))throw Error('该工具支持 '+eraseDurationLimit(tool)+' 秒以内的视频，请重新选择素材');
}
