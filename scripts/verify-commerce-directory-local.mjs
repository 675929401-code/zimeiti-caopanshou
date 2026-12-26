// Run through the existing local admin and step-up acceptance wrappers.
// Read-only unless given an explicit directory payload. Never submits generation or switches a release.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createRequire} from 'node:module';

async function main(args){
  const origin=process.env.LOCAL_NAV_ORIGIN;
  assert.equal(origin,'http://127.0.0.1:5000');
  const auth=process.env.LOCAL_NAV_ADMIN_TOKEN,step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
  assert.ok(auth&&step);
  const headers={authorization:'Bearer '+auth,cookie:'auth_token='+auth+'; zimeiti_admin_step_up='+step,origin,referer:origin+'/admin'};
  const url=origin+'/api/admin/commerce';
  async function overview(){
    const r=await fetch(url,{headers,redirect:'error'}),d=await r.json();
    if(!r.ok||!d.ok)throw Error('卡片中心读取失败 '+r.status+' '+String(d.error||'').slice(0,90));
    assert.ok(['local-acceptance','local'].includes(d.storage.configuration)&&d.storage.businessData==='local');
    return d;
  }
  const d=await overview();
  let expected=d.cardDirectory;
  const arg=args.find(s=>s.startsWith('--apply-layout='));
  if(arg){
    const file=resolve(arg.slice('--apply-layout='.length));
    assert.ok(relative(resolve('.codex-evidence'),file).split(/[\\/]/).length===2&&file.endsWith('.json')&&!relative(resolve('.codex-evidence'),file).startsWith('..'));
    const body=JSON.parse(readFileSync(file,'utf8'));
    assert.equal(body.action,'save-directory');
    assert.equal(body.revision,d.cardDirectory.revision);
    const r=await fetch(url+'/cards',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error'});
    const result=await r.json();
    if(!r.ok||!result.ok)throw Error('分类保存失败 '+r.status+' '+String(result.error||'').slice(0,96));
    expected=result.directory;
    assert.deepEqual(expected.groups,body.groups);
  }
  const now=arg?await overview():d;
  assert.equal(now.current.manifestSha256,d.current.manifestSha256);
  assert.deepEqual(now.cardDirectory,expected);
  const response=await fetch(origin+'/api/commerce/v1/director-catalog',{headers,redirect:'error'});
  const {directors}=await response.json();
  assert.ok(response.ok&&Array.isArray(directors));
  assert.doesNotMatch(JSON.stringify(directors),/"(?:directorPricing|tokenRates|prompt_version_id|promptVersionId|knowledgeDocumentIds|api_key|modelName|primary_model_id|configHash|costPrice|prompt|content)"\s*:/);
  const require=createRequire(import.meta.url);
  require('tsx/cjs');
  const {visibleSceneCards,resolveDirectorRoute,directorCardPath}=require('../src/features/commerce-studio/scene-storyboards.ts');
  const visible=visibleSceneCards(directors);
  const ids=visible.map(c=>c.key);
  assert.equal(new Set(ids).size,ids.length);
  const ordered=expected.groups.flatMap(g=>g.keys).filter(key=>ids.includes(key));
  assert.deepEqual(ids.filter(k=>ordered.includes(k)),ordered);
  for(const row of visible){
    const scene=new URL(directorCardPath(row.key),origin).searchParams.get('scene');
    assert.ok(resolveDirectorRoute(scene,directors),row.key);
    assert.ok(row.modelLabel,row.key);
  }
  for(const key of Object.keys(expected.listings))assert.ok(ids.includes(key),key);
  const first=visible.slice(0,6).map(c=>[c.name,c.modelLabel,c.plannedModelLabel,c.pendingActivation]);
  const agents=now.models.filter(m=>m.directorProfile==='agent-gpt-6-2-astra').map(m=>[m.displayName,m.billingUnit,m.directorTokenReady,m.available]);
  assert.equal(agents.length,1,'Astra 选型缺失或重复');
  assert.deepEqual(agents[0].slice(1),['token',true,true],'Astra 未接通主站 Token 计费与毛利规则');
  console.log(JSON.stringify({release:d.current.releaseVersion,revision:expected.revision,groups:expected.groups.length,total:visible.length,
    planned:visible.filter(c=>c.plannedModelLabel).length,pending:visible.filter(c=>c.pendingActivation).length,agents,first}));
}

main(process.argv.slice(2)).catch(error=>{console.error(String(error.message).slice(0,280));process.exitCode=1;});
