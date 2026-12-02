#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {Archive,safeFailure} from './agent-catalog-release-core.mjs';
import {PRODUCTION_ORIGIN,checkedAuthority} from './agent-catalog-release-readers.mjs';
import {readCatalogProductionVersion,withCatalogOwner} from './agent-catalog-release-owner.mjs';
import {promptBatch} from './agent-prompt-sync.mjs';

const localOrigin='http://127.0.0.1:5000';
const command=process.argv[2];
const commands=['plan','pull','push','watch'];

function requireValue(ok,code){if(!ok)throw new Error(code);}

async function jsonRequest(origin,{method,path,body},headers={}){
  requireValue(typeof path==='string'&&path.startsWith('/api/')&&!path.startsWith('//'),'PROMPT_SYNC_REQUEST_PATH_INVALID');
  const response=await fetch(origin+path,{
    method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{
      Accept:'application/json',Origin:origin,...headers,...(body?{'Content-Type':'application/json'}:{}),
    },...(body?{body:JSON.stringify(body)}:{}),
  });
  return {status:response.status,body:await response.json(),cookies:response.headers.getSetCookie()};
}

async function localCredential(){
  let input='';
  for await(const chunk of process.stdin){
    input+=chunk;
    requireValue(Buffer.byteLength(input)<=8192,'PROMPT_SYNC_LOCAL_CREDENTIAL_TOO_LARGE');
  }
  let value;
  try{value=JSON.parse(input); input='';}catch{throw new Error('PROMPT_SYNC_LOCAL_CREDENTIAL_FORMAT');}
  requireValue(value&&Object.keys(value).sort().join(',')==='password,username'&&
    typeof value.username==='string'&&value.username.length>0&&typeof value.password==='string'&&value.password.length>0,'PROMPT_SYNC_LOCAL_CREDENTIAL_FORMAT');
  return value;
}

async function localRequest(useStdin){
  let token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  let stepUp=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
  if(useStdin){
    const credentials=await localCredential();
    try{
      const login=await jsonRequest(localOrigin,{method:'POST',path:'/api/auth/login',body:credentials});
      requireValue(login.status===200&&login.body?.success&&login.body.user?.role==='admin','PROMPT_SYNC_LOCAL_LOGIN_FAILED');
      token=login.body.token;
      const unlocked=await jsonRequest(localOrigin,{method:'POST',path:'/api/admin/access-control/unlock',
        body:{mode:'login',password:credentials.password,durationMinutes:10}},{Authorization:'Bearer '+token});
      requireValue(unlocked.status===200&&unlocked.body?.success,'PROMPT_SYNC_LOCAL_STEP_UP_FAILED');
      stepUp=unlocked.cookies.map(value=>value.match(/^zimeiti_admin_step_up=([^;]+)/u)?.[1]).find(Boolean);
    }finally{credentials.password='';}
  }
  requireValue(typeof token==='string'&&token.length>=30&&typeof stepUp==='string'&&stepUp.length>=16,'PROMPT_SYNC_AUTHENTICATED_LOCAL_SESSION_REQUIRED');
  return req=>jsonRequest(localOrigin,req,{Authorization:'Bearer '+token,'X-Admin-Step-Up':stepUp});
}

async function main(){
  if(!command||command==='help'){
    console.log('agent-prompt-sync-cli.mjs plan|pull|push|watch --id <stable-id> [--id <another>] [--prefer local|cloud] [--approve-plan <SHA-256>] [--local-credential-stdin]');
    return 0;
  }
  requireValue(commands.includes(command),'PROMPT_SYNC_UNKNOWN_COMMAND');
  const {values:o}=parseArgs({args:process.argv.slice(3),options:{
    id:{type:'string',multiple:true},
    prefer:{type:'string'},'approve-plan':{type:'string'},
    'local-credential-stdin':{type:'boolean'},'production-address':{type:'string'},reason:{type:'string'},
  },strict:true});
  const ids=o.id??[];
  requireValue(ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>/^agent-[a-zA-Z0-9][a-zA-Z0-9_-]{1,115}$/u.test(id)),'PROMPT_SYNC_EXACT_SCOPE_REQUIRED');
  requireValue(!o.prefer||(['local','cloud'].includes(o.prefer)&&ids.length===1&&command!=='watch'),'PROMPT_SYNC_INVALID_MODE');
  requireValue(command!=='push'||/^[a-f0-9]{64}$/u.test(o['approve-plan']??''),'PROMPT_SYNC_PLAN_APPROVAL_REQUIRED');
  if(o.prefer&&command==='pull')requireValue(/^[a-f0-9]{64}$/u.test(o['approve-plan']??''),'PROMPT_SYNC_PLAN_APPROVAL_REQUIRED');
  const productionAddress=o['production-address'];
  const version=await readCatalogProductionVersion(productionAddress);
  const authority={origin:PRODUCTION_ORIGIN,profileId:'formal-production-owner-v1',version};
  const identity=checkedAuthority(authority);
  const local=await localRequest(o['local-credential-stdin']);
  const archive=new Archive();
  const author='owner',reason=o.reason||'核对指定智能体提示词版本';
  archive.init(author,reason);
  const result=await withCatalogOwner({mode:'prompt-sync',scopeIds:ids,authority,productionAddress,
    ...(command==='push'?{approvedHash:o['approve-plan']}:{}),
  },async (cloud,owner,approvePlan)=>{
    const options={archive,localRequest:local,cloudRequest:cloud,ids,authority:identity,
      mode:command==='watch'?'pull':command,approvedHash:o['approve-plan'],prefer:o.prefer,author,reason,approvePlan};
    let result=await promptBatch(options);
    if(command!=='watch')return result;
    console.log(JSON.stringify(result));
    const stopAt=Math.min(Date.now()+8*60_000,Date.parse(owner.stepUpExpiresAt)-75_000);
    while(Date.now()+30_000<stopAt){
      await delay(30_000);
      const current=await cloud({method:'GET',path:'/api/version'});
      requireValue(current.status===200&&Object.entries(identity.version).every(([key,value])=>current.body?.[key]===value),'PROMPT_SYNC_PRODUCTION_VERSION_DRIFT');
      result=await promptBatch(options);
      console.log(JSON.stringify(result));
    }
    return {...result,watchStopped:'authenticated-window-ended'};
  });
  console.log(JSON.stringify(result,null,2));
  const complete=command==='plan'||result.results?.every(row=>['aligned','confirmed'].includes(row.status));
  return complete?0:2;
}
try{process.exitCode=await main();}
catch(error){console.error(JSON.stringify({ok:false,...safeFailure(error)}));process.exitCode=1;}
