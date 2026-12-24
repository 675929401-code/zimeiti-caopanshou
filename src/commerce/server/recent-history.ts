import {db,get,put,transaction} from './store';
import {mayRemoveRecent} from '../shared/recent-history';
import type {Conversation,Job} from './jobs';

const bucket='recent-hidden';
export function removeRecent(owner:string,id:unknown){
  if(typeof id!=='string'||!id.trim())throw Error('请选择一条任务记录');
  return transaction(()=>{
    const task=get<Job>('jobs',id,owner);
    if(!task)throw Error('找不到这条任务记录');
    if(!mayRemoveRecent(task)||task.rollingState?.retakingSegment!=null)throw Error('任务或结算尚未结束，请稍后再试');
    if(!get(bucket,id,owner))put(bucket,id,owner,{kind:task.input.kind});
    return {removed:id};
  });
}

// An archived single-purpose thread reappears if a new message is added.
// Excluding chat records here never deletes a transcript, project or asset.
export function visibleThreads(owner:string,threads:Conversation[],inProjects:Set<string>){
  const rows=db().prepare("SELECT id FROM records WHERE bucket=? AND owner=? AND json_extract(value,'$.kind')='agent'").all(bucket,owner);
  if(!rows.length)return threads;
  const hidden=new Set(rows.map(row=>String(row.id)));
  return threads.filter(t=>inProjects.has(t.id)||!t.messages.length||t.messages.some(m=>!m.jobId||!hidden.has(m.jobId)));
}
