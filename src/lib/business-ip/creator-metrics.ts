export function analyse(raw:string,mode='unknown'){
 const specs=[['播放','播放量|播放次数|播放数|播放','n'],['片长','视频时长|作品时长|片长','s'],['均时','平均播放时长|平均观看时长|平均时长|平均观看|平均播放|均时','s'],['完播','整体完播率|完播率','p'],['跳出','2秒跳出率|2s跳出率','p'],['五秒','5秒完播率|5s完播率|5秒留存率','p'],['点赞','点赞数|点赞|获赞','n'],['评论','评论数|评论','n'],['收藏','收藏数|收藏','n'],['转发','转发数|分享数|转发|分享','n'],['关注','新增关注|涨粉数|新增粉丝|涨粉','n']];
 const x:Record<string,number>={}, conflicts=new Set<string>(), issues:string[]=[], approx=new Set<string>(),found:Record<string,string>={}, used:Record<string,string>={};
 const text=raw.normalize('NFKC').replace(/(\d+)\s*分(?:(\d+)\s*秒)/g,(_,m,s)=>String(Number(m)*60+Number(s))+'秒').replace(/(^|[\s,、;。:])([0-9]+(?:\.\d+)?)\s*(万|千|亿)?\s*(?:次)?(播放量|播放|播|转发|分享|点赞|评论|收藏|涨粉)(?=[,。;、?]|$)/g,(_,sep,digit,u,key)=>sep+(key==='播'?'播放':key)+digit+(u||'')).replace(/(\d),(?=\d{3}(?!\d))/g,'$1').replace(/(\d),(?=\d{3}(?!\d))/g,'$1');
 const every=specs.flatMap(z=>z[1].split('|').map(k=>[k,z[0],z[2]])).sort((a,b)=>b[0].length-a[0].length);
 const keys=Object.fromEntries(every.map(z=>[z[0].toLowerCase(),z.slice(1)]));
 const reg=new RegExp('(^|[\\s,、;。:!?/|])('+every.map(z=>z[0]).join('|')+')\\s*[:=]?\\s*(约?\\s*[+\\-]?[0-9.]+\\s*(?:万|亿|千|k|分钟|分|秒|s|%|次|人)?|--|未记录|未知|暂无|—)(?=$|[\\s,、;。!?/|])','gi');
 for (const m of text.matchAll(reg)){
  const [k,t]=keys[m[2].toLowerCase()],s=m[3].replace(/\s/g,'');if(/^(?:--|未记录|未知|暂无|—)$/.test(s))continue;
  const parsed=/^(约?)(\d+(?:\.\d+)?)(万|亿|千|k|分钟|分|秒|s|%|次|人)?$/i.exec(s);
  const reject=()=>{conflicts.add(k);issues.push(m[2]+'「'+s+'」需核对数值或单位')};
  if(!parsed){reject();continue}
  const unit=(parsed[3]||'').toLowerCase();
  const v=Number((Number(parsed[2])*(({万:10000,亿:100000000,千:1000,k:1000,分钟:60,分:60} as Record<string,number>)[unit]||1)).toFixed(8));
  if(!Number.isFinite(v)||t==='n'&&(!Number.isSafeInteger(v)||!['','万','千','亿','次','k',...(k==='关注'?['人']:[])].includes(unit))||t==='s'&&(!['秒','s','分','分钟'].includes(unit)||k==='片长'&&!v)||t==='p'&&(unit!=='%'||v>100)){reject();continue}
  if(k in x && (x[k]!==v||used[k]!==m[2].toLowerCase())){conflicts.add(k);issues.push(k+'有多条记录，请核对版本或口径'); continue}
  if(parsed[1]||['万','亿','千','k'].includes(unit)) approx.add(k);
  x[k]=v;used[k]=m[2].toLowerCase();found[k]=m[2]+' '+s;
 }
 for(let k of conflicts){delete x[k];delete found[k]}
 const f=(n:number)=>Number(n.toFixed(2)).toLocaleString('zh-CN',{maximumFractionDigits:2}), out:string[][]=[],calc=(label:string,a:string,b:string,c:number,suffix:string)=>{if(x[a]!=null&&x[b]>0)out.push([label,(approx.has(a)||approx.has(b)?'约 ':'')+f(x[a]*c/x[b])+suffix])};
 if(x['播放']===0&&['转发','收藏','关注','均时','五秒','跳出','完播','评论','点赞'].some(k=>x[k]>0))issues.push('播放为零但其他数据不为零，请核对来源或更新时间');
 if(x['播放']===0)issues.push('播放为 0，不计算每千次播放的表现');
 if(x['播放']==null)issues.push('未确认播放次数，相关指标暂不计算');
 if(!conflicts.has('播放')&&x['播放']!==0)calc('平均观看占比','均时','片长',100,'%');
 for(const label of ['点赞','评论','收藏','转发','关注'])calc('每千播'+label,label,'播放',1000,label==='关注'?' 人':' 次');
 if(x['播放']!==0 && x['完播']!=null)out.push(['原表完播率',f(x['完播'])+'%']);
 let note=mode==='early'?'先留一份快照。按本号同一发布时长再看一次，暂不以这次比例判断潜力。':mode==='mixed'?'先拆自然与付费来源。下方只是合计描述，不能当自然推荐表现。':'先核对发布时间、投流和相似作品。没有同条件参照，暂不判高低。';
 if(issues.length)note='先核对以下提示。'+note;
 return {x,found:Object.values(found),issues:[...new Set(issues)],out,note,approx:[...approx]};
}
/** Compare only records deliberately labelled with the same sampling conditions. */
export function reviewNumbers(text:string){
 const blocks=text.split(/(?:^|\n)\s*(?=(?:本条|同条件样本\d*|快照\d+|截图\d+)[：:])/g).filter(Boolean).slice(0,25);
 const records=blocks.filter(b=>!/^截图\d+[：:]识别到账号概览/.test(b)).map(b=>({reference:/^同条件样本/.test(b),current:/^本条/.test(b),result:analyse(b.replace(/^(?:本条|同条件样本\d*|快照\d+|截图\d+)[：:]\s*/,''))})).filter(r=>r.result.found.length||r.result.issues.some(i=>/需核对|多条/.test(i)));
 const rows=records.map(({result:r,reference},i)=>[reference?'同条件样本':'记录',i+1,r.found.join('，'),...r.out.map(x=>x.join(' ')),...r.issues].join(' '));
 const current=records.filter(r=>r.current);
 const baseline=records.filter(r=>r.reference&&r.result.x.播放>0&&!r.result.issues.length);
 if(current.length===1&&baseline.length&&!current[0].result.issues.length&&!/混投|投流不同|口径不同|不同来源|付费/.test(text)){
  const ordered=baseline.map(r=>r.result.x.播放).sort((a,b)=>a-b);
  const n=ordered.length,median=(ordered[Math.floor(n/2)]+ordered[Math.floor((n-1)/2)])/2;
  rows.push('按用户标明的同条件样本，播放样本 '+n+' 条，区间 '+ordered[0]+'–'+ordered[n-1]+'，中位数 '+median+'，本条差值 '+(current[0].result.x.播放-median)+'。先确认条件，含简写约数时差值也为约数。');
 }
 return rows;
}
