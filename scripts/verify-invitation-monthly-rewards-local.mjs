import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const runtimePath = process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH ||
  "F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json";
const runtime = JSON.parse((await readFile(runtimePath, "utf8")).replace(/^\uFEFF/u, ""));
const connection = runtime.ownerConnection;
assert.ok(runtime.localOnly && connection.host === "127.0.0.1" && Number(connection.port) === 54322 && connection.database === "zimeiti_local");

async function sqlBody(relativePath) {
  return (await readFile(new URL(relativePath, import.meta.url), "utf8")).replace(/^BEGIN;\s*/u, "").replace(/COMMIT;\s*$/u, "");
}

const db = new pg.Client(connection);
const competitor = new pg.Client(connection);
await db.connect();
await competitor.connect();
try {
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout = '30s'");
  const migration = await sqlBody("../supabase/migrations/20261202160000_invitation_monthly_rewards.sql");
  await db.query(migration);
  const privilege = await db.query(`
    SELECT has_function_privilege('authenticated', 'public.settle_invitation_monthly_rewards()', 'EXECUTE') AS browser_settle,
           has_function_privilege('authenticated', 'public.read_invitation_monthly_reward(text)', 'EXECUTE') AS browser_read,
           has_function_privilege('service_role', 'public.settle_invitation_monthly_rewards()', 'EXECUTE') AS worker_settle
  `);
  assert.deepEqual(privilege.rows[0], { browser_settle: false, browser_read: false, worker_settle: true });

  async function createUser(status = "trial") {
    const id = randomUUID();
    await db.query(`
      INSERT INTO public.users(id, username, display_name, password_hash, role, is_active, status, member_status)
      VALUES ($1, $2, '月奖本地事务测试', 'fixture-disabled', 'student', true, 'active', $3)
    `, [id, "test-monthly-" + id, status]);
    return id;
  }
  const owner = await createUser("active");
  const friends = [];
  for (let index = 0; index < 6; index++) {
    const id = await createUser();
    friends.push(id);
    // Unique IPv6 addresses reserved for documentation, supplied only inside this transaction.
    await db.query("SELECT set_config('app.registration_reward_network', $1, true)", ["2001:db8:" + id.slice(0, 4) + ":" + id.slice(4, 8) + "::1"]);
    await db.query(`
      INSERT INTO public.invitation_records(inviter_id, invitee_id, automatic_trial_eligible, auto_milestone_rewards, risk_status)
      VALUES ($1, $2, false, false, $3)
    `, [owner, id, index === 5 ? "review" : "clear"]);
  }
  const activate = (indices) => db.query("UPDATE public.users SET member_status = 'active' WHERE id = ANY($1::text[])", [indices.map(index => friends[index])]);
  const settle = async () => (await db.query("SELECT public.settle_invitation_monthly_rewards() AS value")).rows[0].value;
  const summary = async () => (await db.query("SELECT public.read_invitation_monthly_reward($1) AS value", [owner])).rows[0].value;
  const balance = async () => Number((await db.query("SELECT credits FROM public.users WHERE id = $1", [owner])).rows[0].credits);

  // Concurrent workers must not both settle, including after a process restart.
  await competitor.query("SET statement_timeout = '5s'");
  await competitor.query("SELECT pg_advisory_lock(817912151, 411)");
  try {
    assert.equal((await settle()).busy, true);
  } finally {
    await competitor.query("SELECT pg_advisory_unlock(817912151, 411)");
  }

  await activate([0, 1, 2, 5]);
  assert.equal((await summary()).qualifiedCount, 3);
  await settle();
  assert.equal(await balance(), 0, "three valid friends and a review case must not earn the reward");

  await activate([3]);
  const eligible = await summary();
  assert.equal(eligible.qualifiedCount, 4);
  assert.equal(eligible.threshold, 4);
  assert.equal(eligible.points, 2000);
  assert.equal(eligible.creditedAt, null);
  assert.equal(eligible.qualifiedInvitationIds.length, 4);

  // Force delivery failure after the wallet call and verify the whole award rolls back.
  await db.query(`
    CREATE FUNCTION pg_temp.reject_monthly_notice() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.metadata ->> 'source' = 'invitation_reward' AND NEW.metadata ->> 'stage' = 'monthly' AND NEW.user_id::text = TG_ARGV[0] THEN
        RAISE EXCEPTION 'TEST_NOTIFICATION_FAILURE';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER test_reject_monthly_notice BEFORE INSERT ON public.user_notifications
    FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_monthly_notice('${owner}');
  `);
  assert.ok((await settle()).failed >= 1);
  assert.equal(await balance(), 0);
  assert.equal((await summary()).creditedAt, null);
  await db.query("DROP TRIGGER test_reject_monthly_notice ON public.user_notifications");
  assert.ok((await settle()).credited >= 1);
  assert.equal(await balance(), 2000);
  assert.ok((await summary()).creditedAt);
  await settle();
  await activate([4]);
  await settle();
  assert.equal(await balance(), 2000, "retries and extra members do not multiply a month's reward");

  const receipts = await db.query(`
    SELECT count(*)::integer AS receipts, sum(wallet.delta)::integer AS points,
      count(notice.id)::integer AS notifications, count(ledger.operation_id)::integer AS ledger_entries,
      count(credit.id)::integer AS transactions
    FROM public.invitation_monthly_rewards receipt
    JOIN public.wallet_operations wallet ON wallet.id = receipt.credit_operation_id
    LEFT JOIN public.user_notifications notice ON notice.id = receipt.notification_id
    LEFT JOIN public.wallet_ledger_entries ledger ON ledger.operation_id = wallet.id
    LEFT JOIN public.credit_transactions credit ON credit.id::text = wallet.legacy_transaction_id
    WHERE receipt.inviter_id = $1
  `, [owner]);
  assert.deepEqual(receipts.rows[0], { receipts: 1, points: 2000, notifications: 1, ledger_entries: 1, transactions: 1 });

  await db.query("UPDATE public.users SET member_expires_at = now() - interval '1 day' WHERE id = $1", [friends[0]]);
  await db.query("UPDATE public.users SET is_active = false WHERE id = $1", [friends[1]]);
  assert.equal((await summary()).qualifiedCount, 3);
  assert.ok((await summary()).creditedAt, "an already settled month retains its receipt");
  assert.equal(await balance(), 2000);

  await db.query(await sqlBody("../supabase/rollbacks/20261202160000_invitation_monthly_rewards.rollback.sql"));
  await db.query(migration);
  await settle();
  assert.equal(await balance(), 2000, "rollback and reapply must retain existing receipts");

  // Move the calendar in this rolled-back copy of the settlement function.
  const { def } = (await db.query("SELECT pg_get_functiondef('public.settle_invitation_monthly_rewards()'::regprocedure) AS def")).rows[0];
  const nextPeriod = def.replace("statement_timestamp() AT TIME ZONE 'Asia/Shanghai'", "(statement_timestamp() AT TIME ZONE 'Asia/Shanghai') + interval '1 month'");
  assert.notEqual(nextPeriod, def);
  await db.query(nextPeriod);
  await settle();
  assert.equal(await balance(), 2000, "below threshold in the next period pauses the payout");
  await db.query("UPDATE public.users SET member_expires_at = null WHERE id = $1", [friends[0]]);
  await settle();
  await settle();
  assert.equal(await balance(), 4000, "qualifying in a new calendar month earns one new payout");
  assert.equal((await db.query("SELECT count(*)::integer AS n FROM public.invitation_monthly_rewards WHERE inviter_id = $1", [owner])).rows[0].n, 2);
  console.log("PASS · qualification, wallet and notice, atomic retry, concurrent workers, expiry, rollback/reapply, and recurring calendar months");
} finally {
  await db.query("ROLLBACK");
  await competitor.end();
  await db.end();
}
