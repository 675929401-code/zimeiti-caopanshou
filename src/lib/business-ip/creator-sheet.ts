/** Local-only CSV / Excel clipboard reader. Select known columns, keep snapshots separate. */
function cells(raw:string){
 const src=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 const sep=src.split('\n',1)[0].includes('\t')?'\t':',';
 const rows:string[][]=[];
 let row:string[]=[],field='',quoted=false;
 for(let i=0;i<=src.length;i++){
  const ch=src[i]??'\n';
  if(ch==='"'){
   if(quoted&&src[i+1]==='"'){field+='"';i++}
   else if(quoted||!field)quoted=!quoted;
   else field+=ch;
  }else if(!quoted&&(ch===sep||ch==='\n')){
   row.push(field.trim().replace(/\s+/g,' '));field='';
   if(ch==='\n'){
    if(row.some(Boolean))rows.push(row);
    row=[];
    if(rows.length>26)throw Error('每次最多 25 行数据，请复制表头和需要对比的几行。');
   }
  }else field+=ch;
 }
 if(quoted)throw Error('表格引号没有成对，请检查后重试。');
 return rows;
}

const allowed=/^(作品名称|作品标题|标题|作品名|发布时间|统计时间|统计日期|日期|时间|统计周期|流量来源|视频时长|作品时长|片长|播放量|播放次数|播放数|播放|平均播放时长|平均观看时长|完播率|整体完播率|[25](?:秒|s)(?:跳出率|完播率|留存率)|封面点击率|点赞数?|获赞|评论数?|转发数?|收藏数?|分享数?|新增关注|新增粉丝|涨粉数?|主页访客人数?|主页访客|主页访问人数|由主页新增关注人数?|由主页新增关注|主页新增关注人数?)$/i;
export function sheetText(source:string){
 if(source.length>1024*1024)throw Error('请只复制需要分析的部分，大小不超过 1 MB。');
 const [headers,...rows]=cells(source);
 if(!headers||headers.length<2||!rows.length)throw Error('请同时复制表头和数据行，或选择逗号分隔的 CSV。');
 const fields=headers.map(label=>{
  const name=label.normalize('NFKC').replace(/\s/g,'').replace(/[(]([^()]*)[)]$/,'');
  const suffix=label.normalize('NFKC').match(/\(([^()]*)\)\s*$/)?.[1]?.trim();
  const unit=suffix==='s'?'秒':suffix||'';
  return allowed.test(name)&&/^(?:%|秒|人|次|万|万次|分钟)?$/.test(unit)?{name,unit:unit==='万次'?'万':unit}:null;
 });
 if(!fields.some(f=>f&&/播放|完播|跳出|留存|点赞|获赞|评论|转发|收藏|分享|关注|粉|主页|点击/.test(f.name)))throw Error('未找到播放量、完播率、主页访客等指标，请检查表头。');
 if(new Set(fields.flatMap(f=>f?[f.name]:[])).size!==fields.filter(Boolean).length)throw Error('存在重名指标，请保留所需的列。');
 const lines=rows.map((row,i)=>{
  if(row.length!==headers.length)throw Error('第 '+(i+2)+' 行与表头列数不符，请检查分隔符。');
  const parts=fields.flatMap((f,j)=>{
   if(!f||!row[j])return [];
   const val=row[j];
   return [f.name+' '+val+(/^\d[\d,]*(?:\.\d+)?$/.test(val)?f.unit:'')];
  });
  if(!parts.length)throw Error('第 '+(i+2)+' 行没有可用数据，请删除空行。');
  return '快照'+(i+1)+'：'+parts.join('，');
 });
 return {text:lines.join('\n'),count:rows.length,skipped:fields.filter(f=>!f).length};
}
