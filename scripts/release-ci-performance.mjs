// The performance report is diagnostic only. Never consume it as a release receipt.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
const requireValue = (ok, message) => { if (!ok) throw Error(message); };
const sha = /^[0-9a-f]{40}$/u, hash = /^[0-9a-f]{64}$/u;
const schema = 'release-cost.v1';
export function plan(env, repo) {
  const mode = env.CACHE_TRIAL || 'normal';
  const commit = env.RELEASE_HEAD_SHA;
  const services = env.RELEASE_SERVICES;
  requireValue(['normal', 'cold', 'warm'].includes(mode) && env.RELEASE_PHASE === 'candidate', 'BAD_CACHE_PHASE');
  requireValue(sha.test(commit) && sha.test(env.RELEASE_BASE_SHA) && ['web', 'web,voice'].includes(services), 'BAD_IDENTITY');
  const trusted = !!repo && env.GITHUB_REPOSITORY === repo && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REF_PROTECTED === 'true' && ['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) &&
    env.GITHUB_SHA === commit && env.RUNNER_OS === 'Linux' && env.RUNNER_ARCH === 'X64';
  requireValue(mode === 'normal' || (trusted && env.GITHUB_EVENT_NAME === 'workflow_dispatch'), 'TRUSTED_MANUAL_TRIAL_REQUIRED');
  const { LOCK_DIGEST: lock, BUILD_CONFIG_DIGEST: config, NODE_PIN: node, PNPM_PIN: pnpm } = env;
  requireValue(hash.test(lock) && hash.test(config) && [node,pnpm].every(s=>/^\d+\.\d+\.\d+$/u.test(s)), 'CACHE_INPUT_MISSING');
  const dependencies = digest(['pnpm-store-v1',repo,env.RUNNER_OS,env.RUNNER_ARCH,'ubuntu-24.04',node,pnpm,lock,services]);
  const profile = digest(['webpack-v1',dependencies,config]);
  const enabled = trusted && mode === 'normal' && (env.APPROVED_PROFILE || '').split(',').map(v=>v.trim()).includes(profile);
  const trial = mode !== 'normal';
  const pair = trial ? (mode === 'cold' ? env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT : env.COLD_RUN) : null;
  requireValue(!trial || /^[1-9]\d*-[1-9]\d*$/u.test(pair), 'COLD_RUN_AND_ATTEMPT_REQUIRED');
  const prefix = trial ? 'trial-' + pair + '-' + commit + '-' + profile + '-' : 'main-';
  return {
    schema, mode, pair, commit, base:env.RELEASE_BASE_SHA, services, profile,
    restore:enabled || mode === 'warm', save:enabled || mode === 'cold',
    storeKey:prefix+'deps-'+dependencies, webpackPrefix:prefix+'web-'+profile+'-',
    webpackKey:prefix+'web-'+profile+'-'+commit, allowFallback:enabled
  };
}

export function checkBuild(state, service, receipt, manifest, buildId, routeNames, checksum) {
  requireValue(receipt.service === service && manifest.service === service &&
    receipt.commit === state.commit && manifest.commitSha === state.commit &&
    receipt.sourceVersion && receipt.sourceVersion === manifest.sourceVersion &&
    receipt.buildId && receipt.buildId === manifest.buildId && receipt.buildId === buildId &&
    hash.test(receipt.outputDigest) && manifest.buildOutputDigest === receipt.outputDigest &&
    hash.test(manifest.sourceFingerprint) && manifest.deployable === true && manifest.rehearsal === false &&
    hash.test(checksum) && Array.isArray(routeNames) && routeNames.length > 0, 'CANDIDATE_IDENTITY_MISMATCH');
  return {service, buildId, version:receipt.sourceVersion, source:manifest.sourceFingerprint,
    output:receipt.outputDigest, archive:checksum, routes:digest([...routeNames].sort()), count:routeNames.length};
}

export function compare(cold,warm) {
  requireValue(cold.mode === 'cold' && warm.mode === 'warm' && cold.schema === schema &&
    warm.schema === schema && cold.run !== warm.run && cold.complete === true && warm.complete === true &&
    cold.pair === cold.run && warm.pair === cold.run && /^[1-9]\d*-[1-9]\d*$/u.test(cold.run) &&
    /^[1-9]\d*-[1-9]\d*$/u.test(warm.run), 'PAIR_REQUIRED');
  requireValue(['commit','base','profile','services','checks'].every(key=>cold[key] && cold[key]===warm[key]) &&
    hash.test(cold.profile) && sha.test(cold.commit) && sha.test(cold.base) &&
    ['web','web,voice'].includes(cold.services), 'DIFFERENT_INPUTS');
  requireValue(cold.storeHit === false && cold.webpackHit === false && warm.storeHit === true && warm.webpackHit === true &&
    cold.storeKey && warm.storeKey===cold.storeKey && cold.webpackKey && warm.webpackKey===cold.webpackKey, 'EXACT_HITS_REQUIRED');
  const names=cold.services.split(',');
  for (const r of [cold,warm]) {
    requireValue(r.builds.length===names.length && names.every((name,i)=>{
      const b=r.builds[i];
      return b.service===name && b.version && b.buildId && b.count>0 &&
        [b.archive,b.output,b.source,b.routes].every(v=>hash.test(v));
    }), 'BUILD_PROOF_REQUIRED');
    const required=['restore','install','validate','regression',...names.map(s=>'build-'+s),'package','save'];
    requireValue(Array.isArray(r.stages) && required.length===r.stages.length &&
      required.every((name,i)=>r.stages[i].stage===name && Number.isSafeInteger(r.stages[i].ms) && r.stages[i].ms>=0) &&
      Number.isSafeInteger(r.totalMs) && r.totalMs>0 && r.totalMs===r.stages.reduce((sum,t)=>sum+t.ms,0), 'INVALID_DURATION');
  }
  // Build IDs and tar timestamps can differ. Compare source and route contracts,
  // and validate each archive against its own build, never substitute one for the other.
  requireValue(cold.builds.every((b,i)=>['version','source','routes','count'].every(k=>b[k]===warm.builds[i][k])),
    'OUTPUT_CONTRACT_CHANGED');
  // Count restore cost but exclude saving a brand-new trial cache from the cold baseline.
  const savedMs=(cold.totalMs-cold.stages.at(-1).ms)-(warm.totalMs-warm.stages.at(-1).ms);
  return {sameInputs:true,savedMs,coldMs:cold.totalMs,warmMs:warm.totalMs,
    recommendedProfile:savedMs>0?cold.profile:null,releaseAuthorized:false};
}

function main([operation, a, b]) {
  if(operation==='compare') return console.log(JSON.stringify(compare(read(a),read(b)),null,2));
  const env=process.env;
  const file=path.join(env.RUNNER_TEMP,'release-performance.json');
  const now=Date.now();
  if(operation==='start'){
    const state=plan(env,read('deploy/policies/release-policy.json').git.primaryRepository);
    requireValue(env.NODE_PIN===process.versions.node,'NODE_VERSION_MISMATCH');
    if(state.restore || state.save){
      fs.appendFileSync(env.GITHUB_ENV,'npm_config_store_dir='+path.join(env.RUNNER_TEMP,'zmt-pnpm')+'\n');
    }
    const checks=digest([env.SCOPE_CLASS,env.RELEASE_ACCEPTANCE_ROUTES,env.RELEASE_RANGE_MODE]);
    fs.writeFileSync(file,JSON.stringify({...state,checks,run:env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT,
      started:now,last:now,stages:[],complete:false}),{flag:'wx'});
    for(const k of ['restore','save','storeKey','webpackPrefix','webpackKey','allowFallback']){
      fs.appendFileSync(env.GITHUB_OUTPUT,k+'='+state[k]+'\n');
    }
    return;
  }
  const r=read(file);
  requireValue(r.commit===env.RELEASE_HEAD_SHA && !r.complete,'PERFORMANCE_STATE_CHANGED');
  requireValue(['mark','finish'].includes(operation) && /^(restore|install|validate|regression|build-web|build-voice|package|save)$/u.test(a),
    'BAD_TIMING_STAGE');
  r.stages.push({stage:a,ms:now-r.last});
  r.last=now;
  if(operation==='mark' && a==='package'){
    const required=['restore','install','validate','regression',...r.services.split(',').map(s=>'build-'+s),'package','save'];
    requireValue(JSON.stringify(r.stages.map(s=>s.stage))===JSON.stringify(required.slice(0,-1)),'MISSING_TIMING_STAGE');
    r.builds=r.services.split(',').map(service=>{
      const root=service==='web'?'.next':'voice-platform/.next';
      const dir=path.join(env.RELEASE_CANDIDATE_PACKAGES,service+'-candidate-'+r.commit.slice(0,12)+'-r'+env.GITHUB_RUN_NUMBER);
      const receipt=read(path.join(env.RUNNER_TEMP,'build-output-'+service+'.json'));
      const manifest=read(path.join(dir,'release-manifest.json'));
      const id=fs.readFileSync(path.join(root,'BUILD_ID'),'utf8').trim();
      const routes=Object.keys(read(path.join(root,'server/app-paths-manifest.json')));
      const checksum=fs.readFileSync(dir+'.tar.gz.sha256','utf8').trim().split(/\s+/u)[0];
      return checkBuild(r,service,receipt,manifest,id,routes,checksum);
    });
  }
  if(operation==='finish'){
    requireValue(a==='save' && r.stages.at(-2)?.stage==='package' && r.builds?.length===r.services.split(',').length,'MISSING_TIMING_STAGE');
    r.storeHit=env.DEPS_HIT==='true';
    r.webpackHit=env.WEB_HIT==='true';
    r.webpackRestored=!!env.WEB_MATCH;
    r.totalMs=now-r.started;
    r.complete=true;
    const rows=r.stages.map(t=>'| '+t.stage+' | '+(t.ms/1000).toFixed(2)+' |');
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY,['## Candidate performance ('+r.mode+')',
      'pnpm exact hit: '+r.storeHit+' · webpack restored: '+r.webpackRestored+' · exact hit: '+r.webpackHit,
      '','| Stage | Seconds |','|---|---:|',...rows,'| Total | '+(r.totalMs/1000).toFixed(2)+' |',''].join('\n'));
  }
  fs.writeFileSync(file,JSON.stringify(r,null,2)+'\n');
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(error){console.error(error.code||error.message);process.exitCode=1;}
}
