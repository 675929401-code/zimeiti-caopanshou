import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';

async function main() {
  const fixture = await mkdtemp(path.join(tmpdir(),'commerce-catalog-check-'));
  process.env.COMMERCE_DATA_DIR = fixture;
  process.env.SHARED_CONFIGURATION_ENABLED = '1';
  process.env.MAIN_MODEL_ORIGIN = 'http://127.0.0.1:5000';
  await writeFile(path.join(fixture, 'main-gateway.key'), 'local-test-fixture');
  const original = globalThis.fetch;
  let state = 'ok', reads = 0;
  const image = {id:'example-image', displayName:'Example', capabilities:{}, configHash:'test'};
  globalThis.fetch = async (url, options) => {
    assert.equal(options?.method || 'GET', 'GET');
    reads++;
    const gateway = String(url).includes('/api/commerce-model-gateway');
    if (state==='down' || (state==='fallback' && gateway)) return Response.json({}, {status:503});
    if (state==='invalid') return Response.json({error:'bad response'});
    return Response.json({models:state==='empty'?[]:[image]});
  };
  try {
    const { modelDirectory, models } = await import('../src/commerce/server/models');
    const results = await Promise.all(Array.from({length:12},()=>modelDirectory('image')));
    assert.equal(reads,1);
    assert.ok(results.every(list=>list[0].id===image.id));
    await Promise.all([modelDirectory('image'), modelDirectory('video'), models('image')]);
    assert.equal(reads,4,'fresh reads for changes of kind and for execution checks');
    state='down';
    await assert.rejects(modelDirectory('image'),/MODEL_DIRECTORY_UNAVAILABLE/);
    assert.deepEqual(await models('image'),[]);
    state='invalid';
    await assert.rejects(modelDirectory('image'),/MODEL_DIRECTORY_UNAVAILABLE/);
    state='fallback';
    const alternative = (await modelDirectory('image'))[0];
    assert.equal(alternative.capabilities.executionSupported,false);
    assert.equal(alternative.capabilities.available,false);
    state='empty';
    assert.deepEqual(await modelDirectory('image'),[]);
    state='ok';
    assert.equal((await modelDirectory('image'))[0].configHash,'test');
    console.log('PASS directory deduplication, execution isolation, unavailable, invalid, read-only fallback, empty, recovery. No network.');
  } finally {
    globalThis.fetch = original;
  }
}
main().catch(error=>{console.error(error); process.exitCode=1;});
