export type RemixCut = {assetId:string;start:string;duration:string};
export const remixCutLimit=12;
export const secondsText=(milliseconds:number)=>String(milliseconds/1000);

// Work in whole milliseconds so every cut survives quote validation and reordering.
export function splitRemixSources(sources:readonly {id:string;duration:number}[],target:number) {
  if(!sources.length||sources.length>3||!Number.isFinite(target)||target<2||target>60)throw Error('请选择 1 至 3 个视频并设置成片时长。');
  const capacities=sources.map(source=>Math.floor(source.duration*1000));
  if(capacities.some(ms=>!Number.isFinite(ms)||ms<100))throw Error('请等视频时长读取完成，或手动添加片段。');
  const budget=Math.min(Math.round(target*1000),capacities.reduce((a,b)=>a+b,0));
  if(budget<2000)throw Error('素材总时长不足 2 秒，请添加视频。');
  const allocations=capacities.map(()=>0);
  let left=budget;
  // Share unused time from short sources among longer ones.
  for(const {index,ms} of capacities.map((ms,index)=>({ms,index})).sort((a,b)=>a.ms-b.ms)) {
    const remaining=allocations.filter(value=>!value).length;
    allocations[index]=Math.min(ms,Math.floor(left/remaining));
    left-=allocations[index];
  }
  const groups=sources.map(({id},index)=>{
    const amount=allocations[index], length=capacities[index];
    const count=Math.min(4,Math.floor(amount/100),Math.max(2,Math.ceil(amount/3000)));
    return Array.from({length:count},(_,n)=>{
      const duration=Math.floor(amount*(n+1)/count)-Math.floor(amount*n/count);
      const start=Math.floor(amount*n/count)+Math.floor((length-amount)*(2*n+1)/(2*count));
      return {assetId:id,start:secondsText(Math.max(0,Math.min(length-duration,start))),duration:secondsText(duration)};
    });
  });
  // Alternate between sources and keep each source's internal time order.
  const cuts:RemixCut[]=[];
  for(let n=0;n<4;n++)for(const group of groups)if(group[n])cuts.push(group[n]);
  return {cuts,target:budget/1000};
}
