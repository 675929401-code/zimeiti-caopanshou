import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const gate = fileURLToPath(new URL('./verify-new-page-handoff.mjs', import.meta.url));

test('deployment handoff uses the exact Git trees and reports missing route and dependencies', t => {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'zimeiti-new-page-handoff-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), parent);
    assert.ok(path.basename(root).startsWith('zimeiti-new-page-handoff-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const git = args => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL: path.join(root,'empty-gitconfig') },
  }).trim();
  const write = (file, value) => {
    const destination = path.join(root, file);
    fs.mkdirSync(path.dirname(destination), { recursive:true });
    fs.writeFileSync(destination, typeof value === 'string' ? value : JSON.stringify(value));
  };
  const commit = () => {
    git(['add', 'src', 'deploy', '.env.example', 'supabase']);
    git(['-c', 'user.name=Release Test', '-c', 'user.email=release-fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture']);
    return git(['rev-parse','HEAD']);
  };

  git(['init','-q']);
  const api = 'src/app/api/test/route.ts';
  const migration = 'supabase/migrations/20990101010000_test.sql';
  const nav = 'src/components/mock-sidebar.tsx';
  const modelAssignments = 'deploy/model-assignments.json';
  const manifest = 'src/app/(workspace)/new/[id]/release-handoff.json';
  const page = 'src/app/(workspace)/new/[id]/page.tsx';
  write('src/app/old/page.tsx', 'export default () => null');
  write(nav, 'export const url = "/new/test-card"');
  write(api, 'export const GET = () => null');
  write(migration, 'select 1;');
  write(modelAssignments, {});
  write('deploy/policies/engineering-environment.v1.json', {configurationNameSources:['.env.example']});
  write('.env.example', 'FEATURE_NEW_PAGE=');
  const base = commit();
  fs.renameSync(path.join(root,'src/app/old'), path.join(root,'src/app/(old-group)'));
  fs.mkdirSync(path.join(root,'src/app/(old-group)/old'));
  fs.renameSync(path.join(root,'src/app/(old-group)/page.tsx'),path.join(root,'src/app/(old-group)/old/page.tsx'));
  write('src/app/old/@sidebar/page.tsx', 'export default () => null');
  write(page, 'export default () => null');
  const missingManifestCommit = commit();

  const browserRoutes = ['/', '/new/test-card', '/tools'];
  function run(head, requiredRoutes=browserRoutes) {
    const scope = 'scope.json';
    write(scope, {input:{kind:'git-range',base,head},browserAcceptance:{requiredRoutes}});
    const result = spawnSync(process.execPath, [gate, scope], {cwd:root,encoding:'utf8'});
    assert.equal(result.stderr,'');
    return { ...JSON.parse(result.stdout), code:result.status };
  }
  const report = run(missingManifestCommit);
  assert.equal(report.code,1);
  assert.deepEqual(report.errors.map(entry => entry.file),[page]);
  assert.match(report.errors[0].detail,/release-handoff\.json/u);

  const valid = {
    schemaVersion:1, route:'/new/test-card', audiences:['member'],
    navigation:{mode:'sidebar',from:'/',source:nav},
    dependencies:{apis:[api],assets:[],configuration:[modelAssignments],environment:['FEATURE_NEW_PAGE'],migrations:[migration],storage:[]},
  };
  write(manifest, valid);
  assert.equal(run(missingManifestCommit).code,1,'uncommitted manifest cannot satisfy a pinned candidate');
  const validCommit = commit();
  assert.deepEqual(run(validCommit).pages,[{file:page,manifest,route:'/new/test-card',audiences:['member'],navigation:'sidebar'}]);
  assert.match(run(validCommit,['/','/tools']).errors[0].detail,/缺少验收地址/u);
  assert.match(run(validCommit,['/new/test-card','/tools']).errors[0].detail,/导航起点/u);

  write(manifest,{...valid,navigation:{...valid.navigation,source:'src/components/absent.tsx'}});
  assert.match(run(commit()).errors[0].detail,/absent\.tsx/u);
  write(manifest,{...valid,dependencies:{...valid.dependencies,migrations:['supabase/migrations/missing.sql']}});
  assert.match(run(commit()).errors[0].detail,/missing\.sql/u);
  write(manifest,{...valid,dependencies:{...valid.dependencies,environment:['UNDECLARED']}});
  assert.match(run(commit()).errors[0].detail,/UNDECLARED/u);
  write(manifest,{...valid,dependencies:{...valid.dependencies,configuration:['deploy/missing.json']}});
  assert.match(run(commit()).errors[0].detail,/deploy\/missing\.json/u);
});
