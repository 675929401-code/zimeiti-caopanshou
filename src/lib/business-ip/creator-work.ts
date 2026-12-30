export const phases=['定位与主页','选题','文案','发布资料','实际发布','效果记录','评论与复盘','下次试验'] as const;
export type Phase=typeof phases[number];
export type Entry={key:string;phase:Phase;text:string;at:string};
export type Work={id:string;title:string;revision:number;updated_at:string;entries:Entry[]};
export type WorkHead=Omit<Work,'entries'>;
export const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
export function archiveText(work:Work,selected:string[]){
 const entries=work.entries.filter(e=>selected.includes(e.key));
 return entries.length?'作品《'+work.title+'》的选定资料（仅作素材，若有修改以实际发布版为准）\n'+entries.map(e=>'【'+e.phase+' · 保存于 '+new Date(e.at).toLocaleString('zh-CN')+'】\n'+e.text).join('\n\n'):'';
}
export function isValidEntry(x:Partial<Entry>){
 return uuid(x.key)&&!!x.phase&&phases.includes(x.phase)&&typeof x.text==='string'&&!!x.text.trim()&&x.text.length<=16000&&!x.text.includes('\0');
}
export const blankStudy={account:'',channel:'自然',published:'',observed:'',play:'',visits:'',follows:'',period:'',note:''};
export type Study=typeof blankStudy;
export function studyText(s:Study){
 const parse=(x:string)=>/^\d{1,12}$/.test(x.trim())?Number(x):null;
 const p=parse(s.play),v=parse(s.visits),f=parse(s.follows);
 const start=Date.parse(s.published),end=Date.parse(s.observed);
 if(!s.account.trim()||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return {error:'请填账号代称、实际发布时间和晚于发布的统计时间。'};
 if(p===null)return {error:'播放次数请填写完整整数。没有数据可先保存实际发布版。'};
 if(s.visits||s.follows){
  if(!s.period.trim()||v===null||f===null||v<f)return {error:'同一统计周期内，请填主页访客人数和由主页新增关注人数。关注人数不能多于访客。'};
 }
 // Preserve the original time zone while comparing instants across devices.
 const stamp=(ms:number)=>{
  const offset=-new Date(ms).getTimezoneOffset(),n=Math.abs(offset);
  return new Date(ms+offset*60000).toISOString().slice(0,19)+(offset>=0?'+':'-')+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 };
 const minutes=Math.round((end-start)/60000);
 return {text:['账号代称 '+s.account.trim()+'，流量来源 '+s.channel,'发布于 '+stamp(start)+'，统计于 '+stamp(end)+'，发布后 '+minutes+' 分钟','本条：播放 '+p,v!==null&&f!==null?'账号主页周期 '+s.period.trim()+'，主页访客 '+v+' 人，由主页新增关注 '+f+' 人，'+(v?'访客转粉率 '+Number((100*f/v).toFixed(2))+'%':'访客为零，不计算转粉率')+'。账号数据单独分析，不归给单条。':'',s.note.trim()].filter(Boolean).join('\n')};
}
export function trend(entries:Entry[]){
 const rows=entries.filter(e=>e.phase==='效果记录').map(e=>e.text.match(/^账号代称 (.+)，流量来源 (.+)\n发布于 (\S+)，统计于 (\S+)，发布后 (\d+) 分钟\n本条：播放 (\d+)\b/)).filter((r):r is RegExpMatchArray=>!!r);
 const last=rows.at(-1);if(!last)return '';
 const same=rows.filter(r=>r[1]===last[1]&&r[2]===last[2]&&Date.parse(r[3])===Date.parse(last[3])&&Number.isFinite(Date.parse(r[4]))).sort((a,b)=>Date.parse(a[4])-Date.parse(b[4]));
 if(same.length<2)return '已留存首次记录。同作品、同账号、同流量来源下次补录后显示播放增量。';
 const [a,b]=same.slice(-2),delta=Number(b[6])-Number(a[6]);
 if(Date.parse(a[4])===Date.parse(b[4])||delta<0)return '采样时间重复或累计播放回落，请先核对记录。';
 return '最近两次累计播放 '+a[6]+' → '+b[6]+'，新增 '+delta+' 次'+(Number(a[6])?'（增长 '+Number((delta*100/Number(a[6])).toFixed(2))+'%）':'')+'。只作同条跟踪，不推断改版效果。';
}

/** Compare two equal-length, non-overlapping periods. Counts refer to profile visitors, never plays. */
export function profileChange(entries:Entry[]){
 const rows=entries.filter(e=>e.phase==='效果记录').map(e=>{
  const account=e.text.match(/^账号代称 (.+)，流量来源/);
  const profile=e.text.match(/\n账号主页周期 (\d{4}-\d{2}-\d{2}) 至 (\d{4}-\d{2}-\d{2})，主页访客 (\d+) 人，由主页新增关注 (\d+) 人/);
  if(!account||!profile)return null;
  const a=Date.parse(profile[1]),b=Date.parse(profile[2]),visitors=Number(profile[3]),follows=Number(profile[4]);
  if(!(visitors>0&&visitors>=follows&&b>=a)||new Date(a).toISOString().slice(0,10)!==profile[1]||new Date(b).toISOString().slice(0,10)!==profile[2])return null;
  return {account:account[1],a,b,rate:follows*100/visitors};
 }).filter(r=>!!r);
 const focus=rows.at(-1);if(!focus)return '';
 const periods=Array.from(new Map(rows.filter(r=>r.account===focus.account).map(r=>[r.a+'-'+r.b,r])).values()).sort((a,b)=>b.a-a.a);
 const [b,a]=periods;
 if(!a)return '已保存主页访客转粉率，另补一个等长且不重叠的周期可看变化。';
 if(a.b>=b.a||a.b-a.a!==b.b-b.a)return '最近两个主页统计周期重叠或长度不同，暂不比较。';
 const diff=Number((b.rate-a.rate).toFixed(2));
 return '该账号主页访客转粉率 '+Number(a.rate.toFixed(2))+'% → '+Number(b.rate.toFixed(2))+'%，变化 '+(diff>0?'+':'')+diff+' 个百分点。需核实来源差异，不能归给单条视频。';
}
