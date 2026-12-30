/** Conservative matching of two-column Douyin cards. Never treat fan subgroups as the total. */
export function screenReading(full:string,digits:string){
 const lines=full.normalize('NFKC').split(/\n/).map(x=>x.trim().replace(/(?<=[\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g,'')).filter(Boolean);
 const tight=lines.map(s=>s.replace(/\s/g,''));
 const standard=tight.findIndex(x=>x==='播放量完播率');
 if(standard<0){
  if(tight.some(x=>/数据总览|账号概览|账号数据|昨日关键数据|账号总览/.test(x)))return {review:true,text:'识别到账号概览，请按统计周期核对。账号合计不计入单条播放。\n'+lines.join('\n')};
  const lost=tight.find(s=>/\d\d:\d\d[-–至~]\d\d:\d\d流失最多/.test(s));
  return {review:true,text:lost?'原图标注 '+lost.split('流失最多')[0]+' 流失最多。请补对应台词，不推断曲线百分比。':lines.length?'布局待核对，请核准字段、单位和统计时间。\n'+lines.join('\n'):''};
 }
 const known=digits.normalize('NFKC').split(/\n/).map(x=>x.trim().replace(/\s+%/g,'%').split(/\s+/));
 const out:string[]=[],warnings:string[]=[];
 const pair=(n:number,a:string,b:string)=>{
  const row=(n<0?'':lines[n+1]||'').replace(/\s+%/g,'%').match(/^(\d[\d,]*(?:\.\d+)?)(?:s|秒)?\s+(\d+(?:\.\d+)?%)$/i);
  if(!row||Number.parseFloat(row[2])>100||!known.some(k=>k.length===2&&k[0]===row[1]&&k[1]===row[2])){
   warnings.push('请核对并手填 '+a+'、'+b+'（两次识别未能确认）');return;
  }
  if(a==='播放量'&&!/^\d{1,3}(,\d{3})*$|^\d+$/.test(row[1]))warnings.push('播放次数单位需核对');
  else out.push(a+' '+row[1]+(a==='平均播放时长'?'秒':''));
  out.push(b+' '+row[2]);
 };
 pair(standard,'播放量','完播率');
 pair(tight.findIndex(x=>/^平均播放时长2(s|秒)跳出率$/i.test(x)),'平均播放时长','2秒跳出率');
 const five=tight.findIndex(x=>/^5(s|秒)完播率/i.test(x));
 const match=five<0?null:tight[five+1]?.match(/^(\d+(?:\.\d+)?%)/);
 if(match&&Number.parseFloat(match[1])<=100&&known.some(k=>k[0]===match[1]))out.push('5秒完播率 '+match[1]);
 else if(tight.some(x=>/^5(s|秒)|封面点击率/.test(x)))warnings.push('请核对 5 秒完播和封面点击，未计入');
 return {text:[...out,...warnings].join('\n'),review:warnings.length>0};
}