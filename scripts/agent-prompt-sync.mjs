import {randomUUID} from 'node:crypto';
import {attribution,bytesHash,hash,portableNested} from './agent-catalog-release-core.mjs';

const stableId=/^agent-[a-zA-Z0-9][a-zA-Z0-9_-]{1,115}$/u;
const sha=/^[a-f0-9]{64}$/u;
const route='/api/admin/agents';

function requireValue(ok,code){if(!ok)throw new Error(code);}

export function promptReadPath(id,local=false){
  requireValue(stableId.test(id),'PROMPT_SYNC_STABLE_ID_REQUIRED');
  return route+'?'+new URLSearchParams({
    id,include_prompt:'1',include_internal:'1',...(local?{include_configuration:'1'}:{}),
  });
}

export function checkedPromptText(text){
  requireValue(typeof text==='string'&&text.trim().length>0&&Buffer.byteLength(text)<=512*1024,'PROMPT_SYNC_TEXT_INVALID');
  portableNested({system_prompt:text});
  return text;
}

export async function readPrompt(request,id,local=false){
  const {status,body}=await request({method:'GET',path:promptReadPath(id,local)});
  if(status===404)return null;
  requireValue(status===200&&body?.promptAccess==='visible'&&Array.isArray(body.agents)&&body.agents.length===1,'PROMPT_SYNC_PROTECTED_READ_FAILED');
  if(local)requireValue(body.dataSource?.configuration==='local-acceptance'&&body.dataSource?.businessData==='local','PROMPT_SYNC_LOCAL_DB_IDENTITY_REQUIRED');
  const row=body.agents[0],revision=Number(row.config_revision);
  requireValue(row.id===id&&Number.isSafeInteger(revision)&&revision>0&&typeof row.system_prompt==='string','PROMPT_SYNC_INVALID_READBACK');
  return {id,revision,digest:bytesHash(row.system_prompt),text:row.system_prompt};
}

function pin(card){return card&&{revision:card.revision,digest:card.digest};}
function same(card,frozen){return card?.revision===frozen?.revision&&card?.digest===frozen?.digest;}
function confirmedBaseline(pending,target){
  const {id,operationId,source,to}=pending;
  return {id,operationId,digest:source.digest,
    local:to==='cloud'?source:pin(target),
    cloud:to==='cloud'?pin(target):source,
  };
}

function recordConfirmation(archive,state,pending,target,author,reason,source){
  const baseline=confirmedBaseline(pending,target);
  archive.append(state,'prompt-sync-baseline',baseline,author,reason);
  return {id:pending.id,status:same(source,pending.source)?'confirmed':'source-changed',receipt:{
    operationId:pending.operationId,target:pending.to,revision:target.revision,digest:target.digest,
    previousRevision:pending.target.revision,journalHash:state.head,
  }};
}

export function classifyPrompt({local,cloud,baseline,pending,prefer}){
  if(!local||!cloud)return 'missing-card';
  if(pending){
    const target=pending.to==='cloud'?cloud:local;
    if(target.digest===pending.source.digest&&target.revision===pending.target.revision+1)return 'confirmed';
    return 'pending';
  }
  if(baseline&&(local.revision<baseline.local.revision||cloud.revision<baseline.cloud.revision))return 'revision-regressed';
  if(local.digest===cloud.digest)return 'aligned';
  if(prefer)return prefer==='local'?'push':'pull';
  if(!baseline)return 'needs-baseline';
  if(local.digest===baseline.digest)return 'pull';
  if(cloud.digest===baseline.digest)return 'push';
  return 'conflict';
}

