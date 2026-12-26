import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Archive,PRIVATE_ROOT,bytesHash} from './agent-catalog-release-core.mjs';
import {createPromptSyncPolicy,promptReadPath,promptBatch} from './agent-prompt-sync.mjs';
import {checkedAuthority} from './agent-catalog-release-readers.mjs';
import {createCatalogRequestPolicy} from './agent-catalog-release-owner.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('obsolete startup and save calls cannot access either database',()=>{
  const file=fileURLToPath(new URL('./sync-agent-prompts.mjs',import.meta.url));
  for(const mode of ['pull','push','auto']){
    const r=spawnSync(process.execPath,[file,'--mode='+mode,'--apply'],{encoding:'utf8'});
    assert.equal(r.status,1);assert.match(r.stderr,/LEGACY_WRITE_DISABLED/);
  }
});
test('inventory sessions have a fixed, read-only route list',()=>{
  const policy=createCatalogRequestPolicy({mode:'inventory',scopeIds:[],authority:{
    origin:'https://zyuani8.com',profileId:'formal-production-owner-v1',version:authority.version}});
  const path='/api/admin/model-pool-releases';
  policy.validate({method:'GET',path});
  for(const req of [{method:'PUT',path},{method:'POST',path},{method:'GET',path,body:{}},
    {method:'GET',path:path+'?extra=1'},{method:'GET',path:'/api/admin/users'}]){
    assert.throws(()=>policy.validate(req),/INVENTORY_GET_ONLY/);
  }
});

const id='agent-prompt-test';
const authority=checkedAuthority({origin:'https://zyuani8.com',profileId:'formal-production-owner-v1',
  version:{sourceVersion:'fixture-r1',buildId:'fixture-build',releaseId:'fixture-release',deployCommitSha:'c'.repeat(40)}});
const attrs={author:'offline-test',reason:'独立提示词同步合同校验'};

function endpoint(local,text='base'){
  return {
    row:{id,system_prompt:text,config_revision:5,description:'unrelated fixture setting'},
    writes:0,attempts:0,failNext:false,afterCommit:null,
    edit(value){this.row={...this.row,system_prompt:value,config_revision:this.row.config_revision+1};},
    async request(req){
      if(req.method==='GET'){
        assert.equal(req.path,promptReadPath(id,local));
        return {status:200,body:{promptAccess:'visible',agents:[structuredClone(this.row)],
          ...(local?{dataSource:{configuration:'local-acceptance',businessData:'local'}}:{}),
        }};
      }
      assert.equal(req.method,'PUT');
      assert.equal(req.path,'/api/admin/agents');
      assert.deepEqual(Object.keys(req.body).sort(),['agentId','expected_revision','system_prompt']);
      assert.equal(req.body.agentId,id);
      this.attempts++;
      if(req.body.expected_revision!==this.row.config_revision)return {status:409};
      this.writes++;
      this.edit(req.body.system_prompt);
      this.afterCommit?.();
      if(this.failNext){this.failNext=false;throw new Error('TRANSPORT_DISCONNECTED');}
      return {status:200,body:{success:true}};
    },
  };
}
function fixture(localText,cloudText){
  const archive=new Archive(path.join(PRIVATE_ROOT,'offline-tests',randomUUID()));
  archive.init(attrs.author,attrs.reason);
  const local=endpoint(true,localText),cloud=endpoint(false,cloudText);
  const options={archive,authority,ids:[id],localRequest:local.request.bind(local),cloudRequest:cloud.request.bind(cloud),...attrs};
  return {archive,local,cloud,options};
}
async function compare(f,mode='plan',more={}){return promptBatch({...f.options,mode,...more});}

test('equal copies establish a baseline and a cloud edit pulls once without a production write',async()=>{
  const f=fixture();
  assert.equal((await compare(f,'pull')).results[0].status,'aligned');
  f.cloud.edit('cloud edited\n');
  assert.equal((await compare(f,'plan')).rows[0].status,'pull');
  const applied = (await compare(f,'pull')).results[0];
  assert.equal(applied.status,'confirmed');
  assert.equal(applied.receipt.target,'local');
  assert.equal(applied.receipt.revision,6);
  assert.equal(applied.receipt.previousRevision,5);
  assert.equal(applied.receipt.digest,bytesHash('cloud edited\n'));
  const stored = await f.archive.locked(state=>({baseline:state.promptBaselines[id],journalHash:state.head}));
  assert.equal(applied.receipt.operationId,stored.baseline.operationId);
  assert.equal(applied.receipt.journalHash,stored.journalHash);
  assert.equal(f.local.row.system_prompt,'cloud edited\n');
  assert.equal(f.local.row.description,'unrelated fixture setting');
  assert.equal(f.local.writes,1);
  assert.equal(f.cloud.writes,0);
  assert.equal((await compare(f,'pull')).writes,0);
});

