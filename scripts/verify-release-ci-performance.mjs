#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { plan, compare, checkBuild } from './release-ci-performance.mjs';

const script=fileURLToPath(new URL('./release-ci-performance.mjs',import.meta.url));
const repo='test/fixture';
const env={
  RELEASE_HEAD_SHA:'a'.repeat(40), RELEASE_BASE_SHA:'b'.repeat(40), RELEASE_SERVICES:'web',
  CACHE_TRIAL:'normal', RELEASE_PHASE:'candidate', GITHUB_REPOSITORY:repo,
  GITHUB_REF:'refs/heads/main', GITHUB_REF_PROTECTED:'true', GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_SHA:'a'.repeat(40), RUNNER_OS:'Linux', RUNNER_ARCH:'X64',
  LOCK_DIGEST:'1'.repeat(64), BUILD_CONFIG_DIGEST:'2'.repeat(64), NODE_PIN:process.versions.node,
  PNPM_PIN:'9.15.9', GITHUB_RUN_ID:'41', GITHUB_RUN_ATTEMPT:'1', GITHUB_RUN_NUMBER:'2',
  RELEASE_ACCEPTANCE_ROUTES:'["/"]', SCOPE_CLASS:'FULL', RELEASE_RANGE_MODE:'direct'
};
const policy=changes=>plan({...env,...changes},repo);
assert.equal(policy({}).restore,false);
const cold=policy({CACHE_TRIAL:'cold'});
const warm=policy({CACHE_TRIAL:'warm',GITHUB_RUN_ID:'42',COLD_RUN:'41-1'});
assert.ok(cold.save && !cold.restore && warm.restore && !warm.save && !warm.allowFallback);
assert.equal(cold.webpackKey,warm.webpackKey);
assert.notEqual(policy({CACHE_TRIAL:'cold',GITHUB_RUN_ATTEMPT:'2'}).webpackKey,warm.webpackKey);
const approved={APPROVED_PROFILE:cold.profile};
const active=policy(approved);
assert.ok(active.restore && active.save && active.allowFallback);
assert.notEqual(active.storeKey,cold.storeKey);
const next=policy({...approved,GITHUB_EVENT_NAME:'push',GITHUB_SHA:'f'.repeat(40),RELEASE_HEAD_SHA:'f'.repeat(40)});
assert.equal(next.webpackPrefix,active.webpackPrefix);
assert.notEqual(next.webpackKey,active.webpackKey);
for (const changes of [{GITHUB_REF_PROTECTED:'false'},{GITHUB_REF:'refs/heads/dev'},{GITHUB_EVENT_NAME:'pull_request'},
  {GITHUB_REPOSITORY:'fork/other'},{GITHUB_SHA:'d'.repeat(40)},{RUNNER_ARCH:'ARM64'}]){
  const p=policy({...approved,...changes});
  assert.ok(!p.restore && !p.save);
  assert.throws(()=>policy({...changes,CACHE_TRIAL:'cold'}),/TRUSTED_MANUAL/);
}
for (const changes of [{NODE_PIN:'19.9.9'},{PNPM_PIN:'8.0.1'},{LOCK_DIGEST:'3'.repeat(64)},
  {BUILD_CONFIG_DIGEST:'4'.repeat(64)},{RELEASE_SERVICES:'web,voice'}]){
  const p=policy({...approved,...changes});
  assert.ok(!p.restore && !p.save && p.profile!==active.profile);
}
assert.throws(()=>policy({CACHE_TRIAL:'warm'}),/COLD_RUN/);
assert.throws(()=>policy({RELEASE_PHASE:'finalize'}),/BAD_CACHE_PHASE/);
assert.throws(()=>policy({CACHE_TRIAL:'cold',GITHUB_EVENT_NAME:'push'}),/TRUSTED_MANUAL/);
assert.throws(()=>policy({CACHE_TRIAL:'warm',COLD_RUN:'41-1\nother=bad'}),/COLD_RUN/);

const receipt={commit:env.GITHUB_SHA,sourceVersion:'R000001',buildId:'web-2',service:'web',outputDigest:'c'.repeat(64)};
const manifest={commitSha:env.GITHUB_SHA,sourceVersion:receipt.sourceVersion,buildId:receipt.buildId,service:'web',
  sourceFingerprint:'d'.repeat(64),buildOutputDigest:receipt.outputDigest,deployable:true,rehearsal:false};
