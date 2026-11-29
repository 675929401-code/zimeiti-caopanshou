import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const oldMigration = 'supabase/migrations/20261124010000_commerce_home_catalog_entries.sql';
const migration = 'supabase/migrations/20261126001000_commerce_home_catalog_publication_history.sql';
const rollback = 'supabase/rollbacks/20261126001000_commerce_home_catalog_publication_history.rollback.sql';
const actor = '481349df-bb47-4ad4-9ca0-00d0708a5602';
const identity = { kind: 'scenario', key: 'replicate' };

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

function run(executable: string, args: string[]) {
  const result = spawnSync(executable, args, { stdio: 'inherit', windowsHide: true, timeout: 45_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${path.basename(executable)} ${args.includes('start') ? 'start' : args.includes('stop') ? 'stop' : 'init'} failed`);
}

function jwt(secret: string, role: string) {
  const serialize = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = serialize({ alg: 'HS256', typ: 'JWT' }) + '.' + serialize({ role });
  return unsigned + '.' + createHmac('sha256', secret).update(unsigned).digest('base64url');
}

async function verify() {
  const toolRoot = process.argv[2] ?? 'F:/tools/zimeiti-local-data';
  const pg = path.join(toolRoot, 'postgresql-15.19/pgsql/bin');
  const pgrst = path.join(toolRoot, 'postgrest-16.2/postgrest.exe');
  const tempRoot = await realpath(tmpdir());
  const fixtureRoot = await mkdtemp(path.join(tempRoot, 'commerce-home-catalog-fixture-'));
  const databaseDir = path.join(fixtureRoot, 'db');
  const control = path.join(pg, 'pg_ctl.exe');
  const databasePort = await freePort();
  let webPort = await freePort();
  while (webPort === databasePort) webPort = await freePort();
  const connectionString = `postgres://fixture_owner@127.0.0.1:${databasePort}/postgres`;
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 6_000, max: 4 });
  const databaseUrl = `http://127.0.0.1:${webPort}`;
  const jwtSecret = 'fixture-only-secret-for-postgrest-local-catalog-verification';
  const realFetch = globalThis.fetch;
  let postgresStarted = false;
  let postgrest: ChildProcess | undefined;
  let postgrestLog = '';
  try {
    run(path.join(pg, 'initdb.exe'), ['-D', databaseDir, '--auth=trust', '--encoding=UTF8', '--no-locale', '--username=fixture_owner']);
    run(control, ['-D', databaseDir, '-l', path.join(fixtureRoot, 'postgres.log'), '-w', 'start', '-o', `-h 127.0.0.1 -p ${databasePort}`]);
    postgresStarted = true;
    await pool.query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
    await pool.query(await readFile(oldMigration, 'utf8'));
    await pool.query(
      `INSERT INTO public.commerce_home_catalog_entries
       (entry_kind, entry_key, published_version, draft_payload, published_payload, updated_by, updated_at, published_at)
       VALUES ('scenario', $1, 3, '{"name":"保留中的旧草稿"}', '{"name":"迁移前覆盖"}', $2, '2026-11-25T06:01:03.123456Z', '2026-11-24T00:00:00Z'),
              ('scenario', 'detail', 1, NULL, '{"name":"独立商详条目"}', $2, '2026-11-25T00:00:00Z', '2026-11-24T00:00:00Z')`,
      [identity.key, actor],
    );
    await pool.query(await readFile(migration, 'utf8'));
    const postgrestConfig = path.join(fixtureRoot, 'postgrest.conf');
    await writeFile(postgrestConfig, '');
    const { Path: windowsPath, PATH: systemPath, ...postgrestEnvironment } = process.env;
    postgrest = spawn(pgrst, [postgrestConfig], {
      cwd: fixtureRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...postgrestEnvironment, PATH: [pg, systemPath ?? windowsPath ?? ''].join(path.delimiter),
        PGRST_DB_URI: connectionString, PGRST_DB_SCHEMAS: 'public',
        PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: jwtSecret, PGRST_SERVER_HOST: '127.0.0.1',
        PGRST_SERVER_PORT: String(webPort), PGRST_DB_POOL: '6',
      },
    });
    postgrest.once('error', error => { postgrestLog += error.message; });
    postgrest.once('exit', (code, signal) => { postgrestLog += `Exited with ${code ?? signal}\n`; });
    postgrest.stdout?.on('data', chunk => { postgrestLog += String(chunk); });
    postgrest.stderr?.on('data', chunk => { postgrestLog += String(chunk); });
    let listening = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      listening = await realFetch(databaseUrl, { signal: AbortSignal.timeout(800) }).then(response => response.ok, () => false);
      if (listening) break;
      if (postgrest.exitCode !== null) break;
      await delay(150);
    }
    assert(listening, postgrestLog);

    process.env.COZE_SUPABASE_URL = databaseUrl;
    process.env.COZE_SUPABASE_SERVICE_ROLE_KEY = jwt(jwtSecret, 'service_role');
    process.env.SHARED_CONFIGURATION_ENABLED = '0';
    let failReads = false;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      assert.equal(url.origin, databaseUrl);
      assert(url.pathname.startsWith('/rest/v1/'));
      if (failReads) return Response.json({ code: 'FIXTURE_UNAVAILABLE', message: 'Fixture read failure' }, { status: 503 });
      url.pathname = url.pathname.slice('/rest/v1'.length);
      return realFetch(new Request(url, request));
    };

    const { applyHomeCatalogPublication, homeCatalogAdminOverview, homeCatalogPublicationHistory,
      primePublishedHomeCatalog, saveHomeCatalogDraft, setHomeCatalogEntryStatus } =
      await import('../src/commerce/server/home-catalog');
    const publicName = async (key = identity.key, force = false) =>
      (await primePublishedHomeCatalog({ force })).scenarios.find(item => item.id === key)?.name;
    const history = () => homeCatalogPublicationHistory(identity);
    const readEntry = async () => {
      const overview = await homeCatalogAdminOverview();
      assert(overview.historyAvailable);
      const entry = overview.groups.find(group => group.kind === identity.kind)?.items.find(item => item.key === identity.key)?.entry;
      assert(entry);
      return entry;
    };
    const revision = (entry: Awaited<ReturnType<typeof readEntry>>) => ({
      ...identity, expectedVersion: entry.publishedVersion, expectedUpdatedAt: entry.updatedAt, expectedDraft: entry.draftPayload,
    });
    const save = (entry: Awaited<ReturnType<typeof readEntry>>, payload: object, changeNote = '') =>
      saveHomeCatalogDraft(actor, { ...identity, expectedUpdatedAt: entry.updatedAt, payload, changeNote });

    const old = await readEntry();
    assert.equal(old.publishedVersion, 3);
    assert.deepEqual(old.draftPayload, { name: '保留中的旧草稿' });
    assert.equal((await history()).versions[0]?.action, 'legacy');
    assert.equal(await publicName(), '迁移前覆盖');
    const draft = await save(old, { name: '复核草稿', hidden: true }, '复核会员可见性');
    assert.equal(await publicName(identity.key, true), '迁移前覆盖');
    await assert.rejects(save(old, { name: '并行旧稿' }), /条目已被更新/u);
    await assert.rejects(applyHomeCatalogPublication(actor, 'publish', { ...revision(draft), expectedDraft: { name: '不同草稿' } }), /条目已被更新/u);
    const race = await Promise.allSettled([
      applyHomeCatalogPublication(actor, 'publish', revision(draft)),
      applyHomeCatalogPublication(actor, 'publish', revision(draft)),
    ]);
    assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
    const conflict = race.find(result => result.status === 'rejected');
    assert.match(String(conflict?.reason), /条目已被更新/u);
    const published = await readEntry();
    assert.equal(published.publishedVersion, 4);
    assert.equal(published.draftPayload, null);
    assert.equal(await publicName(), undefined);
    failReads = true;
    assert.equal(await publicName(identity.key, true), undefined);
    failReads = false;
    const paused = await setHomeCatalogEntryStatus(actor, { ...revision(published), status: 'disabled' });
    assert.equal(await publicName(), '爆款裂变');
    await assert.rejects(setHomeCatalogEntryStatus(actor, { ...revision(published), status: 'active' }), /条目已被更新/u);
    const active = await setHomeCatalogEntryStatus(actor, { ...revision(paused), status: 'active' });
    assert.equal(await publicName(), undefined);
    const draft2 = await save(active, { name: '下一次草稿' }, '后续编辑保留');
    await assert.rejects(applyHomeCatalogPublication(actor, 'restore', { ...revision(draft2), targetVersion: 1 }), /所选历史版本已失效/u);
    const restored = await applyHomeCatalogPublication(actor, 'restore', { ...revision(draft2), targetVersion: 3 });
    assert.equal(restored.publishedVersion, 5);
    assert.deepEqual(restored.draftPayload, draft2.draftPayload);
    assert.equal(restored.changeNote, draft2.changeNote);
    assert.equal(await publicName(), '迁移前覆盖');
    assert.equal(await publicName('detail'), '独立商详条目');
    const reset = await applyHomeCatalogPublication(actor, 'reset', revision(restored));
    assert.equal(reset.publishedVersion, 6);
    assert.equal(reset.publishedPayload, null);
    assert.deepEqual(reset.draftPayload, draft2.draftPayload);
    assert.equal(await publicName(), '爆款裂变');
    await assert.rejects(applyHomeCatalogPublication(actor, 'reset', revision(reset)), /当前已使用默认展示/u);
    assert.deepEqual((await history()).versions.map(version => [version.version, version.action, version.sourceVersion]), [
      [6, 'reset', null], [5, 'restore', 3], [4, 'publish', null], [3, 'legacy', null],
    ]);
    assert.deepEqual((await homeCatalogPublicationHistory({ ...identity, beforeVersion: 5 })).versions.map(version => version.version), [4, 3]);

    const { rows: permissions } = await pool.query(`SELECT
      has_table_privilege('anon', 'public.commerce_home_catalog_publications', 'SELECT') AS anon_read,
      has_table_privilege('authenticated', 'public.commerce_home_catalog_publications', 'SELECT') AS member_read,
      has_table_privilege('service_role', 'public.commerce_home_catalog_publications', 'INSERT,UPDATE,DELETE') AS direct_mutation,
      has_function_privilege('anon', 'public.apply_commerce_home_catalog_publication(text,text,uuid,text,integer,timestamptz,jsonb,integer,text)', 'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated', 'public.apply_commerce_home_catalog_publication(text,text,uuid,text,integer,timestamptz,jsonb,integer,text)', 'EXECUTE') AS member_execute`);
    assert.deepEqual(permissions[0], { anon_read: false, member_read: false, direct_mutation: false, anon_execute: false, member_execute: false });
    const beforeRollback = await history();
    await pool.query(await readFile(rollback, 'utf8'));
    assert.deepEqual(await history(), beforeRollback);
    assert.equal((await readEntry()).publishedVersion, 6);
    await pool.query(await readFile(migration, 'utf8'));
    assert.deepEqual(await history(), beforeRollback);
    console.log(JSON.stringify({ passed: true, fixture: 'disposable PostgreSQL 15.19 + PostgREST 16.2 loopback', savedVersions: [3, 4, 5, 6], concurrentPublishWinners: 1, productionWrites: 0 }));
  } finally {
    globalThis.fetch = realFetch;
    postgrest?.kill();
    await pool.end();
    if (postgresStarted) run(control, ['-D', databaseDir, '-m', 'fast', '-w', 'stop']);
    const absoluteFixture = await realpath(fixtureRoot);
    assert.equal(path.dirname(absoluteFixture), tempRoot);
    assert(path.basename(absoluteFixture).startsWith('commerce-home-catalog-fixture-'));
    await rm(absoluteFixture, { recursive: true, maxRetries: 3 });
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
