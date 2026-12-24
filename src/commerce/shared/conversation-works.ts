export type WorkFile={id:string;name:string;type:string};
export type WorkRow={
  id:string;kind:'script'|'image'|'video'|'clip'|'mix';createdAt:number;status:string;model:string;
  taskId?:string;quoteId?:string;billing:string;amount?:number;files:WorkFile[];missing:boolean;
  script?:{original:string;referenceIds:string[];digest:string;changes:ShotChange[]};
};
export type ShotChange={id:string;index:number;value:string;at:number};
export type ShotEdit={thread:string;jobId:string;digest:string;parent:string;change:Omit<ShotChange,'at'>};
export type ShotPart={start:number;end:number;label:string};

// Offsets preserve punctuation, whitespace and CRLF outside the edited selection.
export function shotParts(text:string):ShotPart[]{
  const lines=Array.from(text.matchAll(/[^\r\n]+/g),m=>({start:m.index!,end:m.index!+m[0].length,line:m[0]}))
    .filter(v=>v.line.trim());
  const marks=lines.filter(v=>/^\s*(?:#{1,5}\s*|[-*]\s+)?(?:\*\*)?(?:第?[零〇一二三四五六七八九十百\d]+\s*镜(?:头)?|(?:镜头|分镜|画面|场景|镜|shot)\s*[零〇一二三四五六七八九十百\d]+|[【[(]?\s*(?:\d{1,2}:)?\d+(?:\.\d+)?\s*(?:s|秒)?\s*[-–—~至]\s*(?:\d{1,2}:)?\d+(?:\.\d+)?\s*(?:s|秒|】|\]|$))/i.test(v.line));
  if(marks.length>=2)return marks.map((v,i)=>{
    const until=marks[i+1]?.start??text.length;
    return {start:v.start,end:v.start+text.slice(v.start,until).trimEnd().length,label:'镜头 '+(i+1)};
  });
  const rows=lines.filter(v=>/^\s*\|.+\|\s*$/.test(v.line)&&!/^[-:| \t]+$/.test(v.line));
  const table=rows.length>=2&&/镜|画面|时间|秒|时长/.test(rows[0].line);
  return (table?rows.slice(1):lines).map(({start,end},i)=>({start,end,label:(table?'分镜行 ':'段落 ')+(i+1)}));
}
export function patchShot(source:string,index:number,value:string){
  const part=Number.isSafeInteger(index)?shotParts(source)[index]:undefined;
  if(!part||typeof value!=='string'||!value.trim()||value.length>8000||source.length-part.end+part.start+value.length>60000)
    throw Error('请保留有效的镜头内容并检查字数。');
  if(source.slice(part.start,part.end)===value)throw Error('还没有修改内容。');
  return source.slice(0,part.start)+value+source.slice(part.end);
}
export function scriptAt(script:NonNullable<WorkRow['script']>,version=script.changes.length){
  return script.changes.slice(0,version).reduce((text,c)=>patchShot(text,c.index,c.value),script.original);
}

export function workCost(row:Pick<WorkRow,'billing'|'amount'>){
  const amount=Number.isFinite(row.amount)&&row.amount!>=0?'¥'+row.amount!.toFixed(2):'';
  switch(row.billing){
    case 'local':return '本机剪辑 · 免费';
    case 'zero_price':return '免费';
    case 'exempt':return '账号免扣';
    case 'not_charged':return '未扣款';
    case 'charged':case 'revenue_pending':case 'revenue_recorded':if(amount)return '已扣款 '+amount;break;
    case 'refunded':if(amount)return '已退款 '+amount;break;
    case 'refund_pending':return ('退款核对中 '+amount).trim();
    case 'charge_pending':return '扣款核对中';
  }
  return '费用待核对';
}
