// All times are relative to the first displayed video packet, not the container start.
// Use decoder timestamps, including for variable frame rate and non-zero source PTS.
export function sampleReferenceFrames(duration:number,cuts:number[],max:number,timestamps:number[]) {
  const times=[...new Set(timestamps.filter(t=>Number.isFinite(t)&&t>=0&&t<duration))].sort((a,b)=>a-b);
  const last=times.length-1;
  if(last<0||max<2)throw Error('未读到可用的视频帧');
  const points=new Map<number,{reasons:Set<string>;requested:number}>();
  function add(index:number,reason:string,requested=times[index]){
    if(index<0||index>last)return;
    const previous=points.get(index);
    if(previous)previous.reasons.add(reason);
    else if(points.size<max)points.set(index,{reasons:new Set([reason]),requested});
  }
  function at(time:number){
    let low=0,high=last;
    while(low<high){
      const mid=(low+high)>>1;
      if(times[mid]<time-1e-7)low=mid+1;
      else high=mid;
    }
    return low;
  }
  add(0,'first');add(last,'last');
  // Reserve coverage across the clip. Spend the cut budget in pairs, never on
  // one side of every other edit. FFmpeg showinfo rounds PTS to six digits.
  const transitions=[...new Set(cuts.filter(t=>t>0&&t<duration&&t<=times[last]+.0001).map(t=>{
    const index=at(t);
    return index>0&&Math.abs(times[index-1]-t)<.0001?index-1:index;
  }).filter(i=>i>0))].sort((a,b)=>a-b);
  const count=Math.min(transitions.length,Math.floor((max-2)*.4));
  for(let i=0;i<count;i++){
    const index=transitions[Math.floor((i+.5)*transitions.length/count)];
    add(index-1,'before-cut');add(index,'after-cut');
  }
  // Fill the largest uncovered interval first. Static shots still need action
  // samples; don't pad a short clip with identical end frames.
  const target=Math.min(max,times.length,Math.max(points.size+2,Math.ceil(duration*1.5)+1,6));
  while(points.size<target){
    const sorted=[...points.keys()].sort((a,b)=>a-b);
    let gap=0,start=0,end=0;
    for(let i=1;i<sorted.length;i++){
      const a=sorted[i-1],b=sorted[i];
      if(b-a>1&&times[b]-times[a]>gap){gap=times[b]-times[a];start=a;end=b;}
    }
    if(!gap)break;
    const mid=(times[start]+times[end])/2;
    add(Math.min(end-1,Math.max(start+1,at(mid))),'uniform',mid);
  }
  return [...points].sort(([a],[b])=>a-b).map(([index,value])=>({
    time:times[index],requested:value.requested,reasons:[...value.reasons],
  }));
}

export function depthClipTimeline(seconds:number,cuts:number[],times:number[]){
  const samples=sampleReferenceFrames(seconds,cuts,16,times);
  const changes=[...new Set(cuts.filter(t=>Number.isFinite(t)&&t>0&&t<seconds).map(t=>+t.toFixed(3)))].filter(t=>t>0&&t<seconds).sort((a,b)=>a-b);
  // Keep cut counts exact even when it would be misleading to send a partial shot list.
  return {cutCount:changes.length,cuts:changes.length<=32?changes:[],
    samples:samples.map(p=>({at:p.time,reason:p.reasons.includes('after-cut')?'切换后':p.reasons.includes('before-cut')?'切换前':p.reasons.includes('first')?'开头':p.reasons.includes('last')?'结尾':'过程'}))};
}
