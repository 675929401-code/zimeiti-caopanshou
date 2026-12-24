import type {Job} from './jobs';
import type {Model} from './models';
import {db} from './store';

const windowMs=5*60_000;
const bucket='video-funding-health';
export const videoFundingMessage='当前视频线路的上游余额不足，已暂停新报价。请选择其他可用模型，或在五分钟后重新查看。';
type Line=Pick<Model,'id'|'configHash'|'source'|'kind'>;
type State={at:number;blocked:boolean};
type Evidence=Pick<Job,'input'|'model'|'status'|'error'|'events'|'dispatchedAt'>;

function key(line:Line){
  return line.kind==='video'&&line.source==='main'&&/^pm_[\w-]{24}$/.test(line.id)&&/^[a-f0-9]{64}$/i.test(line.configHash)
    ? line.id+':'+line.configHash:'';
}

// The health projection is advisory. Never let a failed projection change the
// original job's outcome, interrupt settlement, or store order/user details.
export function recordVideoFundingOutcome(job:Evidence){
  if(job.input.kind!=='video'||!job.dispatchedAt||
      !(job.status==='succeeded'||job.status==='failed'&&(job.error==='UPSTREAM_BALANCE_EXHAUSTED'||job.error==='VIDEO_SUBMISSION_REJECTED_QUOTA')))return;
  try{
    const id=key(job.model),event=job.events?.at(-1);
    if(!id||event?.stage!==job.status||!Number.isSafeInteger(event.at)||event.at<job.dispatchedAt)return;
    db().prepare(`INSERT INTO records(bucket,id,owner,value,updated) VALUES(?,?,'system',?,?)
      ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value,updated=excluded.updated
      WHERE records.owner='system' AND records.updated<=excluded.updated`)
      .run(bucket,id,JSON.stringify({at:event.at,blocked:job.status==='failed'}),event.at);
  }catch{ /* The primary job and wallet transaction must still commit. */ }
}

// Select only recent anonymous markers and the caller's own bounded, indexed
// history from before rollout. A billing refresh cannot extend the window.
export function videoFundingHealth(owner:string,now=Date.now()){
  const recent=new Map<string,State>(),since=now-windowMs;
  const remember=(id:string,at:number,blocked:boolean)=>{
    if(id&&Number.isSafeInteger(at)&&at>since&&at<=now&&at>(recent.get(id)?.at??0))recent.set(id,{at,blocked});
  };
  const sql=db();
  const markers=sql.prepare(`SELECT id,updated,json_extract(value,'$.blocked') AS blocked
    FROM records INDEXED BY records_owner
    WHERE bucket=? AND owner='system' AND updated>? AND updated<=?`).all(bucket,since,now);
  for(const row of markers)remember(String(row.id),Number(row.updated),row.blocked===1);
  const legacy=sql.prepare(`SELECT json_extract(value,'$.model.id') AS modelId,
      json_extract(value,'$.model.configHash') AS configHash,
      json_extract(value,'$.events[#-1].at') AS terminalAt,
      json_extract(value,'$.status') AS terminalStatus
    FROM (SELECT value FROM records INDEXED BY records_owner
      WHERE bucket='jobs' AND owner=? AND updated>? ORDER BY updated DESC LIMIT 96)
    WHERE json_valid(value) AND json_extract(value,'$.input.kind')='video'
      AND json_extract(value,'$.model.source')='main' AND json_extract(value,'$.dispatchedAt')>0
      AND json_extract(value,'$.events[#-1].stage')=json_extract(value,'$.status')
      AND (json_extract(value,'$.status')='succeeded' OR (json_extract(value,'$.status')='failed'
        AND json_extract(value,'$.error') IN ('UPSTREAM_BALANCE_EXHAUSTED','VIDEO_SUBMISSION_REJECTED_QUOTA')))`).all(owner,since);
  for(const row of legacy)remember(String(row.modelId)+':'+String(row.configHash),Number(row.terminalAt),row.terminalStatus==='failed');
  return (model:Line)=>recent.get(key(model))?.blocked===true;
}

/** Preserve candidate order and the original model object for frozen orders. */
export function videoCatalogForNewQuote(owner:string,models:Model[]){
  const paused=videoFundingHealth(owner);
  return models.map(m=>paused(m)?{...m,capabilities:{...m.capabilities,available:false,availabilityMessage:videoFundingMessage}}:m);
}