test('approved local edit pushes once with target revision and body hash pinned',async()=>{
  const f=fixture();
  await compare(f,'pull');
  f.local.edit('local edited');
  const plan=await compare(f);
  assert.equal(plan.rows[0].status,'push');
  const policy=createPromptSyncPolicy({scopeIds:[id],approvedHash:plan.planHash,authority});
  const cloudRequest=req=>{policy.validate(req);return f.cloud.request(req);};
  await assert.rejects(compare(f,'push',{approvedHash:'0'.repeat(64),cloudRequest,approvePlan:policy.approvePlan}),/PLAN_CHANGED/);
  const result=await compare(f,'push',{approvedHash:plan.planHash,cloudRequest,approvePlan:policy.approvePlan});
  assert.equal(result.results[0].status,'confirmed');
  assert.equal(result.results[0].receipt.target,'cloud');
  assert.equal(result.results[0].receipt.digest,bytesHash('local edited'));
  assert.deepEqual(result.productionVersion,authority.version);
  assert.equal(f.cloud.row.system_prompt,'local edited');
  assert.equal(f.cloud.writes,1);
  assert.throws(()=>policy.validate({method:'PUT',path:'/api/admin/agents',body:{
    agentId:id,expected_revision:plan.rows[0].cloud.revision,system_prompt:'local edited',
  }}),/UNAPPROVED_WRITE/);
});

test('baseline mismatch and concurrent branch changes never choose by timestamps',async()=>{
  const f=fixture('first local','first cloud');
  assert.equal((await compare(f,'pull')).results[0].status,'needs-baseline');
  const resolution=await compare(f,'plan',{prefer:'cloud'});
  await compare(f,'pull',{prefer:'cloud',approvedHash:resolution.planHash});
  f.cloud.edit('cloud branch');f.local.edit('local branch');
  assert.equal((await compare(f,'pull')).results[0].status,'conflict');
  assert.equal(f.local.writes,1);
  assert.equal(f.cloud.writes,0);
});

test('lost response after commit reconciles by re-reading and never resubmits',async()=>{
  const f=fixture();
  await compare(f,'pull');
  f.cloud.edit('cloud next');
  f.local.failNext=true;
  assert.equal((await compare(f,'pull')).results[0].status,'pending');
  assert.equal(f.local.attempts,1);
  assert.equal((await compare(f,'pull')).results[0].status,'confirmed');
  assert.equal(f.local.attempts,1);
  assert.equal((await compare(f)).rows[0].status,'aligned');
});

test('a newer source edit during a write remains eligible on a later pass',async()=>{
  const f=fixture();
  await compare(f,'pull');
  f.cloud.edit('cloud first');
  f.local.afterCommit=()=>{f.cloud.edit('cloud second');f.local.afterCommit=null;};
  assert.equal((await compare(f,'pull')).results[0].status,'source-changed');
  assert.equal(f.local.row.system_prompt,'cloud first');
  assert.equal((await compare(f,'plan')).rows[0].status,'pull');
  await compare(f,'pull');
  assert.equal(f.local.row.system_prompt,'cloud second');
});

test('restricted prompt cannot be transferred and does not enter the journal',async()=>{
  const f=fixture();
  await compare(f,'pull');
  f.cloud.edit('secret://synthetic/remote');
  await assert.rejects(compare(f,'pull'),/CATALOG_PROTECTED_REFERENCE/);
  assert.equal(f.local.attempts,0);
  assert.equal(f.archive.load().promptBaselines[id].digest,bytesHash('base'));
});

test('production policy rejects additional fields and other cards before sending',async()=>{
  const f=fixture();
  const plan=await compare(f,'plan');
  const policy=createPromptSyncPolicy({scopeIds:[id],approvedHash:plan.planHash,authority});
  assert.throws(()=>policy.validate({method:'GET',path:promptReadPath('agent-other')}),/UNAPPROVED_READ/);
  assert.throws(()=>policy.validate({method:'PUT',path:'/api/admin/agents',body:{agentId:id,expected_revision:5,system_prompt:'same',model_id:'unrelated'}}),/ONLY_BODY/);
});

test('a local preview attached to a cloud database fails before any mutation',async()=>{
  const f=fixture();
  await assert.rejects(compare(f,'pull',{localRequest:async req=>{
    const result=await f.local.request(req);
    result.body.dataSource.configuration='shared-cloud';
    return result;
  }}),/LOCAL_DB_IDENTITY_REQUIRED/);
  assert.equal(f.local.attempts+f.cloud.attempts,0);
});