for (const changes of [{deployable:false},{rehearsal:true},{service:'voice'},{buildId:'old'},
  {buildOutputDigest:'1'.repeat(64)},{commitSha:env.RELEASE_BASE_SHA},{sourceVersion:'R000002'}]){
  assert.throws(()=>checkBuild(cold,'web',receipt,{...manifest,...changes},receipt.buildId,['/'],'3'.repeat(64)),/IDENTITY/);
}
const root=fs.mkdtempSync(path.join(os.tmpdir(),'zmt-ci-fixture-'));
const put=(f,v)=>{
  fs.mkdirSync(path.dirname(f),{recursive:true});
  fs.writeFileSync(f,typeof v==='string'?v:JSON.stringify(v));
};
function run(mode,services,missing=false){
  const dir=fs.mkdtempSync(path.join(root,'run-'));
  const pkgs=path.join(dir,'pkg');
  const h=mode==='warm';
  const e={...env,RELEASE_SERVICES:services,CACHE_TRIAL:mode,GITHUB_RUN_ID:h?'42':'41',COLD_RUN:'41-1',
    RUNNER_TEMP:dir,GITHUB_OUTPUT:path.join(dir,'outputs'),GITHUB_STEP_SUMMARY:path.join(dir,'summary'),
    GITHUB_ENV:path.join(dir,'env'),RELEASE_CANDIDATE_PACKAGES:pkgs,WEB_HIT:String(h),DEPS_HIT:String(h),
    WEB_MATCH:h?'warm-match':'',SystemRoot:process.env.SystemRoot||''};
  const invoke=(...args)=>{
    const result=spawnSync(process.execPath,[script,...args],{cwd:dir,env:e,encoding:'utf8'});
    if (result.status!==0) throw Error(result.stderr || String(result.error));
  };
  put(path.join(dir,'deploy/policies/release-policy.json'),{git:{primaryRepository:repo}});
  invoke('start');
  assert.equal(fs.existsSync(e.GITHUB_ENV),mode!=='normal');
  for(const s of ['restore','install','validate','regression']) invoke('mark',s);
  for(const service of services.split(',')){
    if(missing && service==='voice') continue;
    const buildId=service+'-'+e.GITHUB_RUN_ID;
    const next=path.join(dir,service==='web'?'':'voice-platform','.next');
    const dest=path.join(pkgs,service+'-candidate-'+env.GITHUB_SHA.slice(0,12)+'-r2');
    put(path.join(next,'BUILD_ID'),buildId);
    put(path.join(next,'server/app-paths-manifest.json'),{'/page':'app/page.js'});
    put(path.join(dir,'build-output-'+service+'.json'),{...receipt,service,buildId});
    put(path.join(dest,'release-manifest.json'),{...manifest,service,buildId});
    put(dest+'.tar.gz.sha256','a'.repeat(64)+'  '+path.basename(dest)+'.tar.gz\n');
    invoke('mark','build-'+service);
  }
  invoke('mark','package');
  invoke('finish','save');
  assert.match(fs.readFileSync(e.GITHUB_STEP_SUMMARY,'utf8'),/Candidate performance/);
  return JSON.parse(fs.readFileSync(path.join(dir,'release-performance.json')));
}
try{
  assert.ok(run('normal','web').complete);
  assert.throws(()=>run('cold','web,voice',true),/MISSING_TIMING_STAGE/);
  const a=run('cold','web,voice'), b=run('warm','web,voice');
  const timing=(r,build,save)=>{
    r.stages.forEach(t=>{ t.ms=t.stage==='save'?save:t.stage==='build-web'?build:10; });
    r.totalMs=r.stages.reduce((sum,t)=>sum+t.ms,0);
  };
  timing(a,100,200); timing(b,90,0);
  const report=compare(a,b);
  assert.equal(report.savedMs,10);
  assert.equal(report.recommendedProfile,a.profile);
  assert.equal(report.releaseAuthorized,false);
  timing(b,110,0);
  assert.equal(compare(a,b).recommendedProfile,null);
  for(const changes of [{profile:'b'.repeat(64)},{checks:'other'},{base:'c'.repeat(40)},{pair:'41-2'},
    {complete:false},{totalMs:0},{webpackHit:false},{storeHit:false},{builds:b.builds.slice(0,1)},
    {builds:[{...b.builds[0],routes:'e'.repeat(64)},b.builds[1]]}]){
    assert.throws(()=>compare(a,{...b,...changes}));
  }
  console.log('PASS release cache policy, cold/warm pairing, service coverage and timing CLI (isolated fixtures only)');
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
