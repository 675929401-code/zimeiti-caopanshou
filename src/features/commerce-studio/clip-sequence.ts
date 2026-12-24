export type ClipRange={start:number;end:number};

export const clipDragType='application/x-commerce-selected-clip';
export function clipSourceEnd(duration:number){
  return Number.isFinite(duration)&&duration>0?Math.min(300,Math.floor(duration*1000+1e-7)/1000):0;
}

// Cut only at caption boundaries. Keep contiguous speech together when captions overlap.
export function splitAtPauses(rows:ClipRange[],duration:number,count:number):ClipRange[]{
  if(!Number.isInteger(count)||count<2||count>16)throw Error('请选择 2 至 16 段');
  if(!Number.isFinite(duration)||duration<=0||duration>300.01||!rows.length)throw Error('请先选择 5 分钟内的原片和对应字幕');
  const end=clipSourceEnd(duration);
  const options:{at:number;pause:number}[]=[];
  let spokenUntil=0;
  for(const [i,row] of rows.entries()){
    if(row.end>end+.02)throw Error('第 '+(i+1)+' 条字幕超过原片时长，请先校对时间轴');
    if(i&&row.start>=spokenUntil){
      const at=Math.round((row.start+spokenUntil)*500)/1000;
      if(at>=.1&&end-at>=.1)options.push({at,pause:row.start-spokenUntil});
    }
    spokenUntil=Math.max(spokenUntil,row.end);
  }
  const points=[0,end];
  for(const {at} of options.sort((a,b)=>b.pause-a.pause)){
    if(points.every(v=>Math.abs(v-at)>=.09999))points.push(at);
    if(points.length>count)break;
  }
  if(points.length<=count)throw Error('可用的字幕间隔不足，请减少段数或手动选段');
  points.sort((a,b)=>a-b);
  return clipSequence(points.slice(1).map((end,i)=>({start:points[i],end})));
}

export function clipSequence(value:unknown):ClipRange[]{
  if(!Array.isArray(value)||value.length>16)throw Error('剪辑列表最多支持 16 段');
  let total=0;
  return value.map((entry,index)=>{
    if(!entry||typeof entry!=='object')throw Error('剪辑片段格式无效');
    const {start,end}=entry;
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>300)throw Error('第 '+(index+1)+' 段时间范围无效');
    total+=end-start;
    if(total>300)throw Error('导出成片合计最长 300 秒');
    return {start,end};
  });
}
