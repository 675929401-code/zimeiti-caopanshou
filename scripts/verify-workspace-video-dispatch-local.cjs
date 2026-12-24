// Run against a disposable database on the local development cluster.
// Uses only synthetic task IDs and the real worker lease/transition functions.
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const pg = require("pg");

const connectionString = process.env.VIDEO_QUEUE_TEST_DATABASE_URL;
const target = new URL(connectionString);
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.pathname, "/postgres");
assert.equal(target.search, "");
assert.equal(target.port, "54322");
const admin = new pg.Client({ connectionString });
const name = "workspace_queue_test_" + randomUUID().replaceAll("-", "");
target.pathname = "/" + name;
const pool = new pg.Pool({ connectionString: target.href, max: 8 });
const query = async (sql, args) => (await pool.query(sql, args)).rows;
const read = file => readFileSync(resolve(__dirname, "..", file), "utf8");
const claim = async limit => (await query("select public.claim_workspace_video_v1($1,true) jobs", [limit]))[0].jobs;
const step = async (job, action) => (await query("select public.advance_workspace_video_v1($1,$2,$3) result",
  [job.task_id, job.lease, action]))[0].result;
const timeout = job => query("update workspace_video_dispatch set lease_until=now()-interval '1 second' where task_id=$1", [job.task_id]);
let created = false;

async function main() {
  await admin.connect();
  assert.match(name, /^workspace_queue_test_[a-f0-9]{32}$/);
  await admin.query("create database " + name + " template template0");
  created = true;
  await query(`create table public.video_tasks(id text primary key, user_id uuid, status text, task_id_external text,
    provider_dispatch_started_at timestamptz, provider_dispatch_receipt jsonb, provider_submission_receipt jsonb,
    request_fingerprint text, submission_error_code text, provider_status_message text)`);
  await query(read("supabase/migrations/20261212122500_workspace_video_dispatch.sql"));
  await query(`with owners as (select gen_random_uuid() uid from generate_series(1,50)),
    tasks as (insert into video_tasks(id,user_id,status)
      select gen_random_uuid()::text,uid,'queued' from owners cross join generate_series(1,4) returning *)
    insert into workspace_video_dispatch(task_id,owner_id,upstream,payload)
    select id,user_id,'test.invalid',repeat('x',80) from tasks`);
  const initial = await claim(32);
  assert.equal(new Set(initial.map(j => j.owner_id)).size, 32);
  const groups = await Promise.all(Array.from({ length: 8 }, () => claim(32)));
  const all = [...initial, ...groups.flat()];
  assert.equal(all.length, 200);
  assert.equal(new Set(all.map(j => j.task_id)).size, 200);
  assert.equal((await claim(1)).length, 0);
  const [stale, cancelled, ambiguous, accepted, ...rest] = all;
  await timeout(stale);
  const [replacement] = await claim(1);
  assert.equal(replacement.task_id, stale.task_id);
  assert.equal(await step(stale, "arm"), "lost");
  assert.equal(await step(replacement, "arm"), "armed");
  await query("update video_tasks set status='cancelled' where id=$1", [cancelled.task_id]);
  assert.equal(await step(cancelled, "arm"), "closed");
  assert.equal(await step(ambiguous, "arm"), "armed");
  await timeout(ambiguous);
  const [recovered] = await claim(1);
  assert.equal(recovered.phase, "posting");
  assert.equal(await step(recovered, "observe"), "review");
  assert.equal(await step(recovered, "arm"), "lost");
  assert.equal(await step(accepted, "arm"), "armed");
  await query("update video_tasks set task_id_external='existing' where id=$1", [accepted.task_id]);
  assert.equal(await step(accepted, "observe"), "watching");
  const attempts = await Promise.all(rest.flatMap(job => [step(job, "arm"), step(job, "arm")]));
  assert.equal(attempts.filter(value => value === "armed").length, rest.length);
  assert.equal(attempts.filter(value => value === "lost").length, rest.length);
  assert.equal((await query("select 1 from workspace_video_dispatch where payload is not null")).length, 0);
  const rollback = read("supabase/rollbacks/20261212122500_workspace_video_dispatch.rollback.sql");
  const connection = await pool.connect();
  try {
    await assert.rejects(connection.query(rollback), /WORKSPACE_VIDEO_QUEUE_NOT_DRAINED/);
    await connection.query("rollback");
    await connection.query("update video_tasks set status='completed'");
    await connection.query("select public.claim_workspace_video_v1(1,true)");
    await connection.query(rollback);
  } finally { connection.release(); }
  console.log(JSON.stringify({ members: 50, tasks: all.length, workers: groups.length, unique: 200,
    doubleArmBlocked: rest.length, cancellation: true, postCrash: "review", bound: "watching", rollback: true }));
}
main().catch(error => { console.error(error.code, error.message); process.exitCode = 1; }).finally(async () => {
  await pool.end();
  if (created) await admin.query("drop database " + name);
  await admin.end();
});