export async function promptBatch({archive,localRequest,cloudRequest,ids,authority,mode='plan',approvedHash,prefer,approvePlan,author,reason}){
  requireValue(Array.isArray(ids)&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>stableId.test(id)),'PROMPT_SYNC_EXACT_SCOPE_REQUIRED');
  requireValue(['plan','pull','push'].includes(mode)&&(!prefer||(['local','cloud'].includes(prefer)&&ids.length===1)),'PROMPT_SYNC_INVALID_MODE');
  requireValue(!(mode==='push'||(mode!=='plan'&&prefer))||sha.test(approvedHash??''),'PROMPT_SYNC_PLAN_APPROVAL_REQUIRED');
  requireValue(!prefer||mode==='plan'||(prefer==='local'&&mode==='push')||(prefer==='cloud'&&mode==='pull'),'PROMPT_SYNC_PREFERENCE_DIRECTION_MISMATCH');
  if(mode!=='plan')attribution(author,reason);
  const targetKey=mode==='push'?'cloud':'local';
  const read=(id)=>Promise.all([readPrompt(localRequest,id,true),readPrompt(cloudRequest,id)]);
  return archive.locked(async state=>{
    const cards=new Map(),rows=[];
    for(const id of ids.slice().sort()){
      const [local,cloud]=await read(id);
      cards.set(id,{local,cloud});
      const baseline=state.promptBaselines[id],pending=state.promptPending[id];
      const status=state.pending[id]?'catalog-publication-pending':classifyPrompt({local,cloud,baseline,pending,prefer});
      rows.push({id,status,local:pin(local),cloud:pin(cloud),baseline:baseline?.digest??null,
        ...(pending?{operationId:pending.operationId}:{}),...(prefer?{preference:prefer}:{})});
    }
    const planHash=hash({authority,rows});
    if(mode==='plan')return {mode,planHash,rows,writes:0};
    if(mode==='push'||prefer)requireValue(approvedHash===planHash,'PROMPT_SYNC_PLAN_CHANGED');
    if(mode==='push')approvePlan?.({rows});
    const results=[];
    let writes=0;
    for(const row of rows){
      const {id,status}=row;
      if(status==='aligned'||status==='confirmed'){
        const prior=state.promptBaselines[id];
        if(status==='confirmed'){
          const pending=state.promptPending[id];
          results.push(recordConfirmation(archive,state,pending,row[pending.to],author,reason,row[pending.to==='cloud'?'local':'cloud']));
          continue;
        }
        if(!prior||!same(prior.local,row.local)||!same(prior.cloud,row.cloud)){
          archive.append(state,'prompt-sync-baseline',{id,digest:row.local.digest,local:row.local,cloud:row.cloud},author,reason);
        }
        results.push({id,status,local:row.local,cloud:row.cloud});
        continue;
      }
      if(status!==mode){
        results.push({id,status,...(row.operationId?{operationId:row.operationId}:{})});
        continue;
      }

      const sourceKey=targetKey==='cloud'?'local':'cloud';
      const source=cards.get(id)[sourceKey],target=cards.get(id)[targetKey];
      const text=checkedPromptText(source.text);
      const [freshLocal,freshCloud]=await read(id);
      if(!same(freshLocal,row.local)||!same(freshCloud,row.cloud)){
        results.push({id,status:'plan-changed'});
        continue;
      }
      const operationId=randomUUID();
      archive.append(state,'prompt-sync-issued',{id,operationId,to:targetKey,source:pin(source),target:pin(target)},author,reason);
      const update=targetKey==='cloud'?cloudRequest:localRequest;
      let reply;
      try{
        writes++;
        reply=await update({method:'PUT',path:route,body:{agentId:id,expected_revision:target.revision,system_prompt:text}});
      }catch{
        results.push({id,status:'pending',operationId});
        continue;
      }
      if(reply.status>=400&&reply.status<500){
        archive.append(state,'prompt-sync-rejected',{id,operationId,httpStatus:reply.status},author,reason);
        results.push({id,status:'rejected',operationId,httpStatus:reply.status});
        continue;
      }
      try{
        const [local,cloud]=await read(id);
        const outcome=classifyPrompt({local,cloud,pending:state.promptPending[id]});
        if(outcome==='confirmed'){
          const pending=state.promptPending[id];
          results.push(recordConfirmation(archive,state,pending,pending.to==='cloud'?cloud:local,author,reason,pending.to==='cloud'?local:cloud));
          continue;
        }
      }catch{ /* Preserve the pending event for the next read-only check. */ }
      results.push({id,status:'pending',operationId});
    }
    return {mode,planHash,productionVersion:authority.version,writes,results};
  });
}


export function createPromptSyncPolicy({scopeIds,approvedHash,authority}){
  const paths=new Set(scopeIds.map(id=>promptReadPath(id)));
  const allowedWrites=new Map();
  requireValue(paths.size===scopeIds.length&&paths.size>0&&(!approvedHash||sha.test(approvedHash)),'PROMPT_SYNC_SCOPE_INVALID');
  let registered=false;
  return {
    approvePlan(plan){
      requireValue(!registered&&approvedHash&&approvedHash===hash({authority,rows:plan.rows}),'PROMPT_SYNC_APPROVAL_MISMATCH');
      registered=true;
      for(const row of plan.rows){
        const id=row.id;
        requireValue(paths.has(promptReadPath(id)),'PROMPT_SYNC_UNAPPROVED_CARD');
        if(row.status==='push')allowedWrites.set(id,{revision:row.cloud.revision,digest:row.local.digest});
      }
    },
    validate(input){
      if(input.method==='GET'){
        requireValue(input.body===undefined&&(paths.has(input.path)||input.path==='/api/version'),'PROMPT_SYNC_UNAPPROVED_READ');
        return;
      }
      const body=input.body;
      requireValue(input.method==='PUT'&&input.path===route&&body&&
        Object.keys(body).sort().join(',')==='agentId,expected_revision,system_prompt','PROMPT_SYNC_ONLY_BODY_ALLOWED');
      const allowed=allowedWrites.get(body.agentId);
      requireValue(allowed&&allowed.revision===body.expected_revision&&allowed.digest===bytesHash(checkedPromptText(body.system_prompt)),'PROMPT_SYNC_UNAPPROVED_WRITE');
      allowedWrites.delete(body.agentId);
    },
  };
}
