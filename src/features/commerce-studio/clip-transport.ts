import type {ClipRange} from './clip-sequence';

// The position control uses a 30 fps editing ruler. Media seeks and exports
// continue to use source seconds, regardless of input frame rate.
export const timelineRate=30;
export function clockParts(seconds:number){
  const frames=Math.max(0,Math.round(seconds*timelineRate));
  return [Math.floor(frames/(60*timelineRate)),Math.floor(frames/timelineRate)%60,frames%timelineRate]
    .map(n=>String(n).padStart(2,'0'));
}
export function enteredTime(parts:string[],duration:number){
  if(parts.length!==3||!parts.every(s=>/^\d{1,2}$/.test(s)))return null;
  const [m,s,f]=parts.map(Number);
  if(s>59||f>=timelineRate)return null;
  const frames=(m*60+s)*timelineRate+f;
  if(frames>Math.round(duration*timelineRate))return null;
  return Math.min(duration,frames/timelineRate);
}
export function makeTrack(segments:ClipRange[]){
  let total=0;
  const clips=segments.map((clip,i)=>{
    const start=total;
    total+=clip.end-clip.start;
    return {clip,i,start,end:total};
  });
  return {clips,total};
}
export function locateClip(track:ReturnType<typeof makeTrack>,cursor:number){
  const time=Math.max(0,Math.min(cursor,track.total));
  const item=track.clips.find(c=>time<c.end-1e-7)??track.clips.at(-1);
  if(!item)return;
  const source=Math.min(item.clip.end,Math.max(item.clip.start,item.clip.start+time-item.start));
  return {...item,source};
}
export function snapPlayhead(track:ReturnType<typeof makeTrack>,cursor:number,pixels:number){
  if(pixels<=0||!Number.isFinite(pixels))return cursor;
  const threshold=Math.min(.25,8*Math.max(5,Math.ceil(track.total))/pixels);
  let picked=cursor,nearest=Infinity;
  for(const t of [0,...track.clips.map(c=>c.end)]){
    const distance=Math.abs(cursor-t);
    if(distance<=threshold&&distance<nearest){picked=t;nearest=distance;}
  }
  return picked;
}
export function splitClip(track:ReturnType<typeof makeTrack>,cursor:number){
  const here=locateClip(track,cursor);
  if(!here||track.clips.length>=16)return null;
  const cut=Math.round(here.source*1000)/1000;
  if(cut-here.clip.start<.001||here.clip.end-cut<.001)return null;
  const values=track.clips.map(c=>c.clip);
  values.splice(here.i,1,{start:here.clip.start,end:cut},{start:cut,end:here.clip.end});
  return values;
}
