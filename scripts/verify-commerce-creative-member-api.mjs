import {randomUUID as uid} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {require as ts} from 'tsx/cjs/api';
import sharp from 'sharp';
// Run from the project root with --folder=.codex-evidence/<run>. All identities
// and files are synthetic. Exercise actual API handlers and the skill store.
const base=resolve(process.argv.find(arg=>arg.startsWith('--folder='))?.slice(9)||'');
assert.ok(base.startsWith(resolve('.codex-evidence')+sep));
assert.equal(globalThis.commerceDatabase,undefined);
const dir=await mkdtemp(join(base,'member-api-'));
process.env.COMMERCE_DATA_DIR=dir;process.env.SHARED_CONFIGURATION_ENABLED='0';
let network=0;
globalThis.fetch=async()=>{network++;throw Error('offline');};
const load=file=>ts('../src/'+file+'.ts',import.meta.url);
const store=load('commerce/server/store');assert.equal(store.runtimeDir(),dir);
const {createSession,COMMERCE_MAIN_SESSION_COOKIE}=load('commerce/server/auth');
const {storeAsset}=load('commerce/server/assets');
const {readSkillLibrary,changeSkill}=load('features/commerce-studio/member-skill-store');
function member(){const id=uid();return {id,session:createSession({id,name:'fixture-'+id,role:'user',mainUserId:uid()})}}
const a=member(),b=member(),baseUrl='http://127.0.0.1:5000';
const checks=[];
const record=s=>{checks.push(s);console.log(s)};
async function request(path,account,data,ok=true){
 const route=load('app/api/commerce/'+path.split('?')[0]+'/route');
 const method=data?'POST':'GET';
 const req=new Request(baseUrl+'/api/commerce/'+path,{method,body:data?JSON.stringify(data):undefined,headers:{origin:baseUrl,'content-type':'application/json',cookie:account?COMMERCE_MAIN_SESSION_COOKIE+'='+account.session:''}});
 const response=await route[method](req);
 const json=await response.json();
 if(ok&&!response.ok)throw Error('test error '+path+' '+response.status+' '+String(json.error).slice(0,100));
 if(!ok)assert.ok(response.status>=400&&response.status<500);
 return json;
}
const chat='conversations',id=uid(),action={action:'create',name:'Test',id};
await request(chat,null,action,false);await request(chat,a,action);await request(chat,a,action);
assert.equal((await request(chat,a)).projects.length,1);
assert.equal((await request(chat,b)).projects.length,0);
await request(chat,b,{action:'rename',name:'invalid',id},false);
record('会话 API 校验登录、重复创建和两个独立会员的项目隔离');
const op={action:'new-thread',id,requestId:uid()};
const thread=(await request(chat,a,op)).opened;assert.ok(thread);
assert.equal((await request(chat,a,op)).opened,thread);
await request(chat,a,{action:'delete',id});
assert.equal((await request(chat,a)).conversations.length,1);
record('项目内创建聊天幂等，删除分组后原对话可读取');
const png=await sharp({create:{width:144,height:144,channels:3,background:'#85cde9'}}).png().toBuffer();
const photo=await storeAsset(a.id,png,'image/png','logo.png');
const input={action:'open-reference',approach:'original',newRequestId:uid(),initialInstruction:'keep original blue',initialMedia:{productAssetIds:[photo.id]}};
const opened=await request('prompt-assist',a,input);
assert.equal(opened.session.references[0].id,photo.id);
assert.equal(opened.session.config.extraInstruction,input.initialInstruction);
assert.equal((await request('prompt-assist',a,input)).session.id,opened.session.id);
await request('prompt-assist',b,{...input,newRequestId:uid()},false);
assert.equal((await request('prompt-assist?view=projects',b)).projects.length,0);
record('拆解项目 API 实际绑定图片与要求，重试不重复，另一会员不能读取或引用该图片');
const detail={action:'open',contextId:uid(),instruction:'blue bottle',references:[{id:photo.id,slot:'reference'}]};
const set=await request('detail-sets',a,detail);
assert.equal(set.session.config.extra_instruction,detail.instruction);
assert.equal((await request('detail-sets',a,detail)).session.id,set.session.id);
await request('detail-sets',b,{...detail,contextId:uid()},false);
assert.equal((await request('detail-sets',b)).sessions.length,0);
record('商详套图 API 创建、重试和素材隔离');
for(const id of ['replicate-video','brand-logo']){
 changeSkill(a.id,{id,action:'install'});const attempt={id,action:'open',requestId:uid()};
 changeSkill(a.id,attempt);changeSkill(a.id,attempt);
 const library=readSkillLibrary(a.id);assert.ok(library.installed.includes(id));
 assert.equal(library.stats[id].opens,1);assert.equal(readSkillLibrary(b.id).installed.length,0);
 changeSkill(a.id,{id,action:'uninstall'});assert.equal(readSkillLibrary(a.id).installed.length,0);
 record(id+' 安装、打开、同一请求重试仅统计一次、账户隔离和卸载');
}
assert.equal(network,0);assert.equal(store.list('jobs',a.id).length,0);
await writeFile(join(dir,'result.json'),JSON.stringify({checks,network,jobs:0,isolated:true},null,2));
console.log(dir);
