// Runs standalone or as a private child of the desktop verifier. The real
// route handlers see only synthetic members and a new SQLite directory.
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import path from 'node:path';

type Call={api:'skills'|'connectors';body?:Record<string,unknown>;actor?:'a'|'b'|'guest';foreign?:boolean};
async function main(){
  const dir=await mkdtemp(path.resolve('.codex-evidence/skill-library-'));
  Object.assign(process.env,{COMMERCE_DATA_DIR:dir,SHARED_CONFIGURATION_ENABLED:'0',
    NEXT_PUBLIC_SUPABASE_URL:'',NEXT_PUBLIC_SUPABASE_ANON_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',
    COZE_SUPABASE_URL:'https://members.invalid',COZE_SUPABASE_SERVICE_ROLE_KEY:'isolated-fixture'});
  const ids=[crypto.randomUUID(),crypto.randomUUID()];
  let active=true,denied=0;
  globalThis.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const id=ids.find(v=>url.searchParams.get('id')==='eq.'+v);
    if(id&&url.origin==='https://members.invalid'&&url.pathname==='/rest/v1/users'&&(init?.method||'GET')==='GET'){
      return Response.json([{id,username:'fixture',is_active:true,role:'student',status:'active',member_status:active?'active':'expired'}]);
    }
    denied++;
    throw Error('UNEXPECTED_NETWORK');
  };
  const store=await import('../src/commerce/server/store');
  assert.equal(store.runtimeDir(),dir);
  const auth=await import('../src/commerce/server/auth');
  const apis={skills:await import('../src/app/api/commerce/studio/skills/route'),connectors:await import('../src/app/api/commerce/studio/connectors/route')};
  const cookies=await Promise.all(ids.map(async userId=>auth.createSession(await auth.ensureSessionForMainUser({userId,role:'student',username:'fixture'}))));
  async function request({api,body,actor='a',foreign=false}:Call){
    assert.ok(api==='skills'||api==='connectors');
    const origin='http://127.0.0.1:5000',headers=new Headers({origin:foreign?'https://elsewhere.invalid':origin});
    if(actor!=='guest')headers.set('cookie',auth.COMMERCE_MAIN_SESSION_COOKIE+'='+cookies[actor==='b'?1:0]);
    const req=new Request(origin+'/api/commerce/studio/'+api,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
    const res=await apis[api][body?'POST':'GET'](req);
    assert.equal(denied,0);
    return {status:res.status,json:await res.json()};
  }
  if(process.send){
    process.on('message',async({key,call}:{key:number;call:Call})=>{
      try{process.send?.({key,...await request(call)});}catch{process.send?.({key,status:500,json:{error:'Isolated handler failed'}});}
    });
    process.send({ready:true,fixture:path.basename(dir)});
    return;
  }
  const {resolveMarketEntry,marketPath,matchesSkill,matchesService,services}=await import('../src/features/commerce-studio/skill-market-navigation');
  const {builtinSkills}=await import('../src/features/commerce-studio/member-skills');
  const parse=(path:string,draft?:string)=>resolveMarketEntry(new URL(path,'http://127.0.0.1:5000'),draft);
  for(const old of ['/skills','/skills?view=directory','/skills?view=save','/skills?view=unknown&service=other']){
    assert.deepEqual(parse(old),{view:'market',service:'',draft:null});
  }
  assert.equal(parse(marketPath('installed')).view,'installed');
  assert.equal(parse(marketPath('connectors','飞书')).service,'飞书');
  assert.equal(parse('/skills?view=connectors&service=unknown').service,'');
  assert.equal(parse('/skills?view=save','invalid').view,'market');
  const draft={id:'custom-'+crypto.randomUUID(),text:'测试指令'};
  assert.deepEqual(parse('/skills?view=save',JSON.stringify(draft)).draft,draft);
  assert.deepEqual(builtinSkills.filter(s=>matchesSkill(s,' 删除停顿 ')).map(s=>s.id),['speech-cut']);
  assert.deepEqual(services.filter(s=>matchesService(s,'lark')).map(s=>s.name),['飞书']);
  assert.equal(new Set(builtinSkills.map(s=>s.id)).size,builtinSkills.length);
  let checks=0;
  async function check(call:Call,status=200){
    const result=await request(call);
    assert.equal(result.status,status,call.api+' expected '+status+', got '+result.status);
    checks++;
    return result.json;
  }
  for(const api of ['skills','connectors'] as const){
    await check({api,actor:'guest'},401);
    await check({api,foreign:true,body:{}},403);
    active=false;
    await check({api},403);
    await check({api,body:{}},403);
    active=true;
  }
  const api='skills',id='speech-cut',requestId=crypto.randomUUID();
  const expertId='custom-'+crypto.randomUUID();
  const profile={action:'create-expert',id:expertId,name:'商品试用',description:'配音和详情制作',skills:['detail-set','video-dub']};
  await check({api,body:{...profile,skills:['site-design']}},400);
  await check({api,body:{...profile,skills:['detail-set','detail-set']}},400);
  await check({api,body:{...profile,skills:[]}},400);
  await check({api,body:profile});
  const experts=(await check({api,body:profile})).experts;
  assert.deepEqual(experts.installed,[expertId]);
  assert.equal(experts.custom.length,1);
  assert.deepEqual(experts.custom[0].skills,profile.skills);
  await check({api,body:{...profile,name:'不同配置'}},400);
  assert.deepEqual((await check({api,actor:'b'})).experts,{custom:[],installed:[]});
  await check({api,actor:'b',body:{action:'install-expert',id:expertId}},400);
  assert.deepEqual((await check({api,body:{action:'uninstall-expert',id:expertId}})).experts.installed,[]);
  assert.deepEqual((await check({api,body:{action:'install-expert',id:'expert-detail'}})).experts.installed,['expert-detail']);
  assert.deepEqual((await check({api,body:{action:'uninstall-expert',id:'expert-detail'}})).experts.installed,[]);
  const open={action:'open',id,requestId},install={action:'install',id};
  await check({api,body:open},400);
  await check({api,body:install});
  assert.deepEqual((await check({api,body:install})).installed,[id]);
  await check({api,body:open});
  assert.equal((await check({api,body:open})).stats[id].opens,1);
  assert.equal((await check({api,actor:'b'})).stats[id].installs,1);
  assert.deepEqual((await check({api,actor:'b'})).installed,[]);
  await check({api,body:{action:'uninstall',id}});
  await check({api,body:open},400);
  const custom='custom-'+crypto.randomUUID(),create={action:'create',id:custom,name:'办公室开场',instruction:'三秒内交代办公桌上的商品。'};
  await check({api,body:create});
  assert.equal((await check({api,body:create})).custom.length,1);
  await check({api,body:{...create,name:'另一个名称'}},400);
  await check({api,body:{...open,id:custom}});
  assert.deepEqual((await check({api,actor:'b'})).custom,[]);
  await check({api,actor:'b',body:{...install,id:custom}},400);
  const second=await check({api,actor:'b',body:{...create,name:'另一个任务',instruction:'用顾客视角写。'}});
  assert.deepEqual(second.stats[custom],{installs:1,opens:0},'Private usage must be scoped to the owner even when IDs match');
  assert.equal((await check({api})).custom[0].name,create.name);
  const connector={name:'素材库',url:'https://catalog.invalid/mcp'};
  for(const url of ['http://catalog.invalid/mcp','https://catalog.invalid/mcp?q=demo','https://catalog.invalid/mcp#fragment']){
    await check({api:'connectors',body:{...connector,url}},400);
  }
  await check({api:'connectors',body:connector});
  const updated=await check({api:'connectors',body:{...connector,name:'新名称'}});
  assert.equal(updated.length,1);assert.equal(updated[0].name,'新名称');
  assert.deepEqual((await check({api:'connectors',actor:'b'})),[]);
  console.log(JSON.stringify({checks,denied,fixture:path.basename(dir),passed:true}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
