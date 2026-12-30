export type Dot={x:number;y:number};
export function measureCurve(points:Dot[],seconds:number,ceiling:number,floor:number){
 const [origin,end,...dots]=points;
 if(!origin||!end||!dots.length||points.some(p=>![p.x,p.y].every(f=>Number.isFinite(f)&&f>=0&&f<=1)))return [];
 if(!Number.isFinite(seconds)||seconds<=0||seconds>86400||!Number.isFinite(ceiling)||ceiling>100||!(floor>=0&&floor<ceiling)||end.x-origin.x<.08||origin.y-end.y<.05)return [];
 if(dots.some(p=>p.x<origin.x||p.x>end.x||p.y<end.y||p.y>origin.y))return [];
 return dots.map(p=>({second:Number((seconds*(p.x-origin.x)/(end.x-origin.x)).toFixed(1)),percent:Number((floor+(ceiling-floor)*(origin.y-p.y)/(origin.y-end.y)).toFixed(1))})).sort((a,b)=>a.second-b.second);
}
export function describeCurve(data:ReturnType<typeof measureCurve>){
 if(!data.length)return '';
 const changes=data.slice(1).map((p,i)=>({from:data[i],to:p,drop:data[i].percent-p.percent})).sort((a,b)=>b.drop-a.drop);
 const d=changes[0];
 return '留存曲线手动标点估读（仅限选中区间）：'+data.map(p=>'约 '+p.second+' 秒 '+p.percent+'%').join('，')+(d&&d.drop>0&&d.to.second>d.from.second?'。所标相邻点降幅最大区间 '+d.from.second+' 至 '+d.to.second+' 秒，约降 '+Number(d.drop.toFixed(1))+' 个百分点。请与这一段文案核对，不直接归因。':'');
}
