/** Published prompts are immutable. Only the 30 latest revisions are available for editing. */
export const PROMPT_HISTORY_SIZE=30;
type Row=Record<string,unknown>;

export function promptWindow(rows:Row[],key:string){
  return rows.filter(row=>row.prompt_key===key&&Number.isSafeInteger(Number(row.version))&&Number(row.version)>0)
    .sort((a,b)=>Number(b.version)-Number(a.version)).slice(0,PROMPT_HISTORY_SIZE);
}

export function formatPromptTime(value:unknown){
  const date=new Date(String(value||''));
  if(!Number.isFinite(date.getTime()))return '日期未记录';
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replaceAll('/','-');
}

// A quick prompt switch must not activate pending changes to appearance, models, or materials.
function stable(value:unknown):unknown {
  if(Array.isArray(value))return value.map(stable);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable((value as Row)[key])]));
}
export function onlyPromptChanged(active:Row|undefined,version:Row){
  if(!active||active.card_id!==version.card_id)return false;
  return ['display','executor_type','material_slots','input_fields','knowledge_document_ids','output_contract',
    'quality_rules','model_policy','video_defaults'].every(k=>JSON.stringify(stable(active[k]))===JSON.stringify(stable(version[k])));
}

export function restorePromptBody(rows:Row[],key:string,id:string,latest:number){
  const recent=promptWindow(rows,key);
  if(!recent.length||Number(recent[0].version)!==latest)throw Error('提示词已有更新，请刷新后重新选择。');
  const selected=recent.find(v=>v.id===id);
  if(!selected||typeof selected.content!=='string'||!selected.content.trim()||!selected.name)throw Error('该版本不在本卡最近 30 条记录中，请重新选择。');
  return {name:String(selected.name),content:selected.content,changeNote:'选用提示词 V'+selected.version};
}
